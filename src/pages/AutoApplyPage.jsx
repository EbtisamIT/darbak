import React, { useCallback, useEffect, useMemo, useState } from "react";
import axios from "axios";
import { pdf } from "@react-pdf/renderer";
import API_BASE_URL from "../config/api";
import ResumePdfDocument from "../features/resume/ResumePdfDocument";
import { normalizeResume } from "../features/resume/resumeDefaults";
import { cityOptions, specializationOptions } from "../data/trainingOptions";
import { getStoredAccessIdentity } from "../utils/premiumAccess";
import "./AutoApplyPage.css";
import AutoApplyLanding from "../components/autoApplyMarketing/AutoApplyLanding";
import AutoApplyPricing from "../components/autoApplyMarketing/AutoApplyPricing";

const blank = { educationLevel: "", major: "", customMajor: "", preferredFields: [], customField: "",
  preferredCities: [], allowRemote: false, trainingTypes: [], trainingStartDate: "", trainingDuration: "",
  excludedCompanyIds: [], resumeSource: "", resumeSnapshotId: "", mode: "review_first", paused: false };
const recommendationGroups = [
  ["eligible", "مناسب لاختياراتك"],
  ["needs_review", "يحتاج مراجعتك"],
  ["not_eligible", "خيارات إضافية"],
];
const channelLabel = { EMAIL: "بريد إلكتروني", EXTERNAL_FORM: "نموذج خارجي",
  COMPANY_PORTAL: "بوابة الجهة", DARBAK_APPLICATION: "التقديم عبر دربك" };
const reviewVersion = (item) => item.supplyContentHash ? {
  supplyContentHash: item.supplyContentHash,
  supplyClassificationHash: item.supplyClassificationHash,
  supplyChannelId: item.channelId,
  reviewResumeId: item.resumeSnapshotId,
} : {};
const documentLabel = { resume: "السيرة الذاتية", academic_transcript: "السجل الأكاديمي", training_letter: "خطاب التدريب" };
const statusText = { ready_for_review: "جاهز للتقديم", approved: "اعتمدتِ المسودة", sent: "تم التقديم",
  needs_action: "تحتاج خطوة منك", skipped: "تم تخطيها", failed: "تعذر تجهيزها" };
const educationOptions = [["diploma", "دبلوم"], ["bachelor", "بكالوريوس"], ["master", "ماجستير"], ["other", "مؤهل آخر"]];
const trainingOptions = [["coop", "تدريب تعاوني"], ["internship", "تدريب عملي"], ["summer", "تدريب صيفي"], ["other", "نوع آخر"]];
const headersFor = (identity) => ({ "x-darbak-contact": identity.contact || identity.email || "", "x-darbak-access-code": identity.accessCode || "" });
const disconnectedEmail = { provider: "gmail", connectionStatus: "not_connected", emailAddress: "" };
const disabledPilot = { enabled: false, realSendEnabled: false, firstSendConfirmed: false,
  limits: { total: 5, daily: 5 } };

function ChoiceChips({ label, choices, selected, onChange }) {
  return <fieldset className="auto-apply-choices"><legend>{label}</legend><div>
    {choices.map(([value, text]) => <label key={value} className={selected.includes(value) ? "selected" : ""}>
      <input type="checkbox" checked={selected.includes(value)} onChange={() => onChange(selected.includes(value)
        ? selected.filter((item) => item !== value) : [...selected, value])} />{text}
    </label>)}
  </div></fieldset>;
}

function EmailConnection({ emailIdentity, localConnectionEnabled, busy, onConnect, onDisconnect }) {
  const connected = emailIdentity.connectionStatus === "connected";
  return <div className="auto-apply-email-connection">
    {connected ? <div className="auto-apply-email-connected"><div><strong>Gmail متصل ✓</strong>
      <span dir="ltr">{emailIdentity.emailAddress}</span></div>
      <button type="button" className="secondary" disabled={busy} onClick={onDisconnect}>فصل الاتصال</button></div>
      : <div className="auto-apply-connection-list">
        {localConnectionEnabled ? <button type="button" className="secondary" disabled={busy} onClick={onConnect}>ربط Gmail</button>
          : <span>Gmail · قريبًا</span>}
        <span>Outlook · قريبًا</span>
      </div>}
    {(connected || localConnectionEnabled) && <p className="auto-apply-email-scope">دربك يستخدم صلاحية الإرسال فقط. لا نقرأ صندوق بريدك.</p>}
  </div>;
}

export default function AutoApplyPage() {
  const [, setIdentityRevision] = useState(0);
  useEffect(() => {
    const refresh = () => setIdentityRevision((value) => value + 1);
    window.addEventListener("darbak:access-identity-changed", refresh);
    window.addEventListener("darbak:premium-status-changed", refresh);
    return () => {
      window.removeEventListener("darbak:access-identity-changed", refresh);
      window.removeEventListener("darbak:premium-status-changed", refresh);
    };
  }, []);
  const { contact, email, accessCode } = getStoredAccessIdentity();
  const headers = useMemo(() => headersFor({ contact, email, accessCode }), [contact, email, accessCode]);
  const [profile, setProfile] = useState(blank);
  const [matches, setMatches] = useState([]);
  const [packages, setPackages] = useState([]);
  const [fieldOptions, setFieldOptions] = useState({});
  const [rewardResumeAvailable, setRewardResumeAvailable] = useState(false);
  const [emailIdentity, setEmailIdentity] = useState(disconnectedEmail);
  const [testSendResult, setTestSendResult] = useState(null);
  const [pilot, setPilot] = useState(disabledPilot);
  const [credits, setCredits] = useState(null);
  const [schedules, setSchedules] = useState([]);
  const [billing, setBilling] = useState(null);
  const [checkoutPlan, setCheckoutPlan] = useState("");
  const [feedbackReason, setFeedbackReason] = useState("");
  const [selectedDestination, setSelectedDestination] = useState(null);
  const [selectedPackage, setSelectedPackage] = useState(null);
  const [editor, setEditor] = useState({ subject: "", body: "" });
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [accessDenied, setAccessDenied] = useState(false);
  const authenticated = Boolean(headers["x-darbak-contact"] && headers["x-darbak-access-code"]);

  const load = useCallback(async () => {
    if (!authenticated) { setLoading(false); return; }
    try {
      const [state, preview, resume] = await Promise.all([
        axios.get(`${API_BASE_URL}/api/auto-apply/me`, { headers }),
        axios.get(`${API_BASE_URL}/api/auto-apply/matches`, { headers }),
        axios.get(`${API_BASE_URL}/api/auto-apply/existing-resume`, { headers }),
      ]);
      setProfile({ ...blank, ...(state.data.profile || {}), resumeSnapshotId: state.data.profile?.resumeSnapshotId || "",
        trainingStartDate: state.data.profile?.trainingStartDate?.slice(0, 10) || "" });
      setPackages(state.data.packages || []);
      setFieldOptions(state.data.fields || {});
      setMatches(preview.data.matches || []);
      setRewardResumeAvailable(resume.data.rewardResumeAvailable);
      setEmailIdentity(state.data.emailIdentity || disconnectedEmail);
      setPilot(state.data.pilot || disabledPilot);
      setCredits(state.data.credits || null);
      setSchedules(state.data.schedules || []);
      setBilling(state.data.billing || null);
    } catch (error) {
      if (error.response?.status === 404) setAccessDenied(true);
      else setMessage("تعذر تحميل التقديم التلقائي حاليًا.");
    }
    finally { setLoading(false); }
  }, [authenticated, headers]);
  useEffect(() => { load(); }, [load]);
  // Back from Moyasar: the server re-reads the invoice before activating anything.
  useEffect(() => {
    const purchaseId = new URLSearchParams(window.location.search).get("purchase");
    if (!purchaseId || !authenticated) return;
    axios.post(`${API_BASE_URL}/api/billing/auto-apply/confirm`, { purchaseId }, { headers })
      .then(({ data }) => {
        setMessage(data.status === "paid" ? "تم تفعيل باقتك ✓" : "ما تأكد الدفع بعد. إذا دفعت، حدّث الصفحة بعد دقيقة.");
        load();
      })
      .catch(() => setMessage("تعذر التحقق من الدفع حاليًا."));
  }, [authenticated, headers, load]);
  const update = (fields) => setProfile((current) => ({ ...current, ...fields }));
  const run = async (action, success) => {
    setBusy(true); setMessage("");
    try { await action(); setMessage(success); await load(); }
    catch (error) { setMessage(error.response?.data?.error || "تعذر إكمال الإجراء حاليًا."); }
    finally { setBusy(false); }
  };
  const uploadBytes = async (bytes, source) => {
    const { data } = await axios.post(`${API_BASE_URL}/api/auto-apply/resume/upload`, bytes,
      { headers: { ...headers, "Content-Type": "application/pdf", "x-auto-apply-resume-source": source } });
    update(data);
    return data;
  };
  const usePaidResume = () => run(async () => {
    const { data } = await axios.get(`${API_BASE_URL}/api/resume/me`, { headers });
    if (!data.exists || !data.masterResumeExists) throw new Error("لا توجد سيرة دربك نهائية لهذا الحساب.");
    const bytes = await (await pdf(<ResumePdfDocument resume={normalizeResume(data.resume)} />).toBlob()).arrayBuffer();
    await uploadBytes(bytes, "darbak_resume");
  }, "حفظنا نسخة ثابتة من سيرتك الحالية. يمكنك استبدالها لاحقًا للتقديمات الجديدة.");
  const uploadFile = (file) => run(async () => {
    if (!file || file.type !== "application/pdf" || file.size > 5 * 1024 * 1024) throw new Error("اختاري PDF بحجم لا يتجاوز 5MB.");
    await uploadBytes(await file.arrayBuffer(), "uploaded");
  }, "حفظنا سيرتك الأساسية للتقديمات الجديدة.");
  const saveProfile = () => run(async () => {
    await axios.put(`${API_BASE_URL}/api/auto-apply/profile`, profile, { headers });
  }, "حُفظت اختياراتك.");
  const openPackage = (item) => {
    setSelectedPackage(item);
    setEditor({ subject: item.subject, body: item.body });
    setTestSendResult(null);
  };
  const reviewMatch = (match) => {
    if (match.channelType !== "EMAIL") {
      setSelectedDestination({ ...match, opened: false });
      return;
    }
    return run(async () => {
      const { data } = await axios.post(`${API_BASE_URL}/api/auto-apply/packages/sync`,
        { supplyId: match.supplyId }, { headers });
      openPackage(data.package);
    }, "");
  };
  const openDestination = async () => {
    // The user gesture must create the tab before the authenticated freshness check.
    const tab = window.open("about:blank", "_blank");
    if (!tab) { setMessage("اسمحي بفتح نافذة التقديم ثم حاولي مرة أخرى."); return; }
    tab.opener = null;
    await run(async () => {
      try {
        const { data } = await axios.post(`${API_BASE_URL}/api/auto-apply/matches/${selectedDestination.supplyId}/action`,
          { action: "open" }, { headers });
        tab.location.replace(data.url);
        setSelectedDestination((current) => current ? { ...current, opened: true } : null);
      } catch (error) {
        tab.close();
        throw error;
      }
    }, "");
  };
  const confirmExternal = () => run(async () => {
    await axios.post(`${API_BASE_URL}/api/auto-apply/matches/${selectedDestination.supplyId}/action`,
      { action: "track" }, { headers });
    setSelectedDestination(null);
  }, "أُضيف الطلب إلى تقديماتك.");
  const act = (item, action, extra = {}) => run(async () => {
    await axios.patch(`${API_BASE_URL}/api/auto-apply/packages/${item._id}`, { action, ...extra, ...reviewVersion(item) }, { headers });
    setSelectedPackage(null);
  }, action === "approve" ? "اعتمدتِ الرسالة. لم يُرسل أي بريد بعد." : "حُفظ اختيارك.");
  const downloadResume = () => run(async () => {
    const { data } = await axios.get(`${API_BASE_URL}/api/auto-apply/resume/${profile.resumeSnapshotId}/pdf`, { headers, responseType: "blob" });
    const url = URL.createObjectURL(data), anchor = document.createElement("a");
    anchor.href = url; anchor.download = "auto-apply-resume.pdf"; anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, "تم تنزيل نسخة السيرة المحفوظة.");
  const localConnectionEnabled = pilot.enabled;
  const connectGmail = () => run(async () => {
    const { data } = await axios.get(`${API_BASE_URL}/api/auto-apply/email/gmail/connect`, { headers });
    const authorization = new URL(data.authorizationUrl);
    if (authorization.protocol !== "https:" || authorization.hostname !== "accounts.google.com") throw new Error("تعذر بدء ربط Gmail بأمان.");
    window.location.assign(authorization.toString());
  }, "");
  const disconnectGmail = () => run(async () => {
    const { data } = await axios.delete(`${API_BASE_URL}/api/auto-apply/email/gmail`, { headers });
    setEmailIdentity(data || disconnectedEmail);
  }, "تم فصل Gmail عن ملف التقديم.");
  const confirmFirstSend = () => run(async () => {
    await axios.post(`${API_BASE_URL}/api/auto-apply/pilot/confirm-real-send`,
      { confirm: "REVIEWED_REAL_COMPANY_SEND" }, { headers });
  }, "تم تأكيد تنبيه الإرسال الحقيقي.");
  const scheduleFor = (packageId) => schedules.find((item) => item.packageId === String(packageId) && ["scheduled", "sending"].includes(item.status));
  const schedulePackage = () => run(async () => {
    await axios.post(`${API_BASE_URL}/api/auto-apply/packages/${selectedPackage._id}/schedule`,
      { ...editor, ...reviewVersion(selectedPackage) }, { headers });
  }, "تمت جدولة الإرسال في أفضل وقت ✓");
  const cancelSchedule = (packageId) => run(async () => {
    await axios.delete(`${API_BASE_URL}/api/auto-apply/packages/${packageId}/schedule`, { headers });
  }, "ألغينا الجدولة ورجع لك رصيدها.");
  const choosePlan = async (planId) => {
    setCheckoutPlan(planId); setMessage("");
    try {
      const { data } = await axios.post(`${API_BASE_URL}/api/billing/auto-apply/checkout`, { planId }, { headers });
      window.location.assign(data.checkoutUrl);
    } catch (error) {
      setMessage(error.response?.data?.error || "تعذر فتح صفحة الدفع حاليًا.");
      setCheckoutPlan("");
    }
  };
  const sendPackageReal = async () => {
    setBusy(true); setMessage(""); setTestSendResult(null);
    try {
      const { data } = await axios.post(`${API_BASE_URL}/api/auto-apply/packages/${selectedPackage._id}/send`,
        { ...editor, ...reviewVersion(selectedPackage) }, { headers });
      setTestSendResult(data);
      setMessage("تم التقديم بنجاح ✓");
      await load();
    } catch (error) {
      setMessage(error.response?.data?.error || "تعذر إرسال التقديم حاليًا.");
    } finally { setBusy(false); }
  };
  const submitFeedback = (positive) => run(async () => {
    await axios.post(`${API_BASE_URL}/api/auto-apply/packages/${selectedPackage._id}/feedback`,
      { positive, reason: positive ? "" : feedbackReason }, { headers });
  }, "شكرًا، حفظنا تقييمك للمطابقة.");

  // Public launch: anyone outside the pilot sees the marketing page and early
  // access form only. Gmail linking and sending stay behind the pilot gate.
  if (!authenticated || accessDenied) return <AutoApplyLanding />;
  if (loading) return <main className="auto-apply-page" dir="rtl"><p>جارِ التحميل…</p></main>;
  const possibleFields = [...new Set([...(fieldOptions[profile.major] || []), ...(fieldOptions[profile.customMajor] || []), "أخرى"])];
  const packageCount = (status) => packages.filter((item) => item.status === status).length;
  return <main className="auto-apply-page" dir="rtl">
    <section className="auto-apply-hero"><span className="auto-apply-eyebrow">Pilot مغلق · المراجعة قبل كل إرسال</span>
      <h1>خلّ طلبات التدريب جاهزة للمراجعة</h1>
      <p>اختاري مجالاتك ومدنك وسيرة أساسية واحدة. يطابق دربك الجهات الموثقة ويجهز لكل جهة رسالة خاصة، ثم تراجعينها قبل أي خطوة لاحقة.</p>
      <strong>{pilot.realSendEnabled ? "الإرسال متاح للمجموعة التجريبية فقط، وبعد اعتمادك لكل طلب." : "الإرسال الحقيقي متوقف حاليًا."}</strong>
    </section>
    {message && <p className="auto-apply-notice" role="status">{message}</p>}
    <div className="auto-apply-layout"><section className="auto-apply-panel" aria-label="إعداد ملف التقديم">
      <h2>١ · اختياراتك</h2><p>مجالات التدريب التي تختارينها هي أساس المطابقة، ولا نستنتج اهتمامات واسعة من التخصص وحده.</p>
      <div className="auto-apply-form-grid"><label>المؤهل<select value={profile.educationLevel} onChange={(event) => update({ educationLevel: event.target.value })}>
        <option value="">اختاري المؤهل</option>{educationOptions.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select></label><label>التخصص<select value={profile.major} onChange={(event) => update({ major: event.target.value, preferredFields: [] })}>
        <option value="">اختاري تخصصك</option>{specializationOptions.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
      </select></label><label>تخصص آخر<input value={profile.customMajor} onChange={(event) => update({ customMajor: event.target.value })} placeholder="إذا لم تجدي تخصصك" /></label></div>
      <ChoiceChips label="مجالات التدريب التي تهمك" choices={possibleFields.map((item) => [item, item])}
        selected={profile.preferredFields} onChange={(preferredFields) => update({ preferredFields })} />
      {profile.preferredFields.includes("أخرى") && <label>اكتبي المجال<input value={profile.customField || ""} onChange={(event) => update({ customField: event.target.value })} /></label>}
      <ChoiceChips label="المدن المفضلة" choices={cityOptions.map((city) => [city, city])}
        selected={profile.preferredCities} onChange={(preferredCities) => update({ preferredCities })} />
      <label className="auto-apply-check"><input type="checkbox" checked={profile.allowRemote} onChange={(event) => update({ allowRemote: event.target.checked })} />أقبل التدريب عن بُعد</label>
      <ChoiceChips label="نوع التدريب" choices={trainingOptions} selected={profile.trainingTypes}
        onChange={(trainingTypes) => update({ trainingTypes })} />
      <div className="auto-apply-form-grid"><label>بداية التدريب المفضلة<input type="date" value={profile.trainingStartDate || ""} onChange={(event) => update({ trainingStartDate: event.target.value })} /></label>
        <label>المدة<input value={profile.trainingDuration || ""} onChange={(event) => update({ trainingDuration: event.target.value })} placeholder="مثال: 3 أشهر" /></label></div>
      <div className="auto-apply-field">
        <span className="auto-apply-field__label">طريقة العمل</span>
        <p>أراجع كل طلب أولًا</p>
      </div>
      <label className="auto-apply-check"><input type="checkbox" checked={profile.paused} onChange={(event) => update({ paused: event.target.checked })} />إيقاف التقديم التلقائي</label>
      <button disabled={busy} onClick={saveProfile}>حفظ الاختيارات</button>
    </section><div className="auto-apply-side"><section className="auto-apply-panel">
      <h2>٢ · سيرة أساسية واحدة</h2><p>تُستخدم نفس النسخة لكل طلب تجريبي. يمكنك استبدالها يدويًا للتقديمات المستقبلية.</p>
      {profile.resumeSnapshotId && <div className="auto-apply-selected"><span>السيرة المختارة: {profile.resumeSource === "uploaded" ? "PDF مرفوع" : "سيرة دربك"}</span>
        <button type="button" className="secondary" onClick={downloadResume}>تنزيل النسخة</button></div>}
      <div className="auto-apply-actions">{rewardResumeAvailable && <button disabled={busy} onClick={() => run(async () => {
        const { data } = await axios.post(`${API_BASE_URL}/api/auto-apply/resume/from-reward`, {}, { headers }); update(data);
      }, "اخترنا نسخة المكافأة النهائية كسيرة أساسية.")}>استخدام سيرة دربك المحفوظة</button>}
        <button disabled={busy} className="secondary" onClick={usePaidResume}>استخدام سيرتي الحالية بدربك</button>
        <label className="auto-apply-upload">رفع سيرة PDF<input type="file" accept="application/pdf,.pdf" onChange={(event) => uploadFile(event.target.files?.[0])} /></label>
      </div></section><section className="auto-apply-panel"><h2>بريد التقديم</h2>
        <p>اربط بريدك حتى تخرج طلبات التدريب من بريدك نفسه مستقبلًا.</p>
        <EmailConnection emailIdentity={emailIdentity} localConnectionEnabled={localConnectionEnabled} busy={busy}
          onConnect={connectGmail} onDisconnect={disconnectGmail} />
        <p>الربط وحده لا يرسل أي رسالة. ستراجعين كل طلب قبل الإرسال.</p>
      </section><section className="auto-apply-panel"><h2>٣ · معاينة المطابقة</h2>
        {matches.length === 0 && <><p>ما لقينا فرصًا موثقة تناسب اختياراتك حاليًا.</p>
          <p>دربك يبحث باستمرار عن فرص جديدة، وبتظهر لك هنا عند توفر فرصة مناسبة.</p></>}
        {recommendationGroups.map(([tier, label]) => {
          const group = matches.filter((item) => item.eligibility === tier);
          if (!group.length) return null;
          return <div key={tier}><h3>{label}</h3><div className="auto-apply-match-list">{group.map((item) =>
            <article key={item.targetKey}>
              <h4>{item.company}</h4>
              <p>{item.title} · {item.cities?.join("، ") || (item.remote ? "عن بُعد" : "المدينة غير محددة")}</p>
              <p>{channelLabel[item.channelType]}{item.deadline && ` · آخر موعد ${new Date(item.deadline).toLocaleDateString("ar-SA", { timeZone: "Asia/Riyadh" })}`}</p>
              <details><summary>ليش ظهرت لي؟</summary>
                <ul>{[...item.reasons, ...item.blockers].map((reason) => <li key={reason}>{reason}</li>)}</ul>
              </details>
              <button disabled={busy || (item.channelType === "EMAIL" && (!profile.resumeSnapshotId || profile.paused))}
                onClick={() => reviewMatch(item)}>راجع التقديم</button>
            </article>)}</div></div>;
        })}
      </section></div></div>
    <section className="auto-apply-panel auto-apply-dashboard"><h2>لوحة التقديم</h2>
      <div className="auto-apply-stats">{[["فرص مناسبة", matches.filter((item) => item.eligibility === "eligible").length], ["جاهزة للمراجعة", packageCount("ready_for_review")],
        ["تم التقديم", packageCount("sent")], ["تحتاج خطوة منك", packageCount("needs_action")], ["تم تخطيها", packageCount("skipped")]].map(([label, count]) =>
          <div key={label}><strong>{count}</strong><span>{label}</span></div>)}</div>
      <p className="auto-apply-status">Auto Apply {profile.paused || !pilot.realSendEnabled ? "متوقف" : "Pilot يعمل بالمراجعة أولًا"}</p>
      {credits && <div className="auto-apply-credits" role="status">
        <strong>رصيدك: {credits.remaining} من {credits.limit} تقديم</strong>
        <span>{credits.source === "plan" ? `باقة ${credits.label}${credits.periodEnd ? ` حتى ${new Date(credits.periodEnd).toLocaleDateString("ar-SA-u-nu-latn")}` : ""}` : "التجربة المجانية"} · ما ينحسب إلا التقديم اللي انرسل فعلًا</span>
      </div>}
      {schedules.length > 0 && <div className="auto-apply-schedule-list"><h3>الإرسال المجدول</h3>
        {schedules.map((item) => <div key={item.packageId}>
          <span>{packages.find((pkg) => String(pkg._id) === item.packageId)?.company || "جهة تدريب"}</span>
          <time>{item.status === "failed" ? "تعذر الإرسال" : item.label}</time>
          {item.status === "scheduled" && <button type="button" className="secondary" disabled={busy} onClick={() => cancelSchedule(item.packageId)}>إلغاء</button>}
        </div>)}
      </div>}
      <div className="auto-apply-package-list">{packages.map((item) => <article key={item._id}>
        <div><h3>{item.company || matches.find((match) => match.targetKey === item.targetKey)?.company || "جهة تدريب"}</h3>
          <span>{statusText[item.status] || item.status}</span></div>
        <p>طريقة التقديم: بريد إلكتروني · {item.matchedFields?.join("، ") || "المجال غير محدد"}</p>
        <p>السيرة: نسخة أساسية محفوظة · {item.matchReasons?.join(" · ") || item.blockers?.join(" · ")}</p>
        <button className="secondary" onClick={() => openPackage(item)}>مراجعة الرسالة</button>
        {item.status !== "skipped" && <button className="secondary" disabled={busy} onClick={() => act(item, "skip")}>تخطي</button>}
        {item.companyId && item.status !== "skipped" && <button className="secondary" disabled={busy} onClick={() => act(item, "exclude")}>استبعاد الجهة</button>}
      </article>)}{packages.length === 0 && <p>احفظي الملف والسيرة ثم جهزي الطلبات لرؤية المسودات هنا.</p>}</div>
    </section>
    {billing?.paymentsEnabled &&
      <AutoApplyPricing billing={billing} onChoose={choosePlan} busyPlanId={checkoutPlan} />}
    {selectedDestination && <div className="auto-apply-overlay" onClick={() => setSelectedDestination(null)}>
      <section className="auto-apply-review" role="dialog" aria-modal="true" aria-label="راجع التقديم" onClick={(event) => event.stopPropagation()}>
        <button className="secondary" onClick={() => setSelectedDestination(null)}>إغلاق</button>
        <h2>{selectedDestination.company}</h2>
        <p>{selectedDestination.title} · {channelLabel[selectedDestination.channelType]}</p>
        <button disabled={busy} onClick={openDestination}>فتح التقديم</button>
        {selectedDestination.opened && selectedDestination.channelType !== "DARBAK_APPLICATION" &&
          <button className="secondary" disabled={busy} onClick={confirmExternal}>تم التقديم</button>}
      </section>
    </div>}
    {selectedPackage && <div className="auto-apply-overlay" onClick={() => setSelectedPackage(null)}><section className="auto-apply-review" role="dialog" aria-modal="true" aria-label="مراجعة طلب التقديم" onClick={(event) => event.stopPropagation()}>
      <button className="secondary" onClick={() => setSelectedPackage(null)}>إغلاق</button><h2>راجعي رسالة التقديم</h2>
      {!pilot.firstSendConfirmed && pilot.realSendEnabled && <div className="auto-apply-test-warning"><strong>قبل أول إرسال</strong>
        <p>سيتم إرسال الطلب من بريدك المرتبط إلى الجهة الظاهرة أمامك.</p>
        <p>راجع السيرة والمستندات والرسالة قبل الإرسال.</p>
        <button disabled={busy} onClick={confirmFirstSend}>فهمت وأؤكد</button></div>}
      <dl className="auto-apply-review-details">
        <div><dt>الجهة</dt><dd>{selectedPackage.company || "جهة تدريب"}</dd></div>
        <div><dt>سبب المطابقة</dt><dd>{[...(selectedPackage.matchReasons || []), ...(selectedPackage.blockers || [])].slice(0, 3).join(" · ") || "تفاصيل المطابقة غير متاحة"}</dd></div>
        <div><dt>البريد الأصلي للجهة</dt><dd dir="ltr">{selectedPackage.originalTargetEmail || "غير متاح"}</dd></div>
        <div><dt>السيرة المستخدمة</dt><dd>{selectedPackage.resumeFilename || "resume.pdf"}</dd></div>
        <div><dt>المرفقات</dt><dd>السيرة الذاتية</dd></div>
        {selectedPackage.requiredDocuments?.some((document) => document !== "resume") &&
          <div><dt>مستندات إضافية مطلوبة</dt><dd>{selectedPackage.requiredDocuments.filter((document) => document !== "resume")
            .map((document) => documentLabel[document] || document).join("، ")}</dd></div>}
      </dl>
      <label>عنوان الرسالة<input value={editor.subject} onChange={(event) => setEditor({ ...editor, subject: event.target.value })} /></label>
      <label>رسالة التقديم<textarea rows="9" value={editor.body} onChange={(event) => setEditor({ ...editor, body: event.target.value })} /></label>
      {testSendResult && <div className="auto-apply-test-success" role="status"><strong>تم التقديم ✓</strong>
        <span dir="ltr">{testSendResult.senderEmail} → {testSendResult.recipient}</span>
        <time>{new Date(testSendResult.sentAt).toLocaleString("ar-SA")}</time>
        <p>هل كان هذا التقديم مناسبًا لك؟</p>
        <div className="auto-apply-actions"><button onClick={() => submitFeedback(true)}>👍 مناسب</button>
          <select aria-label="سبب عدم مناسبة التقديم" value={feedbackReason} onChange={(event) => setFeedbackReason(event.target.value)}>
            <option value="">اختاري السبب عند عدم المناسبة</option><option value="major">التخصص</option>
            <option value="field">المجال</option><option value="city">المدينة</option>
            <option value="documents">المستندات</option><option value="company">الجهة</option><option value="other">سبب آخر</option>
          </select><button disabled={!feedbackReason} onClick={() => submitFeedback(false)}>👎 مو مناسب</button></div>
      </div>}
      <div className="auto-apply-actions"><button disabled={busy} onClick={() => act(selectedPackage, "edit", editor)}>حفظ التعديل</button>
        {selectedPackage.status !== "approved" && selectedPackage.status !== "sent" && <button disabled={busy || selectedPackage.eligibility !== "eligible" || selectedPackage.status === "needs_action"}
          onClick={() => act(selectedPackage, "approve", editor)}>اعتماد الرسالة</button>}
        {selectedPackage.status === "approved" && !scheduleFor(selectedPackage._id) && <>
          <button disabled={busy || !pilot.realSendEnabled || !pilot.firstSendConfirmed || Boolean(testSendResult) || credits?.remaining === 0}
            onClick={schedulePackage}>جدولة الإرسال في أفضل وقت</button>
          <button className="secondary" disabled={busy || !pilot.realSendEnabled || !pilot.firstSendConfirmed || Boolean(testSendResult) || credits?.remaining === 0}
            onClick={sendPackageReal}>أرسل الآن</button></>}
        {scheduleFor(selectedPackage._id) && <p className="auto-apply-scheduled-note">مجدول: {scheduleFor(selectedPackage._id).label} (بتوقيت الرياض)
          <button type="button" className="secondary" disabled={busy} onClick={() => cancelSchedule(selectedPackage._id)}>إلغاء الجدولة</button></p>}
        <button className="secondary" disabled={busy} onClick={() => act(selectedPackage, "skip")}>تخطي</button></div>
    </section></div>}
  </main>;
}
