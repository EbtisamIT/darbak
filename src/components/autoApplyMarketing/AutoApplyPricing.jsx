import React, { useEffect, useState } from "react";
import axios from "axios";
import API_BASE_URL from "../../config/api";
import "./AutoApplyMarketing.css";

// Same numbers as the server defaults; the server's /plans answer wins when it loads.
export const FALLBACK_BILLING = {
  paymentsEnabled: false,
  trial: { sends: 3 },
  plans: [
    { id: "founders", label: "سعر المؤسسين", priceSar: 19, sends: 30, durationDays: 30, badge: "" },
    { id: "monthly", label: "شهري", priceSar: 29, sends: 30, durationDays: 30, badge: "" },
    { id: "season", label: "الموسم", priceSar: 69, sends: 90, durationDays: 90, badge: "الأوفر" },
  ],
};

const perSend = (plan) => (plan.priceSar / plan.sends).toFixed(2).replace(/\.00$/, "");
const periodLabel = (days) => (days === 90 ? "لـ 3 أشهر" : "شهريًا");

export default function AutoApplyPricing({ billing: provided, onChoose, busyPlanId = "", earlyAccessHref = "#aa-early-access" }) {
  const [billing, setBilling] = useState(provided || FALLBACK_BILLING);

  useEffect(() => {
    if (provided) { setBilling(provided); return undefined; }
    let active = true;
    axios.get(`${API_BASE_URL}/api/billing/auto-apply/plans`)
      .then(({ data }) => { if (active && Array.isArray(data?.plans)) setBilling(data); })
      .catch(() => {});
    return () => { active = false; };
  }, [provided]);

  const open = billing.paymentsEnabled && typeof onChoose === "function";

  return <section className="aa-pricing" aria-labelledby="aa-pricing-title">
    <div className="aa-section-heading"><span>الأسعار</span><h2 id="aa-pricing-title">ادفع على التقديمات اللي تنرسل فعلًا</h2></div>
    <p className="aa-pricing-note">أول {billing.trial?.sends || 3} تقديمات مجانية. بعدها اختر الباقة اللي تناسب موسمك، وما ينحسب إلا الطلب اللي وصل للجهة من بريدك.</p>
    <div className="aa-plans">
      {billing.plans.map((plan) => <article key={plan.id} className={`aa-plan${plan.badge ? " is-featured" : ""}`}>
        <div className="aa-plan-head"><h3>{plan.label}</h3>{plan.badge && <em>{plan.badge}</em>}</div>
        <p className="aa-plan-price"><strong>{plan.priceSar}</strong> ريال <span>{periodLabel(plan.durationDays)}</span></p>
        <ul>
          <li>{plan.sends} تقديم يُرسل من بريدك</li>
          <li>حوالي {perSend(plan)} ريال للتقديم</li>
          <li>جدولة في أفضل وقت للإرسال</li>
        </ul>
        {plan.id === "founders" && plan.seatsLeft !== undefined && <small>باقي {plan.seatsLeft} مقعد بهذا السعر</small>}
        {plan.id === "founders" && plan.seatsLeft === undefined && <small>لأول 100 طالب فقط</small>}
        {open
          ? <button type="button" className={`aa-btn ${plan.badge ? "aa-btn-primary" : "aa-btn-secondary"}`}
            disabled={Boolean(busyPlanId)} onClick={() => onChoose(plan.id)}>{busyPlanId === plan.id ? "جارٍ فتح الدفع…" : "اشترك"}</button>
          : <a className="aa-btn aa-btn-secondary" href={earlyAccessHref}>احجز مكانك</a>}
      </article>)}
    </div>
    {!billing.paymentsEnabled && <p className="aa-pricing-soon">الاشتراك يفتح مع إطلاق الإرسال. سجّل في الوصول المبكر ونبلغك أول ما يتاح.</p>}
  </section>;
}
