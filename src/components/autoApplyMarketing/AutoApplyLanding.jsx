import React, { useEffect, useRef, useState } from "react";
import axios from "axios";
import { useLocation } from "react-router-dom";
import { FiCheck, FiClock, FiLock, FiMail, FiEyeOff } from "react-icons/fi";
import API_BASE_URL from "../../config/api";
import { cityOptions, specializationOptions } from "../../data/trainingOptions";
import { getStoredAccessIdentity } from "../../utils/premiumAccess";
import { getStoredJourneyPreferences } from "../../utils/studentJourneyPreferences";
import { trackEvent } from "../../utils/analytics";
import { trackOncePerSession } from "./autoApplyMarketing";
import AutoApplyPricing from "./AutoApplyPricing";
import "./AutoApplyMarketing.css";

const PLACEMENTS = ["navbar", "homepage", "where_to_train", "opportunity", "my_applications"];
const DEMO_STEPS = ["تم تجهيز السيرة", "تم تجهيز الرسالة", "الطلب جاهز"];
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const MODES = [
  { id: "AUTO", title: "قدّم عني تلقائيًا", badge: "الأريح", event: "auto_apply_mode_interest_auto",
    body: "إذا كانت الفرصة مطابقة لاختياراتك وجاهزة للتقديم، يرسل دربك طلبك عنك تلقائيًا." },
  { id: "REVIEW_FIRST", title: "خلّني أراجع أول", event: "auto_apply_mode_interest_review",
    body: "دربك يجهّز الطلب، وأنت تراجعه وتوافق قبل الإرسال." },
];

const prefersReducedMotion = () =>
  typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

export function ProductDemo() {
  const [step, setStep] = useState(() => (prefersReducedMotion() ? DEMO_STEPS.length + 1 : 0));
  useEffect(() => {
    if (prefersReducedMotion()) return undefined;
    const timer = window.setInterval(() => setStep((value) => (value + 1) % (DEMO_STEPS.length + 3)), 1300);
    return () => window.clearInterval(timer);
  }, []);
  const sent = step > DEMO_STEPS.length;

  return <div className="aa-demo" aria-label="مثال توضيحي لطريقة عمل الميزة">
    <div className="aa-demo-head"><strong>طلباتك هذا الأسبوع</strong><span>مثال توضيحي</span></div>
    <article className={`aa-demo-card${sent ? " is-sent" : ""}`}>
      <div className="aa-demo-title">
        <div><strong>فرصة تدريب — تحليل أعمال</strong><small>الرياض · مطابقة لاختياراتك</small></div>
        <span className="aa-demo-status" aria-live="polite">{sent ? "تم التقديم ✓" : "قيد التجهيز"}</span>
      </div>
      <ul>
        {DEMO_STEPS.map((label, index) => <li key={label} className={index < step ? "is-done" : ""}>
          <i aria-hidden="true">{index < step ? <FiCheck /> : null}</i>{label}
        </li>)}
      </ul>
    </article>
    <article className="aa-demo-card is-muted">
      <div className="aa-demo-title"><div><strong>فرصة تدريب — تحليل بيانات</strong><small>جاري تجهيز الطلب…</small></div></div>
      <div className="aa-demo-progress"><span style={{ width: `${20 + ((step * 13) % 70)}%` }} /></div>
    </article>
  </div>;
}

export default function AutoApplyLanding() {
  const location = useLocation();
  const from = new URLSearchParams(location.search).get("from");
  const placement = PLACEMENTS.includes(from) ? from : "direct";
  const identity = getStoredAccessIdentity();
  const journey = getStoredJourneyPreferences();
  const signedIn = Boolean(identity.contact && identity.accessCode);
  const knownEmail = EMAIL_PATTERN.test(identity.contact || "") ? identity.contact : (identity.email || "");

  const [form, setForm] = useState({ name: identity.name || "", email: knownEmail, major: journey.preferredMajor || "",
    city: journey.preferredCity || "", preferredMode: "UNDECIDED" });
  const [state, setState] = useState({ busy: false, error: "", done: false, duplicate: false });
  const started = useRef(false);
  const formRef = useRef(null);

  useEffect(() => {
    trackOncePerSession("auto_apply_landing_view", { metadata: { placement } }, placement);
  }, [placement]);

  const markStarted = () => {
    if (started.current) return;
    started.current = true;
    trackEvent("auto_apply_early_access_start", { metadata: { placement } });
  };
  const update = (fields) => { markStarted(); setForm((current) => ({ ...current, ...fields })); };
  const chooseMode = (mode) => {
    trackEvent(mode.event, { metadata: { placement } });
    update({ preferredMode: mode.id });
    formRef.current?.scrollIntoView?.({ behavior: "smooth", block: "start" });
  };

  const submit = async (event) => {
    event.preventDefault();
    if (!EMAIL_PATTERN.test(form.email.trim())) {
      setState((current) => ({ ...current, error: "اكتب بريدًا إلكترونيًا صحيحًا." }));
      return;
    }
    setState({ busy: true, error: "", done: false, duplicate: false });
    try {
      const headers = signedIn ? { "x-darbak-contact": identity.contact, "x-darbak-access-code": identity.accessCode } : {};
      const { data } = await axios.post(`${API_BASE_URL}/api/early-access/auto-apply`,
        { ...form, email: form.email.trim(), sourcePlacement: placement }, { headers });
      trackEvent("auto_apply_early_access_submit", { major: form.major, city: form.city,
        metadata: { placement, preferredMode: form.preferredMode, duplicate: Boolean(data?.duplicate) } });
      setState({ busy: false, error: "", done: true, duplicate: Boolean(data?.duplicate) });
    } catch (error) {
      setState({ busy: false, error: error.response?.data?.error || "تعذر تسجيل اهتمامك حاليًا. حاول مرة ثانية.", done: false, duplicate: false });
    }
  };

  return <main className="aa-landing" dir="rtl">
    <section className="aa-hero">
      <div className="aa-hero-copy">
        <span className="aa-eyebrow">جديد في دربك · وصول مبكر</span>
        <h1><span className="aa-brand">سلّمها لدربك</span>… وركّز على دراستك</h1>
        <p>حدّد تخصصك، المجالات والمدن اللي تناسبك، ودربك يبحث عن الفرص المناسبة ويجهّز طلباتك — وتقدر تختار إذا تبغى نقدّم عنك تلقائيًا أو تراجع كل طلب قبل الإرسال.</p>
        <div className="aa-hero-actions">
          <a className="aa-btn aa-btn-primary" href="#aa-early-access" onClick={markStarted}>جرّب 3 تقديمات مجانية</a>
          <a className="aa-btn aa-btn-secondary" href="#aa-how">كيف تعمل؟</a>
        </div>
        <p className="aa-hero-note"><FiLock aria-hidden="true" /> أنت تتحكم دائمًا، وتقدر توقف التقديم التلقائي في أي وقت.</p>
      </div>
      <ProductDemo />
    </section>

    <section className="aa-section" id="aa-how" aria-labelledby="aa-how-title">
      <div className="aa-section-heading"><span>كيف تعمل؟</span><h2 id="aa-how-title">ثلاث خطوات، والباقي علينا</h2></div>
      <ol className="aa-steps">
        <li><b>01</b><h3>حدّد اللي يناسبك</h3><p>تخصصك، المجالات، المدن، والعمل عن بعد.</p></li>
        <li><b>02</b><h3>دربك يبحث ويطابق</h3><p>نرتّب لك الفرص الأقرب لاختياراتك ونستبعد غير المناسب.</p></li>
        <li><b>03</b><h3>نقدّم عنك</h3><p>اختر التقديم التلقائي أو راجع الطلب قبل الإرسال.</p></li>
      </ol>
    </section>

    <section className="aa-section" aria-labelledby="aa-modes-title">
      <div className="aa-section-heading"><span>أنت تختار</span><h2 id="aa-modes-title">كيف تبغى نقدّم عنك؟</h2></div>
      <div className="aa-modes">
        {MODES.map((mode) => <button key={mode.id} type="button"
          className={`aa-mode${form.preferredMode === mode.id ? " is-selected" : ""}${mode.badge ? " is-featured" : ""}`}
          aria-pressed={form.preferredMode === mode.id} onClick={() => chooseMode(mode)}>
          <span className="aa-mode-head"><strong>{mode.title}</strong>{mode.badge && <em>{mode.badge}</em>}</span>
          <span>{mode.body}</span>
        </button>)}
      </div>
      <ul className="aa-trust">
        <li><FiMail aria-hidden="true" /><div><strong>من بريدك أنت</strong><span>الطلب يطلع باسمك ومن بريدك، والرد يوصلك مباشرة.</span></div></li>
        <li><FiEyeOff aria-hidden="true" /><div><strong>ما نقرأ بريدك</strong><span>صلاحية الإرسال فقط، وتقدر تفصل الربط بأي وقت.</span></div></li>
        <li><FiCheck aria-hidden="true" /><div><strong>جهات موثّقة فقط</strong><span>نرسل لقنوات تدريب تحققنا منها، ولا نكرر التقديم لنفس الجهة.</span></div></li>
        <li><FiClock aria-hidden="true" /><div><strong>في الوقت الأنسب</strong><span>نرسل صباح أيام الدوام ونوزّع طلباتك على أيام.</span></div></li>
      </ul>
    </section>

    <AutoApplyPricing />

    <section className="aa-offer" id="aa-early-access" ref={formRef} aria-labelledby="aa-offer-title">
      <div className="aa-offer-copy">
        <span className="aa-kicker">التجربة المجانية</span>
        <h2 id="aa-offer-title">3 تقديمات مجانية</h2>
        <p>جرّب سلّمها لدربك بدون اشتراك. أول 3 طلبات تنرسل فعلًا عليك مجانًا خلال الفترة التجريبية.</p>
        <small>ما ينحسب: مشاهدة فرصة، تجهيز طلب، أو إرسال ما نجح.</small>
      </div>
      {state.done ? <div className="aa-success" role="status">
        <strong>تم تسجيل اهتمامك ✨</strong>
        <p>{state.duplicate ? "طلبك مسجّل من قبل، وحدّثنا اختياراتك." : "بنفتح التجربة على دفعات، وبنبلغك عند إتاحة الوصول لحسابك."}</p>
      </div> : <form className="aa-form" onSubmit={submit} noValidate>
        <h3>اطلب الوصول المبكر</h3>
        {signedIn && <p className="aa-form-hint">عبّينا اللي نعرفه من حسابك، عدّل إذا تبغى.</p>}
        <label><span>الاسم <small>(اختياري)</small></span>
          <input type="text" value={form.name} maxLength={80} autoComplete="given-name" onChange={(event) => update({ name: event.target.value })} />
        </label>
        <label>البريد الإلكتروني
          <input type="email" dir="ltr" value={form.email} required autoComplete="email" placeholder="name@example.com"
            onChange={(event) => update({ email: event.target.value })} />
        </label>
        <div className="aa-form-row">
          <label>التخصص
            <select value={form.major} onChange={(event) => update({ major: event.target.value })}>
              <option value="">اختر تخصصك</option>
              {specializationOptions.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
            </select>
          </label>
          <label>المدينة
            <select value={form.city} onChange={(event) => update({ city: event.target.value })}>
              <option value="">اختر مدينتك</option>
              {cityOptions.map((city) => <option key={city} value={city}>{city}</option>)}
            </select>
          </label>
        </div>
        <fieldset className="aa-form-modes"><legend>طريقة التقديم المفضلة</legend>
          {[["AUTO", "تلقائيًا"], ["REVIEW_FIRST", "أراجع أول"], ["UNDECIDED", "ما قررت"]].map(([value, label]) =>
            <label key={value} className={form.preferredMode === value ? "is-selected" : ""}>
              <input type="radio" name="preferredMode" value={value} checked={form.preferredMode === value}
                onChange={() => update({ preferredMode: value })} />{label}
            </label>)}
        </fieldset>
        {state.error && <p className="aa-form-error" role="alert">{state.error}</p>}
        <button type="submit" className="aa-btn aa-btn-primary" disabled={state.busy}>
          {state.busy ? "جارٍ التسجيل…" : "اطلب الوصول المبكر"}
        </button>
      </form>}
    </section>

    <section className="aa-section aa-faq" aria-labelledby="aa-faq-title">
      <div className="aa-section-heading"><span>أسئلة سريعة</span><h2 id="aa-faq-title">قبل ما تسلّمها لدربك</h2></div>
      <details><summary>هل دربك يقدر يقرأ إيميلاتي؟</summary><p>لا. نطلب صلاحية الإرسال فقط، وما نقدر نقرأ صندوقك ولا نعدّل رسائلك.</p></details>
      <details><summary>والفرص اللي تقديمها عبر بوابة الجهة؟</summary><p>نجهّز لك الرسالة والسيرة ونحطها في «جاهزة للتقديم» مع رابط البوابة، وتقدّم أنت بضغطة.</p></details>
      <details><summary>متى يفتح لي الوصول؟</summary><p>نفتح التجربة على دفعات، ونبلغك على بريدك أول ما يتاح حسابك.</p></details>
    </section>
  </main>;
}
