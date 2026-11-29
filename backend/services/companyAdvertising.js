const { z } = require("zod");

const standard = [
  "نشر فرصة واحدة في دربك وربطها بصفحة الجهة",
  "ظهور حسب التخصص والمدينة عند انطباق المعايير",
  "إحصاءات المشاهدة والنقر على التقديم",
];
const featured = [...standard, "شارة إعلان مميز", "أولوية داخل النتائج المطابقة للتخصص والمدينة"];
const packages = [
  { id: "opportunity_ad", name: "إعلان فرصة", baseAmount: 19900, launchAmount: 14900, durationDays: 14, featured: false, campaign: false, includes: standard },
  { id: "featured_opportunity", name: "إعلان مميز", baseAmount: 39900, launchAmount: 29900, durationDays: 30, featured: true, campaign: false, includes: featured },
  { id: "application_campaign", name: "حملة استقبال طلبات", baseAmount: 79900, launchAmount: 59900, durationDays: 30, featured: true, campaign: true,
    includes: [...featured, "صفحة تقديم داخل دربك وبوابة الجهة", "ملخص الطلبات وتحديث الحالات وتصدير CSV"] },
];
const trainingTypes = ["تدريب تعاوني", "تدريب صيفي", "تدريب عملي", "برنامج تدريب"];
const tokenPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const providerIdPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

class AdvertisingError extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function advertisingCatalog(env = process.env) {
  const launchOfferEnabled = (env.COMPANY_AD_LAUNCH_OFFER_ENABLED ?? "true") === "true";
  return {
    launchOfferEnabled,
    trainingTypes,
    packages: packages.map(({ baseAmount, launchAmount, ...plan }) => {
      const finalAmount = launchOfferEnabled ? launchAmount : baseAmount;
      return { ...plan, amount: finalAmount, baseAmount, finalAmount, discountAmount: baseAmount - finalAmount,
        offerCode: launchOfferEnabled ? "launch_offer" : null };
    }),
  };
}

function orderPricing(order) {
  const finalAmount = order.finalAmount ?? order.amount;
  return { baseAmount: order.baseAmount ?? finalAmount, finalAmount, discountAmount: order.discountAmount ?? 0,
    offerCode: order.offerCode ?? null };
}

const requiredText = (max) => z.string().trim().min(1).max(max);
const optionalText = (max) => z.string().trim().max(max).optional().default("");
function isHttpsUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password && !url.port && url.hostname.includes(".");
  } catch {
    return false;
  }
}

const optionalUrl = optionalText(500).refine((value) => !value || isHttpsUrl(value));
const orderInput = z.object({
  receiptToken: z.string().regex(tokenPattern).transform((token) => token.toLowerCase()),
  packageId: z.string(),
  expectedFinalAmount: z.number().int().positive().optional(),
  company: z.object({ name: requiredText(180), website: optionalUrl, logoUrl: optionalUrl }),
  contact: z.object({
    name: requiredText(160), workEmail: z.string().trim().max(160).email().transform((value) => value.toLowerCase()),
    phone: optionalText(24).refine((value) => !value || /^\+?[\d ()-]{7,24}$/.test(value)),
  }),
  opportunityDraft: z.object({
    title: requiredText(180), trainingType: z.enum(trainingTypes), city: requiredText(120),
    majors: z.array(requiredText(120)).min(1).max(20).transform((value) => [...new Set(value)]),
    deadline: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    description: requiredText(1600),
    applicationMethod: z.enum(["website", "email", "darbak"]),
    applicationUrl: optionalUrl,
    applicationEmail: optionalText(160).refine((value) => !value || z.string().email().safeParse(value).success),
  }),
});

function buildOrder(input, now = new Date(), env = process.env) {
  const parsed = orderInput.safeParse(input);
  if (!parsed.success) throw new AdvertisingError(400, "تحققوا من الحقول المطلوبة والروابط والبريد الإلكتروني.");
  const { packageId, opportunityDraft, company, contact, receiptToken } = parsed.data;
  const plan = advertisingCatalog(env).packages.find((item) => item.id === packageId);
  if (!plan) throw new AdvertisingError(400, "اختاروا باقة إعلانية متاحة.");
  const { applicationMethod, applicationUrl, applicationEmail } = opportunityDraft;
  if ((applicationMethod === "darbak") !== plan.campaign ||
    (applicationMethod === "website" && !applicationUrl) || (applicationMethod === "email" && !applicationEmail)) {
    throw new AdvertisingError(400, "أضيفوا رابط التقديم أو بريده، أو اختاروا استقبال الطلبات عبر دربك لباقة الحملة.");
  }
  const day = new Date(opportunityDraft.deadline + "T00:00:00Z");
  const deadline = new Date(opportunityDraft.deadline + "T23:59:59.999+03:00");
  if (!Number.isFinite(+day) || day.toISOString().slice(0, 10) !== opportunityDraft.deadline || deadline <= now) {
    throw new AdvertisingError(400, "اختاروا موعدًا نهائيًا صالحًا في المستقبل.");
  }
  const { name, amount, durationDays, featured: isFeatured, campaign } = plan;
  return { company, contact, receiptToken, packageId, ...orderPricing(plan),
    packageSnapshot: { name, amount, durationDays, featured: isFeatured, campaign },
    amount, currency: "SAR", opportunityDraft: { ...opportunityDraft, deadline,
      applicationUrl: applicationMethod === "website" ? applicationUrl : "",
      applicationEmail: applicationMethod === "email" ? applicationEmail.toLowerCase() : "" } };
}

function invoiceMatches(order, invoice) {
  return Boolean(providerIdPattern.test(invoice?.id || "") && (!order.paymentId || order.paymentId === invoice.id) &&
    invoice.amount === orderPricing(order).finalAmount && invoice.currency === order.currency &&
    invoice.metadata?.darbak_advertising_order_id === String(order._id) &&
    invoice.metadata?.source === "company_advertising");
}

function paidInvoice(order, invoice) {
  return order.paymentId && invoiceMatches(order, invoice) && invoice.status === "paid";
}

async function confirmPayment(Order, order, invoice, now = new Date()) {
  if (!paidInvoice(order, invoice)) return order;
  if (order.orderStatus !== "PAYMENT_PENDING") return order;
  return (await Order.findOneAndUpdate({
    _id: order._id, paymentId: order.paymentId, orderStatus: "PAYMENT_PENDING", paymentStatus: "PENDING",
  }, { $set: { orderStatus: "PAID_PENDING_REVIEW", paymentStatus: "PAID", paidAt: now } }, { new: true }).lean()) ||
    await Order.findById(order._id).lean();
}

function activationWindow(order, now = new Date()) {
  if (order.orderStatus !== "PAID_PENDING_REVIEW" || order.paymentStatus !== "PAID") {
    throw new AdvertisingError(409, "يمكن تفعيل الطلب المدفوع بانتظار المراجعة فقط.");
  }
  const deadline = new Date(order.opportunityDraft.deadline);
  if (!(deadline > now)) throw new AdvertisingError(409, "انتهى الموعد النهائي للتقديم. تواصلوا مع الجهة قبل التفعيل.");
  const expiresAt = new Date(+now + order.packageSnapshot.durationDays * 86400000);
  return { activatedAt: now, expiresAt, applicationDeadline: new Date(Math.min(+deadline, +expiresAt)) };
}

function publicReceipt(order) {
  return {
    orderNumber: String(order._id).toUpperCase(),
    package: order.packageSnapshot.name,
    ...orderPricing(order),
    amount: orderPricing(order).finalAmount,
    company: order.company.name,
    opportunity: order.opportunityDraft.title,
    paymentStatus: order.paymentStatus,
    orderStatus: order.orderStatus === "ACTIVE" && +new Date(order.expiresAt) <= Date.now() ? "EXPIRED" : order.orderStatus,
  };
}

function checkoutUrl(value) {
  try {
    const url = new URL(value);
    if (!["http:", "https:"].includes(url.protocol) || url.hostname !== "checkout.moyasar.com" ||
      url.username || url.password || url.port) return "";
    // Moyasar may issue a legacy HTTP invoice URL. The customer always uses TLS.
    url.protocol = "https:";
    return url.href;
  } catch {
    return "";
  }
}

module.exports = { AdvertisingError, advertisingCatalog, orderPricing, tokenPattern, buildOrder, invoiceMatches, paidInvoice,
  confirmPayment, activationWindow, publicReceipt, checkoutUrl };
