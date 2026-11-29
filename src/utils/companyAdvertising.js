export const advertisingStatus = {
  DRAFT: "بانتظار إنشاء رابط الدفع",
  PAYMENT_PENDING: "بانتظار الدفع",
  PAID_PENDING_REVIEW: "مدفوع — يحتاج مراجعة",
  ACTIVE: "نشط",
  REJECTED: "مرفوض",
  EXPIRED: "منتهي",
  CANCELLED: "ملغي",
};

export const isCurrentAdvertisement = (opportunity, now = Date.now()) =>
  opportunity?.isSponsored === true && Number.isFinite(Date.parse(opportunity.sponsoredFrom)) &&
  Number.isFinite(Date.parse(opportunity.sponsoredUntil)) &&
  Date.parse(opportunity.sponsoredFrom) <= now && Date.parse(opportunity.sponsoredUntil) > now;

export const isFeaturedAdvertisement = (opportunity, now) =>
  isCurrentAdvertisement(opportunity, now) &&
  ["featured_opportunity", "application_campaign"].includes(opportunity.sponsorshipPackage);

export const advertisementLabel = (opportunity) =>
  !isCurrentAdvertisement(opportunity) ? "" : isFeaturedAdvertisement(opportunity) ? "إعلان مميز" : "إعلان";
