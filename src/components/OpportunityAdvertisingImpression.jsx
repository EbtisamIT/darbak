import React, { useEffect, useRef } from "react";
import { trackEventOncePerSession } from "../utils/analytics";
import { isCurrentAdvertisement } from "../utils/companyAdvertising";

export default function OpportunityAdvertisingImpression({ opportunity }) {
  const marker = useRef(null);
  const opportunityId = opportunity._id || opportunity.id;
  const active = isCurrentAdvertisement(opportunity);
  const sponsoredUntil = opportunity.sponsoredUntil;
  useEffect(() => {
    const card = marker.current?.closest("article");
    if (!active || !opportunityId || !card || typeof IntersectionObserver !== "function") return;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting || entry.intersectionRatio < 0.5 || document.visibilityState === "hidden") return;
      observer.disconnect();
      if (Date.parse(sponsoredUntil) <= Date.now()) return;
      trackEventOncePerSession("advertising_impression", { metadata: { opportunityId } }, opportunityId + ":" + sponsoredUntil);
    }, { threshold: 0.5 });
    observer.observe(card);
    return () => observer.disconnect();
  }, [active, opportunityId, sponsoredUntil]);
  return <span hidden ref={marker} />;
}
