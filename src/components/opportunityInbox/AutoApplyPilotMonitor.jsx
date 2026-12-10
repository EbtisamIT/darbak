import React, { useEffect, useState } from "react";
import axios from "axios";
import API_BASE_URL from "../../config/api";
import { getStoredAccessIdentity } from "../../utils/premiumAccess";

export default function AutoApplyPilotMonitor({ password }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [open, setOpen] = useState(false);
  const [recommendations, setRecommendations] = useState(null);
  const [lookupEmail, setLookupEmail] = useState("");
  const [accounts, setAccounts] = useState(null);
  const [lookingUp, setLookingUp] = useState(false);
  const [sessionAccount, setSessionAccount] = useState("");
  const [sessionMessage, setSessionMessage] = useState("");
  const resolveAccount = async (event) => {
    event.preventDefault();
    setLookingUp(true); setError(""); setAccounts(null); setSessionAccount(""); setSessionMessage("");
    try {
      const { data: result } = await axios.post(`${API_BASE_URL}/api/admin/auto-apply/pilot-monitor/resolve-account`,
        { email: lookupEmail }, { headers: { "x-admin-password": password } });
      setAccounts(result.accounts);
      if (result.accounts.length < 2) return;
      const identity = getStoredAccessIdentity();
      const contact = identity.contact || identity.email || "";
      if (contact.toLowerCase() !== lookupEmail.trim().toLowerCase() || !identity.accessCode) {
        setSessionMessage("سجّلي دخولك إلى حساب دربك المطلوب على هذا المتصفح ثم أعيدي التحديد.");
        return;
      }
      try {
        const { data: session } = await axios.post(`${API_BASE_URL}/api/admin/auto-apply/pilot-monitor/resolve-session`,
          { email: lookupEmail }, { headers: {
            "x-admin-password": password, "x-darbak-contact": contact, "x-darbak-access-code": identity.accessCode,
          } });
        if (result.accounts.some((account) => account.id === session.id)) setSessionAccount(session.id);
      } catch {
        setSessionMessage("تعذر تأكيد جلسة الحساب. أعيدي تسجيل الدخول ثم التحديد.");
      }
    } catch (requestError) {
      setError(requestError.response?.data?.error || "تعذر تحديد الحساب.");
    } finally {
      setLookingUp(false);
    }
  };
  const [loadingRecommendations, setLoadingRecommendations] = useState(false);
  const inspectRecommendations = async (userId) => {
    setLoadingRecommendations(true); setError(""); setRecommendations(null);
    try {
      const { data: report } = await axios.get(`${API_BASE_URL}/api/admin/auto-apply/pilot-monitor/${userId}/recommendations`,
        { headers: { "x-admin-password": password } });
      setRecommendations(report);
    } catch (requestError) {
      setError(requestError.response?.data?.error || "تعذر تحميل معاينة التوصيات.");
    } finally {
      setLoadingRecommendations(false);
    }
  };

  useEffect(() => {
    if (!open || !password) return;
    const controller = new AbortController();
    axios.get(`${API_BASE_URL}/api/admin/auto-apply/pilot-monitor`, {
      headers: { "x-admin-password": password },
      signal: controller.signal,
    }).then(({ data: result }) => setData(result))
      .catch((requestError) => {
        if (!controller.signal.aborted) setError(requestError.response?.data?.error || "تعذر تحميل المتابعة.");
      });
    return () => controller.abort();
  }, [open, password]);

  return <section className="oi-pilot-monitor">
    <button type="button" onClick={() => setOpen((value) => !value)}>
      {open ? "إخفاء متابعة Auto Apply Pilot" : "متابعة Auto Apply Pilot"}
    </button>
    {open && <div>
      {error && <p className="oi-error">{error}</p>}
      {!data && !error && <p>جارٍ تحميل المتابعة…</p>}
      {data && <>
        <p><strong>{data.allowlisted}/5</strong> مستخدمين · الإرسال الحقيقي: {data.enabled ? "مفعّل" : "متوقف"}</p>
        {data.allowlisted === 0 && <form onSubmit={resolveAccount}>
          <label>بريد حساب دربك<input type="email" required value={lookupEmail} onChange={(event) => setLookupEmail(event.target.value)} /></label>
          <button type="submit" disabled={lookingUp}>تحديد الحساب التجريبي</button>
        </form>}
        {sessionMessage && <p>{sessionMessage}</p>}
        {accounts && (accounts.length ? <ul>{accounts.map((account) => <li key={account.id}>
          {account.id === sessionAccount && <strong>حساب الجلسة الحالية · </strong>}<bdi>{account.id}</bdi> · {account.hasPreferences ? "تفضيلات محفوظة" : "تفضيلات غير محفوظة"}
          {" · "}Gmail: <bdi>{account.gmail || "غير متصل"}</bdi>
        </li>)}</ul> : <p>لم نجد حساب دخول مطابقًا.</p>)}
        <p>الحد: {data.limits.total} إجماليًا · {data.limits.daily} يوميًا لكل مستخدم</p>
        <div className="oi-run-history"><table><thead><tr>
          <th>المستخدم</th><th>مطابق</th><th>راجع</th><th>أرسل</th><th>تخطى</th><th>مناسب/غير مناسب</th><th>ردود</th><th>مقابلات</th><th>قبول</th><th>فشل</th>
        </tr></thead><tbody>{data.rows.map((row) => <tr key={row.userId}>
          <td><bdi>{row.userId}</bdi><br /><button type="button" disabled={loadingRecommendations}
            onClick={() => inspectRecommendations(row.userId)}>معاينة التوصيات</button></td><td>{row.matched}</td><td>{row.reviewed}</td><td>{row.sent}</td>
          <td>{row.skipped}</td><td>{row.feedback.suitable}/{row.feedback.unsuitable}</td>
          <td>{row.outcomes.replies}</td><td>{row.outcomes.interviews}</td><td>{row.outcomes.acceptances}</td><td>{row.failures}</td>
        </tr>)}</tbody></table></div>
        {recommendations && <section aria-label="معاينة توصيات المستخدم التجريبي">
          <p>المخزون المؤهل: {recommendations.eligibleSupply} · التوصيات: {recommendations.total} · الأفضل: {recommendations.top}
            {" · "}تحتاج مراجعة: {recommendations.needsReview} · إضافية: {recommendations.additional}</p>
          <p>استُبعدت قنوات مكررة: {recommendations.hiddenDuplicates} · سبق التقديم: {recommendations.alreadyApplied}</p>
          <p>{recommendations.hasPreferences ? "تفضيلات التقديم محفوظة." : "لم يحفظ المستخدم تفضيلات التقديم بعد."}
            {" · "}Gmail: <bdi>{recommendations.gmail || "غير متصل"}</bdi></p>
          {recommendations.sample.map((item, index) => <div key={index}>
            <strong>{item.company} · {item.title}</strong>
            <p>{item.cities.join("، ") || (item.remote ? "عن بُعد" : "المدينة غير محددة")} · <bdi>{item.channelType}</bdi></p>
            <p>{item.reasons.join(" · ")} · {item.matchedFields.join("، ")}</p>
          </div>)}
        </section>}
        <div className="oi-run-history"><table><thead><tr>
          <th>الجهة</th><th>الوجهة</th><th>توثيق القناة</th><th>حالة المزود</th>
        </tr></thead><tbody>{data.recent.map((row) => <tr key={`${row.userId}-${row.packageId}`}>
          <td>{row.company}</td><td dir="ltr">{row.destination}</td><td>{row.verificationStatus} · {row.channelType}</td><td>{row.providerStatus}</td>
        </tr>)}</tbody></table></div>
      </>}
    </div>}
  </section>;
}
