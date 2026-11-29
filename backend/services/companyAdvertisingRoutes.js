const mongoose = require("mongoose");
const Order = require("../models/CompanyAdvertisingOrder");
const {
  AdvertisingError, advertisingCatalog, orderPricing, tokenPattern, buildOrder, invoiceMatches,
  paidInvoice, confirmPayment, activationWindow, publicReceipt, checkoutUrl,
} = require("./companyAdvertising");

const objectId = (value) => typeof value === "string" && /^[a-f0-9]{24}$/i.test(value);
const invoiceId = (value) => typeof value === "string" && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);
const missing = () => new AdvertisingError(404, "لم نجد طلب الإعلان.");
const noStore = (_req, res, next) => { res.set("Cache-Control", "no-store"); next(); };

function limiter(limit) {
  const buckets = new Map();
  let nextSweep = 0;
  return (req, res, next) => {
    const now = Date.now();
    if (now >= nextSweep) {
      for (const [key, bucket] of buckets) if (bucket.until <= now) buckets.delete(key);
      nextSweep = now + 60000;
    }
    const key = req.ip;
    const current = buckets.get(key);
    const bucket = current?.until > now ? current : { until: now + 600000, count: 0 };
    if (++bucket.count > limit || (!current && buckets.size >= 10000)) {
      return res.status(429).json({ error: "محاولات كثيرة. حاولوا مرة أخرى بعد قليل." });
    }
    buckets.set(key, bucket);
    next();
  };
}

function mountCompanyAdvertisingRoutes(app, {
  requireAdmin, createInvoice, fetchInvoice, findInvoices, frontUrl, publicApiUrl, paymentConfigured,
  publish, analytics, containsBlockedTerms, invalidateOpportunityReadCache,
  env = process.env, orders = Order, transaction = (work) => mongoose.connection.transaction(work),
}) {
  const wrap = (fn) => async (req, res) => {
    try { await fn(req, res); }
    catch (error) {
      if (!(error instanceof AdvertisingError)) console.error("company_advertising_error", error.name, error.code || "");
      res.status(error instanceof AdvertisingError ? error.status : 503)
        .json({ error: error instanceof AdvertisingError ? error.message : "تعذّر إكمال طلب الإعلان حاليًا. حاولوا لاحقًا.",
          ...(error instanceof AdvertisingError && error.code ? { code: error.code } : {}) });
    }
  };

  const readReceipt = async (value) => {
    if (!tokenPattern.test(value || "")) throw missing();
    const order = await orders.findOne({ receiptToken: value.toLowerCase() }).select("+paymentUrl").lean();
    if (!order) throw missing();
    return order;
  };

  async function refreshPayment(order, notifiedId) {
    if (!order.paymentId && !notifiedId && findInvoices && order.orderStatus === "DRAFT" &&
      Date.now() - +new Date(order.createdAt) >= 15000) {
      const candidates = await findInvoices(String(order._id));
      const matches = (Array.isArray(candidates) ? candidates : []).filter((invoice) => invoiceMatches(order, invoice));
      if (matches.length > 1) throw new AdvertisingError(409, "يلزم مراجعة مرجع الدفع مع دربك.");
      notifiedId = matches[0]?.id;
    }
    if (order.paymentId && notifiedId && notifiedId !== order.paymentId) throw missing();
    if (order.paymentStatus === "PAID" || (!order.paymentId && !invoiceId(notifiedId))) return order;
    const invoice = await fetchInvoice(order.paymentId || notifiedId);
    if (notifiedId && invoice.id !== notifiedId) throw missing();
    if (!invoiceMatches(order, invoice)) throw new AdvertisingError(409, "تعذّر مطابقة عملية الدفع مع الطلب.");
    if (!order.paymentId) {
      // Covers a provider callback arriving before the invoice-creation request
      // could store the ID. Provider metadata, amount and currency must match.
      order = (await orders.findOneAndUpdate({ _id: order._id, orderStatus: "DRAFT", paymentId: { $exists: false } },
        { $set: { paymentId: invoice.id, paymentUrl: checkoutUrl(invoice.url), paymentStatus: "PENDING", orderStatus: "PAYMENT_PENDING" } },
        { new: true }).select("+paymentUrl").lean()) || await orders.findById(order._id).select("+paymentUrl").lean();
    }
    if (["expired", "canceled", "voided"].includes(invoice.status)) {
      return (await orders.findOneAndUpdate({ _id: order._id, paymentId: invoice.id, orderStatus: "PAYMENT_PENDING" },
        { $set: { paymentStatus: "UNPAID", orderStatus: "CANCELLED" } }, { new: true }).lean()) ||
        await orders.findById(order._id).lean();
    }
    return confirmPayment(orders, order, invoice);
  }

  app.get("/api/company-advertising/packages", noStore, (_req, res) => res.json(advertisingCatalog(env)));
  app.post("/api/company-advertising/orders", noStore, limiter(12), wrap(async (req, res) => {
    if (!paymentConfigured()) throw new AdvertisingError(503, "الدفع غير متاح حاليًا. تواصلوا مع دربك.");
    const draft = buildOrder(req.body, new Date(), env);
    if ([draft.company.name, draft.opportunityDraft.title, draft.opportunityDraft.description,
      draft.opportunityDraft.city, ...draft.opportunityDraft.majors].some(containsBlockedTerms)) {
      throw new AdvertisingError(400, "تحققوا من صياغة بيانات الإعلان.");
    }
    const expected = req.body.expectedFinalAmount;
    if (expected !== undefined && expected !== draft.finalAmount) {
      const existing = await orders.findOne({ receiptToken: draft.receiptToken }).select("+paymentUrl").lean();
      if (existing?.packageId === draft.packageId && orderPricing(existing).finalAmount === expected) {
        const current = await refreshPayment(existing);
        return res.json({ order: publicReceipt(current),
          paymentUrl: current.orderStatus === "PAYMENT_PENDING" ? checkoutUrl(current.paymentUrl) : "" });
      }
      throw new AdvertisingError(409, "تغيّر السعر. راجعوا الإجمالي المحدّث قبل الدفع.", "ADVERTISING_PRICE_CHANGED");
    }
    await orders.init();
    let order;
    try {
      // Unique receipt token reserves invoice creation across concurrent submits.
      order = await orders.create(draft);
    } catch (error) {
      if (error.code !== 11000) throw error;
      const current = await refreshPayment(await readReceipt(draft.receiptToken));
      return res.json({ order: publicReceipt(current),
        paymentUrl: current.orderStatus === "PAYMENT_PENDING" ? checkoutUrl(current.paymentUrl) : "" });
    }
    const returnUrl = new URL("/for-companies/order#" + draft.receiptToken, frontUrl()).href;
    const invoice = await createInvoice({
      amountHalalas: orderPricing(order).finalAmount, description: order.packageSnapshot.name + " | دربك",
      callbackUrl: publicApiUrl(req) + "/api/company-advertising/payment/" + order._id,
      successUrl: returnUrl, backUrl: returnUrl,
      expiredAt: new Date(Math.min(+order.opportunityDraft.deadline, Date.now() + 86400000)).toISOString(),
      metadata: { source: "company_advertising", darbak_advertising_order_id: String(order._id) },
    });
    const paymentUrl = checkoutUrl(invoice?.url);
    if (!paymentUrl || !invoiceMatches(order, invoice)) {
      throw new AdvertisingError(503, "تعذّر تأكيد رابط الدفع. تواصلوا مع دربك برقم الطلب.");
    }
    const current = (await orders.findOneAndUpdate({ _id: order._id, orderStatus: "DRAFT" },
      { $set: { paymentId: invoice.id, paymentUrl, paymentStatus: "PENDING", orderStatus: "PAYMENT_PENDING" } },
      { new: true }).lean()) || await orders.findById(order._id).lean();
    res.status(201).json({ order: publicReceipt(current), paymentUrl: current.paymentStatus === "PAID" ? "" : paymentUrl });
  }));

  app.get("/api/company-advertising/orders/:token", noStore, limiter(45), wrap(async (req, res) => {
    const order = await readReceipt(req.params.token);
    const current = await refreshPayment(order);
    res.json({ order: publicReceipt(current),
      paymentUrl: current.orderStatus === "PAYMENT_PENDING" ? checkoutUrl(current.paymentUrl || order.paymentUrl) : "" });
  }));

  app.post("/api/company-advertising/payment/:id", noStore, limiter(180), wrap(async (req, res) => {
    if (!objectId(req.params.id) || !invoiceId(req.body?.id)) throw missing();
    const order = await orders.findById(req.params.id).lean();
    if (!order) throw missing();
    await refreshPayment(order, req.body.id);
    res.sendStatus(204);
  }));

  const adminPath = "/api/admin/company-advertising";
  app.get(adminPath, noStore, requireAdmin, wrap(async (req, res) => {
    const status = String(req.query.status || "PAID_PENDING_REVIEW");
    const now = new Date();
    const filters = {
      PAYMENT_PENDING: { orderStatus: { $in: ["DRAFT", "PAYMENT_PENDING"] } },
      PAID_PENDING_REVIEW: { orderStatus: status },
      ACTIVE: { orderStatus: status, expiresAt: { $gt: now } },
      REJECTED: { orderStatus: status },
      CANCELLED: { orderStatus: status },
      EXPIRED: { $or: [{ orderStatus: status }, { orderStatus: "ACTIVE", expiresAt: { $lte: now } }] },
    };
    if (!Object.hasOwn(filters, status)) throw new AdvertisingError(400, "اختر حالة صحيحة.");
    const page = Math.max(1, Math.min(500, Math.floor(Number(req.query.page)) || 1));
    const rows = await orders.find(filters[status]).sort({ createdAt: -1 }).skip((page - 1) * 30).limit(31)
      .select("-receiptToken -paymentUrl").lean();
    res.json({ data: rows.slice(0, 30).map((row) => ({ ...row, ...orderPricing(row), orderStatus: status === "EXPIRED" ? status : row.orderStatus })),
      hasMore: rows.length > 30 });
  }));

  app.get(adminPath + "/:id/analytics", noStore, requireAdmin, wrap(async (req, res) => {
    if (!objectId(req.params.id)) throw missing();
    const order = await orders.findById(req.params.id).lean();
    if (!order?.opportunityId) throw missing();
    res.json(await analytics(order));
  }));

  app.post(adminPath + "/:id/action", noStore, requireAdmin, wrap(async (req, res) => {
    if (!objectId(req.params.id)) throw missing();
    const { action } = req.body || {};
    const order = await orders.findById(req.params.id).lean();
    if (!order) throw missing();
    if (action === "refresh_payment") return res.json({ order: publicReceipt(await refreshPayment(order)) });
    if (action === "reject") {
      const note = typeof req.body.note === "string" ? req.body.note.trim() : "";
      if (!note || note.length > 800) throw new AdvertisingError(400, "أضيفوا سبب الرفض.");
      const result = await orders.updateOne({ _id: order._id, orderStatus: "PAID_PENDING_REVIEW", paymentStatus: "PAID" },
        { $set: { orderStatus: "REJECTED", reviewedAt: new Date(), reviewNote: note } });
      if (!result.modifiedCount) throw new AdvertisingError(409, "الطلب لم يعد بانتظار المراجعة.");
      return res.json({ orderStatus: "REJECTED" });
    }
    if (action !== "activate") throw new AdvertisingError(400, "الإجراء غير متاح.");
    activationWindow(order);
    if (req.body.companyVerified !== true) throw new AdvertisingError(400, "أكدوا التحقق من صفة ممثل الجهة قبل النشر.");
    if (!paidInvoice(order, await fetchInvoice(order.paymentId))) {
      throw new AdvertisingError(409, "لم يعد الدفع مؤكدًا لدى ميسر.");
    }
    const result = await transaction(async (session) => {
      const current = await orders.findById(order._id).session(session).lean();
      if (!current) throw missing();
      const { applicationDeadline, ...dates } = activationWindow(current);
      const published = await publish(current, { ...dates, applicationDeadline, session,
        companySlug: typeof req.body.companySlug === "string" ? req.body.companySlug.trim().slice(0, 120) : "" });
      const updated = await orders.updateOne({ _id: order._id, orderStatus: "PAID_PENDING_REVIEW", paymentStatus: "PAID" },
        { $set: { ...dates, reviewedAt: dates.activatedAt, orderStatus: "ACTIVE",
          companyId: published.companyId, opportunityId: published.opportunityId, campaignId: published.campaignId } },
        { session });
      if (!updated.modifiedCount) throw new AdvertisingError(409, "الطلب لم يعد بانتظار المراجعة.");
      return published;
    });
    invalidateOpportunityReadCache();
    res.json({ orderStatus: "ACTIVE", ...result });
  }));
}

module.exports = { mountCompanyAdvertisingRoutes };
