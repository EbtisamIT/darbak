import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { FiArrowLeft, FiX } from "react-icons/fi";
import {
  dismissPromo, isPromoDismissed, landingPathFor, trackPromoClick, trackPromoImpression,
} from "./autoApplyMarketing";
import "./AutoApplyMarketing.css";

// Copy per placement. The opportunity copy stays general on purpose: it never
// claims that this specific opportunity can be sent automatically.
const COPY = {
  homepage: {
    kicker: "✦ جديد في دربك",
    title: "تعبت من التقديم على كل فرصة؟",
    body: "سلّمها لدربك، وركّز على دراستك. أول 3 تقديمات مجانية.",
    action: "اكتشف الميزة",
  },
  where_to_train: {
    title: "لقيت فرص مناسبة؟",
    body: "سلّمها لدربك: يجهّز طلبك ويقدّم عنك.",
    action: "اكتشف الميزة",
  },
  opportunity: {
    title: "تبغى دربك يقدّم عنك على الفرص المناسبة؟",
    body: "سلّمها لدربك: يجهّز طلبك ويرسله من بريدك بعد موافقتك.",
    action: "اعرف أكثر",
  },
  my_applications: {
    title: "خلّ تقديماتك الجاية أسهل",
    body: "سلّمها لدربك: يبحث لك عن الفرص ويقدّم عنك، وكل طلب يظهر هنا.",
    action: "جرّب الميزة",
  },
};

export default function AutoApplyPromo({ placement, variant = "banner" }) {
  const copy = COPY[placement];
  const [hidden, setHidden] = useState(() => isPromoDismissed(placement));

  useEffect(() => {
    if (!hidden && copy) trackPromoImpression(placement);
  }, [hidden, copy, placement]);

  if (!copy || hidden) return null;

  const onDismiss = () => {
    dismissPromo(placement);
    setHidden(true);
  };

  if (variant === "feature") {
    return <section className="aa-promo aa-promo-feature" aria-label="سلّمها لدربك">
      <div className="aa-promo-copy">
        {copy.kicker && <span className="aa-kicker">{copy.kicker}</span>}
        <h2>{copy.title}</h2>
        <p>{copy.body}</p>
      </div>
      <div className="aa-promo-actions">
        <Link className="aa-btn aa-btn-primary" to={landingPathFor(placement)} onClick={() => trackPromoClick(placement)}>
          {copy.action} <FiArrowLeft aria-hidden="true" />
        </Link>
        <button type="button" className="aa-btn aa-btn-quiet" onClick={onDismiss}>لاحقًا</button>
      </div>
    </section>;
  }

  return <aside className={`aa-promo aa-promo-banner${variant === "inline" ? " aa-promo-inline" : ""}`} aria-label="سلّمها لدربك">
    <span className="aa-promo-mark" aria-hidden="true">✦</span>
    <div className="aa-promo-copy">
      <strong>{copy.title}</strong>
      <p>{copy.body}</p>
    </div>
    <Link className="aa-btn aa-btn-secondary" to={landingPathFor(placement)} onClick={() => trackPromoClick(placement)}>
      {copy.action}
    </Link>
    <button type="button" className="aa-promo-close" aria-label="إخفاء" onClick={onDismiss}><FiX aria-hidden="true" /></button>
  </aside>;
}
