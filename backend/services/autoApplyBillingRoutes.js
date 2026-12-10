const express = require("express");
const mongoose = require("mongoose");
const Purchase = require("../models/AutoApplyPurchase");
const { buildAutoApplyPlans, paymentsEnabled, publicPlans, purchaseWindow, invoiceMatchesPurchase } = require("./autoApplyPlans");

// «سلّمها لدربك» plan purchases through Moyasar invoices.
// Kept apart from Darbak+ subscriptions. Closed unless AUTO_APPLY_PAYMENTS_ENABLED=true.
// Activation never trusts the callback body: it always re-reads the invoice from Moyasar.
function createAutoApplyBillingRouter({ resolveAccount, createInvoice, getInvoice, callbackUrlFor, returnUrlFor }) {
  const router = express.Router();
  router.use(express.json({ limit: "8kb" }));

  const foundersSold = () => Purchase.countDocuments({ planId: "founders", status: "paid" });

  // Marks a purchase paid if, and only if, Moyasar says its invoice is paid for the exact amount.
  async function activateFromInvoice(purchase) {
    if (!purchase || purchase.status === "paid") return purchase;
    if (!purchase.providerInvoiceId) return purchase;
    const invoice = await getInvoice(purchase.providerInvoiceId);
    if (["expired", "failed", "canceled", "cancelled"].includes(invoice.status)) {
      await Purchase.updateOne({ _id: purchase._id, status: "pending" }, { $set: { status: "cancelled" } });
      return { ...purchase, status: "cancelled" };
    }
    if (!invoiceMatchesPurchase(invoice, purchase)) return purchase;
    const current = await Purchase.findOne({ userId: purchase.userId, status: "paid", expiresAt: { $gt: new Date() } })
      .sort({ expiresAt: -1 }).lean();
    const window = purchaseWindow({ plan: purchase, currentExpiresAt: current?.expiresAt || null });
    return Purchase.findOneAndUpdate({ _id: purchase._id, status: "pending" },
      { $set: { status: "paid", paidAt: new Date(), ...window } }, { new: true }).lean() || purchase;
  }

  router.get("/plans", async (req, res, next) => {
    try { res.json(publicPlans({ foundersSold: await foundersSold() })); } catch (error) { next(error); }
  });

  router.post("/checkout", async (req, res) => {
    try {
      if (!paymentsEnabled()) return res.status(403).json({ error: "الاشتراك في سلّمها لدربك يفتح قريبًا." });
      const user = await resolveAccount(req);
      if (!user) return res.status(401).json({ error: "سجّل الدخول أولًا." });
      const plan = buildAutoApplyPlans()[req.body?.planId];
      if (!plan || !plan.purchasable) return res.status(400).json({ error: "اختر باقة صحيحة." });
      if (plan.id === "founders" && (await foundersSold()) >= plan.seats) {
        return res.status(409).json({ error: "انتهت مقاعد سعر المؤسسين." });
      }
      const purchase = await Purchase.create({ userId: user._id, planId: plan.id, priceSar: plan.priceSar,
        sends: plan.sends, durationDays: plan.durationDays, status: "pending" });
      const invoice = await createInvoice({
        amountHalalas: Math.round(plan.priceSar * 100),
        description: `سلّمها لدربك — ${plan.label} (${plan.sends} تقديم)`,
        callbackUrl: callbackUrlFor(req),
        successUrl: `${returnUrlFor()}?purchase=${purchase._id}`,
        backUrl: returnUrlFor(),
        metadata: { product: "auto_apply", purchaseId: String(purchase._id), planId: plan.id },
      });
      await Purchase.updateOne({ _id: purchase._id }, { $set: { providerInvoiceId: invoice.id || "" } });
      res.status(201).json({ checkoutUrl: invoice.url, purchaseId: String(purchase._id) });
    } catch (error) {
      console.error("Auto Apply checkout failed:", error.message);
      res.status(502).json({ error: "تعذر فتح صفحة الدفع حاليًا. حاول بعد قليل." });
    }
  });

  // Student returns from Moyasar: check the invoice and activate.
  router.post("/confirm", async (req, res, next) => {
    try {
      const user = await resolveAccount(req);
      if (!user) return res.status(401).json({ error: "سجّل الدخول أولًا." });
      if (!mongoose.isValidObjectId(req.body?.purchaseId)) return res.sendStatus(404);
      const purchase = await Purchase.findOne({ _id: req.body.purchaseId, userId: user._id }).lean();
      if (!purchase) return res.sendStatus(404);
      const result = await activateFromInvoice(purchase);
      res.json({ status: result.status, planId: result.planId, expiresAt: result.expiresAt || null });
    } catch (error) { next(error); }
  });

  // Moyasar webhook/callback. The body only tells us which invoice to re-read.
  router.post("/moyasar/callback", async (req, res) => {
    try {
      const body = req.body || {};
      const invoiceId = String(body.invoice_id || body.data?.invoice_id || body.id || body.data?.id || "").slice(0, 80);
      if (invoiceId) {
        const purchase = await Purchase.findOne({ providerInvoiceId: invoiceId }).lean();
        if (purchase) await activateFromInvoice(purchase);
      }
    } catch (error) {
      console.error("Auto Apply billing callback failed:", error.message);
    }
    res.json({ received: true });
  });

  router.activateFromInvoice = activateFromInvoice;
  return router;
}

module.exports = { createAutoApplyBillingRouter };
