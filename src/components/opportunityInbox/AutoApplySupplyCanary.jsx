import React, { useState } from "react";
import axios from "axios";
import AutoApplyEditorialSupply from "./AutoApplyEditorialSupply";
import API_BASE_URL from "../../config/api";

const bootstrapEndpoint = API_BASE_URL + "/api/admin/auto-apply-supply/bootstrap";
const summaryEndpoint = API_BASE_URL + "/api/admin/auto-apply-supply/shadow-summary";
const endpoint = API_BASE_URL + "/api/admin/auto-apply-supply/canary";

export default function AutoApplySupplyCanary({ password }) {
  const [open, setOpen] = useState(false);
  const [shadow, setShadow] = useState(null);
  const [bootstrap, setBootstrap] = useState(null);
  const [bootstrapResult, setBootstrapResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState(null);
  const [diagnostic, setDiagnostic] = useState(null);
  const [error, setError] = useState("");
  const auth = { headers: { "x-admin-password": password } };

  async function refresh() {
    const { data } = await axios.get(endpoint, auth);
    setReport(data);
  }

  async function read() {
    setBusy(true);
    setError("");
    try { await refresh(); }
    catch (failure) {
      setError(failure.response?.status === 404 ? "اختبار التوريد مقفّل على الخادم." : "تعذر تحميل تقرير التوريد.");
    } finally { setBusy(false); }
  }

  async function readShadow() {
    setBusy(true);
    setError("");
    try { setShadow((await axios.get(summaryEndpoint, auth)).data); }
    catch { setError("تعذر تحميل الملخص اليومي للتوريد."); }
    finally { setBusy(false); }
  }

  async function run() {
    setBusy(true);
    setError("");
    try { await axios.post(endpoint, {}, auth); }
    catch { setError("تعذر استلام نتيجة التشغيل. راجع السجل قبل أي تشغيل آخر."); }
    try { await refresh(); }
    catch { setError("تعذر تحديث التقرير. يمكن تحديثه دون بدء تشغيل جديد."); }
    finally { setBusy(false); }
  }

  async function probe() {
    setBusy(true);
    setError("");
    try {
      const { data } = await axios.post(endpoint + "/diagnostic", {}, auth);
      setDiagnostic(data);
    } catch {
      setError("تعذر تشغيل تشخيص المصنّف.");
    } finally { setBusy(false); }
  }

  async function repairIdentities() {
    setBusy(true);
    setError("");
    try {
      await axios.post(endpoint + "/repair-identities", {}, auth);
      await refresh();
    } catch {
      setError("تعذر تأكيد تصحيح أسماء الجهات. حدّث التقرير لمراجعة النتيجة.");
    } finally { setBusy(false); }
  }

  async function readBootstrap() {
    setBusy(true);
    setError("");
    try { setBootstrap((await axios.get(bootstrapEndpoint, auth)).data); }
    catch { setError("تعذر تحميل معاينة التوريد السابق."); }
    finally { setBusy(false); }
  }

  async function applyBootstrap() {
    setBusy(true);
    setError("");
    try {
      const { data } = await axios.post(bootstrapEndpoint, { token: bootstrap.token }, auth);
      setBootstrapResult(data);
      setBootstrap(null);
      await refresh();
    } catch {
      setError("تعذر تأكيد الاستيراد. حدّث المعاينة لمعرفة السجلات المتبقية.");
      setBootstrap(null);
    } finally { setBusy(false); }
  }

  const readiness = report?.readiness;
  const runnable = readiness?.nextSlot && readiness.realSendingOff && readiness.standardCollectorOff &&
    readiness.searchConfigured && readiness.openAiConfigured;
  const needsRepair = report?.runs?.some((item) => item.reprocessed?.some((row) => row.identityRepairNeeded));
  return <section className="oi-pilot-monitor" aria-label="اختبار توريد Auto Apply">
    <button type="button" disabled={busy} onClick={() => {
      setOpen(!open);
      if (!open) void read();
    }}>{open ? "إخفاء اختبار التوريد" : "اختبار توريد Auto Apply"}</button>
    {open && <>
      <div className="oi-actions">
        <button type="button" disabled={busy} onClick={read}>تحديث تقرير التوريد</button>
        <button type="button" disabled={busy} onClick={readBootstrap}>معاينة التوريد الموثّق سابقًا</button>
        {readiness?.standardCollectorOff === false && <button type="button" disabled={busy} onClick={readShadow}>ملخص التوريد اليومي</button>}
        {needsRepair && <button type="button" disabled={busy} onClick={repairIdentities}>تصحيح أسماء الجهات من السجل السابق</button>}
        {runnable && readiness.nextSlot === 3 && <button type="button" disabled={busy || Boolean(diagnostic)} onClick={probe}>تشخيص OpenAI ببيانات اصطناعية</button>}
        {runnable && <button type="button" disabled={busy} onClick={run}>تشغيل اختبار التوريد {readiness.nextSlot}</button>}
      </div>
      {busy && <p role="status">جارٍ العمل على اختبار التوريد…</p>}
      {error && <p role="alert">{error}</p>}
      {report?.supply && <p>إجمالي التوريد: {report.supply.total} · موثّق: {report.supply.statuses.VERIFIED || 0}
        {" · "}مؤهل: {report.supply.eligible} · مرجّح: {report.supply.statuses.LIKELY || 0}
        {" · "}يحتاج مراجعة: {report.supply.statuses.NEEDS_REVIEW || 0} · أعضاء المجموعة التجريبية: {report.pilotAllowlisted}</p>}
      {bootstrap && <section aria-label="معاينة التوريد السابق">
        <p>موثّق محدد: {bootstrap.legacy.targeted} · موثّق عام: {bootstrap.legacy.general} · سجلات أخرى: {bootstrap.legacy.other}</p>
        <p>موثّق حاليًا: {bootstrap.decisions.VERIFIED} · مرجّح: {bootstrap.decisions.LIKELY} · يحتاج مراجعة: {bootstrap.decisions.NEEDS_REVIEW}
          {" · "}منتهي: {bootstrap.decisions.EXPIRED} · مرفوض: {bootstrap.decisions.REJECTED}</p>
        <p>استيراد معلّق: {bootstrap.pendingImports} · إعادة تحقق: {bootstrap.awaitingRecheck}</p>
        {(bootstrap.pendingImports > 0 || bootstrap.awaitingRecheck > 0) &&
          <button type="button" disabled={busy} onClick={applyBootstrap}>استيراد وإعادة تحقق التوريد السابق</button>}
        <details><summary>مصادر وأدلة السجلات</summary>
          <ul>{bootstrap.provenance.map((item, index) => <li key={index}>
            <strong>{item.company}</strong>{item.title && ` · ${item.title}`}
            {` · ${item.channelType} · ${item.verificationStatus}`}
            <p>{[item.imported && "استيراد توثيق سابق", item.discovery && "اكتشاف آلي"].filter(Boolean).join(" · ")}</p>
            {item.source && <a href={item.source} target="_blank" rel="noreferrer">المصدر</a>}
            {item.evidence && <p>{item.evidence}</p>}
            {item.lastCheckedAt && <time dateTime={item.lastCheckedAt}>{new Date(item.lastCheckedAt).toLocaleDateString("ar-SA", { timeZone: "Asia/Riyadh" })}</time>}
          </li>)}</ul>
        </details>
      </section>}
      {bootstrapResult && <details open><summary>نتيجة الاستيراد وتجربة الترشيحات</summary>
        <pre dir="ltr" aria-label="نتيجة استيراد التوريد">{JSON.stringify(bootstrapResult, null, 2)}</pre>
      </details>}
      <AutoApplyEditorialSupply password={password} />
      {shadow && <section aria-label="ملخص التوريد اليومي">
        <h3>التوريد الداخلي · {shadow.daily.date}</h3>
        <p>المخزون الموثّق المؤهل · {shadow.verifiedEligibleSupplyCount}</p>
        <p>جديد · {shadow.daily.created} | محدث · {shadow.daily.updated} | مكرر · {shadow.daily.duplicates} | صُنّف · {shadow.daily.classified}</p>
        <p>موثّق جديد · {shadow.daily.newVerified} | مرجح · {shadow.daily.newLikely} | يحتاج مراجعة · {shadow.daily.newNeedsReview}</p>
        <p>أُعيد التحقق · {shadow.daily.rechecked} | رُقّي · {shadow.daily.promoted} | غير محسوم · {shadow.daily.unresolved}</p>
        <p>مرفوض · {shadow.daily.rejected} | منتهٍ · {shadow.daily.expired}</p>
        <p>فشل الاكتشاف · {shadow.daily.collectorFailures} | فشل التصنيف · {shadow.daily.aiFailures} | فشل الجلب · {shadow.daily.fetchFailures}</p>
        {shadow.warnings.length > 0 && <ul role="alert">{shadow.warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul>}
        <details><summary>آخر جولتين</summary><pre dir="ltr" aria-label="آخر تشغيل للتوريد">{JSON.stringify({
          discovery: shadow.latestDiscovery, verification: shadow.latestVerification,
        }, null, 2)}</pre></details>
      </section>}
      {diagnostic && <div className="oi-run-history"><pre dir="ltr" aria-label="تقرير تشخيص OpenAI">{JSON.stringify(diagnostic, null, 2)}</pre></div>}
      {report && <div className="oi-run-history"><pre dir="ltr" aria-label="تقرير اختبار التوريد">{JSON.stringify(report, null, 2)}</pre></div>}
    </>}
  </section>;
}
