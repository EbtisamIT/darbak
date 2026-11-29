import React, { useCallback, useEffect, useState } from "react";
import axios from "axios";
import API_BASE_URL from "../config/api";
import { advertisingStatus } from "../utils/companyAdvertising";

const endpoint = API_BASE_URL + "/api/admin/company-advertising";
const filters = ["PAID_PENDING_REVIEW", "PAYMENT_PENDING", "ACTIVE", "REJECTED", "EXPIRED", "CANCELLED"];
const labels = { impressions: "مرات الظهور", opens: "فتح الفرصة", applyClicks: "النقر على التقديم", applications: "طلبات دربك" };
const formatDate = (value) => value ? new Date(value).toLocaleDateString("ar-SA", { timeZone: "Asia/Riyadh" }) : "—";

function OrderRow({ order, busy, onAction, onMetrics, metrics }) {
  const [companySlug, setCompanySlug] = useState("");
  const [verified, setVerified] = useState(false);
  const [note, setNote] = useState("");
  const draft = order.opportunityDraft;
  const pending = order.orderStatus === "PAID_PENDING_REVIEW";
  const launchOffer = order.offerCode === "launch_offer";
  const finalAmount = order.finalAmount ?? order.amount;
  const details = [
    ["الجهة", order.company.name], ["مسؤول التواصل", order.contact.name], ["بريد العمل", order.contact.workEmail],
    ["الهاتف", order.contact.phone], ["الموقع", order.company.website], ["الشعار", order.company.logoUrl],
    ["الباقة", order.packageSnapshot.name], ["التسعير", launchOffer ? "عرض الإطلاق" : "السعر الاعتيادي"],
    ...(launchOffer ? [["السعر الأساسي", (order.baseAmount / 100) + " ريال"], ["خصم الإطلاق", (order.discountAmount / 100) + " ريال"]] : []),
    ["الإجمالي", (finalAmount / 100) + " ريال"], ["الدفع", order.paymentStatus === "PAID" ? "مؤكد" : "غير مؤكد"],
    ["مرجع الدفع", order.paymentId], ["تاريخ الطلب", formatDate(order.createdAt)], ["التخصصات", draft.majors.join("، ")],
    ["نوع التدريب", draft.trainingType], ["المدينة", draft.city], ["آخر موعد", formatDate(draft.deadline)],
    ["الوصف", draft.description], ["طريقة التقديم", draft.applicationMethod === "darbak" ? "داخل دربك" : draft.applicationEmail || draft.applicationUrl],
    ["انتهاء الإعلان", order.expiresAt && formatDate(order.expiresAt)], ["سبب الرفض", order.reviewNote],
  ];
  return <details style={{ borderBlockEnd: "1px solid var(--app-border)", paddingBlock: 12 }}>
    <summary style={{ cursor: "pointer", overflowWrap: "anywhere" }}><strong>{order.company.name}</strong> · {draft.title} · {advertisingStatus[order.orderStatus]}{launchOffer && " · عرض الإطلاق"}</summary>
    <dl>{details.filter(([, value]) => value).map(([label, value]) => (
      <div key={label} style={{ display: "grid", gridTemplateColumns: "minmax(95px, 23%) minmax(0, 1fr)", gap: 8, marginBottom: 7 }}>
        <dt>{label}</dt><dd style={{ margin: 0, overflowWrap: "anywhere" }}>{value}</dd>
      </div>
    ))}</dl>
    {pending && <div style={{ display: "grid", gap: 9, maxWidth: 460 }}>
      <label>الرابط المختصر لجهة منشورة <input value={companySlug} onChange={(event) => setCompanySlug(event.target.value)} style={{ maxWidth: "100%" }} /></label>
      <small>اتركوه فارغًا لإنشاء صفحة للجهة الجديدة.</small>
      <label><input type="checkbox" checked={verified} onChange={(event) => setVerified(event.target.checked)} /> تحققت من صفة ممثل الجهة</label>
      <button type="button" disabled={busy || !verified} onClick={() => onAction({ action: "activate", companySlug, companyVerified: verified })}>اعتماد ونشر</button>
      <label>سبب الرفض <textarea value={note} onChange={(event) => setNote(event.target.value)} maxLength={800} style={{ maxWidth: "100%" }} /></label>
      <button type="button" disabled={busy || !note.trim()} onClick={() => onAction({ action: "reject", note })}>رفض</button>
    </div>}
    {["DRAFT", "PAYMENT_PENDING"].includes(order.orderStatus) && <button type="button" disabled={busy} onClick={() => onAction({ action: "refresh_payment" })}>التحقق من الدفع</button>}
    {order.opportunityId && <button type="button" disabled={busy} onClick={onMetrics}>عرض الإحصاءات</button>}
    {metrics && <ul>{Object.entries(metrics).filter(([, count]) => count !== null).map(([key, count]) =>
      <li key={key}>{labels[key]} · {count}</li>)}</ul>}
  </details>;
}

export default function CompanyAdvertisingAdmin({ password, cardStyle }) {
  const [status, setStatus] = useState("PAID_PENDING_REVIEW");
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState([]);
  const [hasMore, setHasMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [metrics, setMetrics] = useState({});
  const [portalUrl, setPortalUrl] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const fetchOrders = useCallback(async (signal) => {
    const { data } = await axios.get(endpoint, { params: { status, page }, headers: { "x-admin-password": password }, signal });
    setRows(data.data);
    setHasMore(data.hasMore);
  }, [page, password, status]);

  useEffect(() => {
    if (!password) return;
    const controller = new AbortController();
    setError("");
    setBusy(true);
    fetchOrders(controller.signal).catch(() => {
      if (!controller.signal.aborted) setError("تعذّر تحميل طلبات الإعلان.");
    }).finally(() => {
      if (!controller.signal.aborted) setBusy(false);
    });
    return () => controller.abort();
  }, [fetchOrders, password]);

  async function submit(orderId, values) {
    setBusy(true); setError(""); setPortalUrl(""); setConfirmation("");
    try {
      const { data } = await axios.post(endpoint + "/" + orderId + "/action", values, { headers: { "x-admin-password": password } });
      setPortalUrl(data.portalUrl || "");
      if (data.orderStatus === "ACTIVE") setConfirmation("تم تفعيل الإعلان.");
      if (data.orderStatus === "REJECTED") setConfirmation("تم رفض الطلب.");
      await fetchOrders();
    } catch (failure) { setError(failure.response?.data?.error || "تعذّر إكمال الإجراء."); }
    finally { setBusy(false); }
  }

  async function readMetrics(orderId) {
    setBusy(true); setError("");
    try {
      const { data } = await axios.get(endpoint + "/" + orderId + "/analytics", { headers: { "x-admin-password": password } });
      setMetrics((current) => ({ ...current, [orderId]: data }));
    } catch { setError("تعذّر قراءة الإحصاءات."); }
    finally { setBusy(false); }
  }

  return <section style={cardStyle} dir="rtl">
    <h2>إعلانات الشركات</h2>
    <label>حالة الطلب <select value={status} disabled={busy} onChange={(event) => {
      setStatus(event.target.value); setPage(1);
    }}>{filters.map((value) => <option key={value} value={value}>{advertisingStatus[value]}</option>)}</select></label>
    {confirmation && <p role="status">{confirmation} {portalUrl && <a href={portalUrl} target="_blank" rel="noreferrer">فتح رابط بوابة الشركة</a>}</p>}
    {error && <p role="alert">{error}</p>}
    {busy && <p role="status">جارٍ التحميل…</p>}
    {!busy && !rows.length && <p>ما فيه طلبات في هذه الحالة.</p>}
    {rows.map((order) => <OrderRow key={order._id} order={order} busy={busy} metrics={metrics[order._id]}
      onAction={(values) => submit(order._id, values)} onMetrics={() => readMetrics(order._id)} />)}
    {page > 1 && <button type="button" disabled={busy} onClick={() => setPage(page - 1)}>السابق</button>}
    {hasMore && <button type="button" disabled={busy} onClick={() => setPage(page + 1)}>التالي</button>}
  </section>;
}
