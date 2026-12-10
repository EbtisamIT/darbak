const mongoose = require("mongoose");

// A «سلّمها لدربك» plan purchase. Kept apart from Darbak+ subscriptions so
// buying sends never changes a student's Darbak+ or resume plan.
const schema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: "users", required: true, index: true },
  planId: { type: String, enum: ["monthly", "season", "founders"], required: true },
  priceSar: { type: Number, required: true, min: 0 },
  sends: { type: Number, required: true, min: 1 },
  durationDays: { type: Number, required: true, min: 1 },
  status: { type: String, enum: ["pending", "paid", "cancelled"], default: "pending", index: true },
  provider: { type: String, enum: ["moyasar", "manual"], default: "moyasar" },
  providerInvoiceId: { type: String, default: "", trim: true, index: true },
  startsAt: { type: Date, default: null },
  expiresAt: { type: Date, default: null },
  paidAt: { type: Date, default: null },
}, { timestamps: true, versionKey: false });

module.exports = mongoose.models.AutoApplyPurchase || mongoose.model("AutoApplyPurchase", schema);
