import { trackEvent } from "../../utils/analytics";

export const FEATURE_NAME = "سلّمها لدربك";
export const FEATURE_PATH = "/auto-apply";
export const FEATURE_TAGLINE = "سلّمها لدربك… وركّز على دراستك";

const DISMISS_KEY = "darbak:auto-apply-promo-dismissed:v1";

export const getDismissedPromos = () => {
  if (typeof window === "undefined") return [];
  try {
    const value = JSON.parse(window.localStorage.getItem(DISMISS_KEY) || "[]");
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
};

export const isPromoDismissed = (placement) => getDismissedPromos().includes(placement);

export const dismissPromo = (placement) => {
  if (typeof window === "undefined") return;
  try {
    const next = [...new Set([...getDismissedPromos(), placement])];
    window.localStorage.setItem(DISMISS_KEY, JSON.stringify(next));
  } catch {
    // Storage blocked: the promo simply hides for this render.
  }
};

// Sends an event once per browser session for this key, whatever the rerenders.
export const trackOncePerSession = (eventName, payload, key) => {
  if (typeof window === "undefined") return;
  const storageKey = `darbak:auto-apply-once:${eventName}:${key}`;
  try {
    if (window.sessionStorage.getItem(storageKey)) return;
    window.sessionStorage.setItem(storageKey, "1");
  } catch {
    // Storage blocked: send anyway.
  }
  trackEvent(eventName, payload);
};

export const trackPromoImpression = (placement) =>
  trackOncePerSession("auto_apply_promo_impression", { metadata: { placement } }, placement);

export const trackPromoClick = (placement) =>
  trackEvent("auto_apply_promo_click", { metadata: { placement } });

export const landingPathFor = (placement) => `${FEATURE_PATH}?from=${encodeURIComponent(placement)}`;
