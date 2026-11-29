import React, { useCallback, useEffect, useRef, useState } from "react";
import axios from "axios";
import { Link, useLocation } from "react-router-dom";
import { FiArrowLeft, FiCheck, FiTarget, FiUsers } from "react-icons/fi";
import API_BASE_URL from "../config/api";
import { advertisingStatus } from "../utils/companyAdvertising";
import "./CompanyAdvertisingPage.css";

export const advertisingEndpoint = API_BASE_URL + "/api/company-advertising";
const supportUrl = "mailto:info@darbak.space";
const price = (halalas) => new Intl.NumberFormat("ar-SA").format(halalas / 100) + " ريال";
const initialDraft = {
  companyName: "", contactName: "", workEmail: "", phone: "", website: "", logoUrl: "",
  title: "", trainingType: "", city: "", majors: "", deadline: "", description: "", applicationMethod: "website", applicationUrl: "", applicationEmail: "",
};

const priceRows = (pricing) => [
  ...(pricing.offerCode === "launch_offer" ? [
    ["السعر الأساسي", price(pricing.baseAmount)],
    ["خصم الإطلاق", price(pricing.discountAmount)],
  ] : []),
  ["الإجمالي", price(pricing.finalAmount ?? pricing.amount)],
];

const paymentLabels = { UNPAID: "غير مدفوع", PENDING: "بانتظار التأكيد", PAID: "مدفوع" };

function InfoRows({ rows }) {
  return <dl className="advertising-key-value">{rows.map(([label, value]) => (
    <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
  ))}</dl>;
}

export default function CompanyAdvertisingPage() {
  const { pathname, hash } = useLocation();
  const isReceipt = pathname.endsWith("/order");
  const token = isReceipt ? hash.slice(1) : "";
  const [catalog, setCatalog] = useState(null);
  const [selected, setSelected] = useState(null);
  const [draft, setDraft] = useState(initialDraft);
  const [step, setStep] = useState("details");
  const [receipt, setReceipt] = useState(null);
  const [receiptPayment, setReceiptPayment] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const form = useRef(null);
  const receiptToken = useRef(null);

  const loadReceipt = useCallback(async (signal) => {
    setBusy(true);
    setError("");
    try {
      const { data } = await axios.get(advertisingEndpoint + "/orders/" + encodeURIComponent(token), { signal });
      setReceipt(data.order);
      setReceiptPayment(data.paymentUrl);
    } catch (failure) {
      if (!signal?.aborted) setError(failure.response?.data?.error || "تعذّر التحقق من الطلب حاليًا.");
    } finally {
      if (!signal?.aborted) setBusy(false);
    }
  }, [token]);

  useEffect(() => {
    const controller = new AbortController();
    if (isReceipt && token) {
      void loadReceipt(controller.signal);
    } else if (!isReceipt) {
      axios.get(advertisingEndpoint + "/packages", { signal: controller.signal })
        .then(({ data }) => setCatalog(data))
        .catch(() => { if (!controller.signal.aborted) setError("تعذّر تحميل الباقات حاليًا."); });
    }
    return () => controller.abort();
  }, [isReceipt, loadReceipt, token]);

  const choose = (plan) => {
    if (receiptToken.current) return;
    setSelected(plan);
    setDraft((value) => ({ ...value, trainingType: value.trainingType || catalog.trainingTypes[0] }));
    setStep("details");
    setError("");
    window.requestAnimationFrame(() => form.current?.scrollIntoView?.({ behavior: "smooth", block: "start" }));
  };

  async function pay() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      receiptToken.current ||= window.crypto.randomUUID();
      const { data } = await axios.post(advertisingEndpoint + "/orders", {
        receiptToken: receiptToken.current,
        packageId: selected.id,
        expectedFinalAmount: selected.finalAmount ?? selected.amount,
        company: { name: draft.companyName, website: draft.website, logoUrl: draft.logoUrl },
        contact: { name: draft.contactName, workEmail: draft.workEmail, phone: draft.phone },
        opportunityDraft: {
          title: draft.title, trainingType: draft.trainingType, city: draft.city,
          majors: draft.majors.split(/[,،]/).map((value) => value.trim()).filter(Boolean),
          deadline: draft.deadline, description: draft.description,
          applicationMethod: selected.campaign ? "darbak" : draft.applicationMethod,
          applicationUrl: !selected.campaign && draft.applicationMethod === "website" ? draft.applicationUrl : "",
          applicationEmail: !selected.campaign && draft.applicationMethod === "email" ? draft.applicationEmail : "",
        },
      });
      window.location.assign(data.paymentUrl || "/for-companies/order#" + receiptToken.current);
    } catch (failure) {
      if (failure.response?.data?.code === "ADVERTISING_PRICE_CHANGED") {
        try {
          const { data } = await axios.get(advertisingEndpoint + "/packages");
          setCatalog(data);
          setSelected(data.packages.find((plan) => plan.id === selected.id) || null);
          receiptToken.current = null;
        } catch {
          // Keep the order reference and allow the next attempt to refresh the price.
        }
      }
      if (failure.response?.status === 400) {
        receiptToken.current = null;
        setStep("details");
      }
      setError(failure.response?.data?.error || "تعذّر فتح الدفع. أعيدوا المحاولة للتحقق من الطلب نفسه.");
    } finally { setBusy(false); }
  }

  const field = (label, name, { required = false, type = "text", maxLength, placeholder } = {}) => (
    <label>{label}<input required={required} type={type} maxLength={maxLength} placeholder={placeholder}
      value={draft[name]} onChange={(e) => setDraft({ ...draft, [name]: e.target.value })} /></label>
  );

  if (isReceipt) return <main className="company-advertising" dir="rtl">
    <section className="advertising-receipt">
      {receipt?.paymentStatus === "PAID" && <span className="advertising-icon"><FiCheck /></span>}
      <h1>{receipt?.paymentStatus === "PAID" ? "تم استلام طلب الإعلان بنجاح" : "حالة طلب الإعلان"}</h1>
      {receipt?.orderStatus === "PAID_PENDING_REVIEW" && <p>سيتم مراجعة تفاصيل الفرصة قبل النشر، ويمكن لفريق دربك التواصل معكم عند الحاجة إلى أي معلومات إضافية.</p>}
      {receipt && <InfoRows rows={[
        ["رقم الطلب", <bdi>{receipt.orderNumber}</bdi>], ["الباقة", receipt.package], ["الجهة", receipt.company],
        ["الفرصة", receipt.opportunity], ...priceRows(receipt), ["الدفع", paymentLabels[receipt.paymentStatus]],
        ["المراجعة", advertisingStatus[receipt.orderStatus]],
      ]} />}
      {receipt?.orderStatus === "DRAFT" && <p>إذا تعذّر فتح الدفع، شاركونا رقم الطلب عبر <a href={supportUrl}>الدعم</a>.</p>}
      {!token && <p>افتحوا رابط الطلب الذي ظهر بعد الانتقال للدفع.</p>}
      {error && <p role="alert">{error}</p>}
      {busy && <p role="status">جارٍ التحقق من الطلب…</p>}
      <div className="advertising-actions">
        {receiptPayment && <a className="advertising-button" href={receiptPayment} rel="noreferrer">استكمال الدفع</a>}
        {token && (!receipt || receipt.paymentStatus !== "PAID") && <button type="button" disabled={busy} onClick={() => loadReceipt()}>تحديث الحالة</button>}
        <Link to="/for-companies">العودة إلى إعلانات الجهات</Link>
      </div>
    </section>
  </main>;

  return <main className="company-advertising" dir="rtl">
    <header className="advertising-hero">
      <div><p className="advertising-eyebrow">دربك للجهات</p><h1>وصّل فرصتك للطلاب المناسبين</h1>
        <p>انشر فرص التدريب في دربك، واستهدف الطلاب حسب التخصص والمدينة، أو استقبل طلباتهم مباشرة من خلال دربك.</p>
        <div className="advertising-actions"><a className="advertising-button" href="#advertising-packages">ابدأ الإعلان <FiArrowLeft /></a>
          <a className="advertising-secondary" href={supportUrl}>تواصل معنا</a></div>
      </div>
      <div className="advertising-hero-icon" aria-hidden="true"><FiTarget /></div>
    </header>

    <section id="advertising-packages" aria-labelledby="advertising-packages-title">
      <h2 id="advertising-packages-title">باقات الإعلان</h2>
      {catalog?.launchOfferEnabled && <aside className="advertising-launch-banner">
        <strong>عرض الإطلاق ✨</strong>
        <p>أسعار خاصة لفترة محدودة بمناسبة إطلاق خدمات الجهات في دربك.</p>
      </aside>}
      <div className="advertising-packages">
        {catalog?.packages.map((plan) => <article key={plan.id} className={plan.featured && !plan.campaign ? "advertising-highlight" : ""}>
          <span className="advertising-icon">{plan.campaign ? <FiUsers /> : <FiTarget />}</span>
          <h3>{plan.name}</h3>
          <p className="advertising-price">
            {plan.offerCode === "launch_offer" && <del className="advertising-base-price">{price(plan.baseAmount)}</del>}
            <span>{price(plan.finalAmount ?? plan.amount)}</span>
          </p>
          <p className="advertising-duration">{plan.durationDays} يومًا من التفعيل</p>
          <ul>{plan.includes.map((item) => <li key={item}><FiCheck aria-hidden="true" />{item}</li>)}</ul>
          <button className="advertising-button" disabled={busy || Boolean(receiptToken.current)} onClick={() => choose(plan)}>اختيار {plan.name}</button>
        </article>)}
      </div>
      {!catalog && !error && <p role="status">جارٍ تحميل الباقات…</p>}
    </section>

    {selected && <section ref={form} className="advertising-form-shell">
      <h2>{step === "details" ? "بيانات الإعلان" : "مراجعة الطلب"}</h2>
      {step === "details" && <p>{selected.name} · {price(selected.finalAmount ?? selected.amount)} · {selected.durationDays} يومًا</p>}
      {step === "details" ? <form className="advertising-form" onSubmit={(e) => {
        e.preventDefault(); setError(""); setStep("review");
        window.requestAnimationFrame(() => form.current?.scrollIntoView?.({ behavior: "smooth", block: "start" }));
      }}>
        <fieldset><legend>الجهة والتواصل</legend>
          {field("اسم الجهة", "companyName", { required: true, maxLength: 180 })}
          {field("اسم مسؤول التواصل", "contactName", { required: true, maxLength: 160 })}
          {field("بريد العمل", "workEmail", { required: true, type: "email", maxLength: 160 })}
          {field("الهاتف (اختياري)", "phone", { type: "tel", maxLength: 24 })}
          {field("موقع الجهة (اختياري)", "website", { type: "url", maxLength: 500 })}
          {field("رابط الشعار (اختياري)", "logoUrl", { type: "url", maxLength: 500 })}
        </fieldset>
        <fieldset><legend>الفرصة</legend>
          {field("اسم الفرصة", "title", { required: true, maxLength: 180 })}
          <label>نوع التدريب<select required value={draft.trainingType} onChange={(e) => setDraft({ ...draft, trainingType: e.target.value })}>
            {catalog.trainingTypes.map((type) => <option key={type}>{type}</option>)}
          </select></label>
          {field("مدينة التدريب", "city", { required: true, maxLength: 120 })}
          {field("التخصصات", "majors", { required: true, maxLength: 500, placeholder: "نظم المعلومات، علوم الحاسب" })}
          {field("آخر موعد للتقديم", "deadline", { required: true, type: "date" })}
          <label>وصف الفرصة<textarea required rows={4} maxLength={1600} value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} /></label>
          {selected.campaign ? <p>طريقة التقديم · استقبال الطلبات عبر دربك</p> : <>
            <label>طريقة التقديم<select value={draft.applicationMethod} onChange={(e) => setDraft({ ...draft, applicationMethod: e.target.value })}>
              <option value="website">رابط تقديم خارجي</option><option value="email">بريد التقديم</option>
            </select></label>
            {draft.applicationMethod === "email"
              ? field("بريد التقديم", "applicationEmail", { required: true, type: "email", maxLength: 160 })
              : field("رابط التقديم الخارجي", "applicationUrl", { required: true, type: "url", maxLength: 500 })}
          </>}
        </fieldset>
        <button className="advertising-button" type="submit">مراجعة الطلب</button>
      </form> : <>
        <InfoRows rows={[
          ["الجهة", draft.companyName], ["الفرصة", draft.title], ["الباقة", selected.name],
          ["مدة الإعلان", selected.durationDays + " يومًا من التفعيل"], ...priceRows(selected),
          ["بريد العمل", <bdi>{draft.workEmail}</bdi>],
          ["نوع التدريب", draft.trainingType], ["المدينة", draft.city], ["التخصصات", draft.majors], ["آخر موعد للتقديم", draft.deadline],
          ["الوصف", draft.description], ["طريقة التقديم", selected.campaign ? "داخل دربك" : <bdi>{draft.applicationMethod === "email" ? draft.applicationEmail : draft.applicationUrl}</bdi>],
        ]} />
        <p>يبدأ الإعلان بعد مراجعة فريق دربك وتفعيله.</p>
        <div className="advertising-actions">
          <button className="advertising-button" type="button" onClick={pay} disabled={busy}>{busy ? "جارٍ تجهيز الدفع…" : "المتابعة للدفع عبر ميسر"}</button>
          <button className="advertising-secondary" type="button" onClick={() => setStep("details")} disabled={busy || Boolean(receiptToken.current)}>تعديل البيانات</button>
          {error && receiptToken.current && <Link to={"/for-companies/order#" + receiptToken.current}>عرض حالة الطلب</Link>}
        </div>
      </>}
    </section>}
    {error && <p role="alert" className="advertising-error">{error}</p>}
    <section className="advertising-contact"><h2>تحتاجون حملة مخصصة؟</h2>
      <a className="advertising-secondary" href={supportUrl}>تواصلوا معنا</a></section>
  </main>;
}
