import React, { useState } from "react";
import axios from "axios";
import API_BASE_URL from "../../config/api";

const endpoint = API_BASE_URL + "/api/admin/auto-apply-supply/editorial";
const provenanceLabels = {
  DARBAK_EDITORIAL: "مراجعة دربك",
  COMPANY_CONFIRMED: "تأكيد الجهة",
  OFFICIAL_EVIDENCE: "دليل رسمي",
  AUTOMATED_DISCOVERY: "اكتشاف آلي",
  LEGACY_IMPORT: "استيراد توثيق سابق",
};

export default function AutoApplyEditorialSupply({ password }) {
  const [preview, setPreview] = useState(null);
  const [receipt, setReceipt] = useState(null);
  const [confirmed, setConfirmed] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const auth = { headers: { "x-admin-password": password } };

  const run = async (work) => {
    setBusy(true);
    setError("");
    try { await work(); }
    catch { setError("تعذر تأكيد العملية. حدّث المعاينة قبل المحاولة مرة أخرى."); }
    finally { setBusy(false); }
  };
  const refresh = async () => setPreview((await axios.get(endpoint, auth)).data);
  const apply = () => run(async () => {
    const { data } = await axios.post(endpoint, { token: preview.token }, auth);
    setReceipt({ changes: data.changes, counts: data.counts, inventory: data.inventory });
    await refresh();
  });
  const approve = (item) => run(async () => {
    await axios.post(`${endpoint}/${encodeURIComponent(item._id)}/approve-email`, {
      confirmed: confirmed === item._id, contentHash: item.contentHash,
    }, auth);
    setConfirmed("");
    await refresh();
  });

  return <section aria-label="توريد فرص دربك المنشورة">
    <button type="button" disabled={busy} onClick={() => run(refresh)}>معاينة فرص دربك المنشورة</button>
    {busy && <p role="status">جارٍ العمل على توريد الفرص…</p>}
    {error && <p role="alert">{error}</p>}
    {preview && <>
      <p>منشور: {preview.counts.published} · تدريب مفتوح: {preview.counts.openTraining} · منتهي أو مغلق: {preview.counts.expiredClosed}</p>
      <p>رابط خارجي: {preview.counts.external} · تقديم دربك: {preview.counts.native} · بريد: {preview.counts.email}</p>
      <p>سجلات صالحة للاستيراد أو المراجعة: {preview.planned} · إجمالي المخزون: {preview.inventory.total} · موثّق مؤهل: {preview.inventory.eligible}</p>
      {!!preview.planned && !receipt && <button type="button" disabled={busy} onClick={apply}>استيراد فرص دربك المنشورة</button>}
      {!!preview.provenance.length && <details>
        <summary>مصادر فرص دربك في المخزون</summary>
        <ul>{preview.provenance.map((item, index) => <li key={index}>
          <a href={item.source} target="_blank" rel="noreferrer">{item.company} · {item.title}</a>
          <p>دربك · {provenanceLabels[item.verificationProvenance]} · {item.channelType} · {item.verificationStatus}</p>
        </li>)}</ul>
      </details>}
      {!!preview.queue.length && <details>
        <summary>قنوات البريد التي تحتاج مراجعة ({preview.queue.length})</summary>
        <ul>{preview.queue.map((item) => <li key={item._id}>
          <a href={item.sourceUrl} target="_blank" rel="noreferrer">{item.companyName} · {item.opportunityTitle}</a>
          <p dir="ltr">{item.destinationEmail}</p>
          <p>{item.evidenceText}</p>
          {item.canApprove === false && <p>هذا بريد عام ويحتاج عنوانًا مخصصًا للتقديم.</p>}
          <label><input type="checkbox" checked={confirmed === item._id} disabled={busy || item.canApprove === false}
            onChange={(event) => setConfirmed(event.target.checked ? item._id : "")} />
            أؤكد أن هذا البريد مخصص لاستقبال طلبات التدريب لهذه الفرصة</label>{" "}
          <button type="button" disabled={busy || item.canApprove === false || confirmed !== item._id} onClick={() => approve(item)}>اعتماد كقناة تقديم</button>
        </li>)}</ul>
      </details>}
      <details>
        <summary>تفاصيل المخزون وتجربة الترشيح</summary>
        <pre dir="ltr" aria-label="معاينة توريد فرص دربك">{JSON.stringify({ counts: preview.counts, inventory: preview.inventory }, null, 2)}</pre>
      </details>
    </>}
    {receipt && <details open>
      <summary>نتيجة استيراد فرص دربك المنشورة</summary>
      <pre dir="ltr" aria-label="نتيجة استيراد فرص دربك">{JSON.stringify(receipt, null, 2)}</pre>
    </details>}
  </section>;
}
