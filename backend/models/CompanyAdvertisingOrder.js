const mongoose = require("mongoose");

const schema = new mongoose.Schema({
  receiptToken: { type: String, required: true, unique: true, select: false },
  company: { name: String, website: String, logoUrl: String },
  contact: { name: String, workEmail: String, phone: String },
  packageId: { type: String, required: true },
  packageSnapshot: { name: String, amount: Number, durationDays: Number, featured: Boolean, campaign: Boolean },
  amount: { type: Number, required: true }, // Payable amount in halalas, including for legacy orders.
  baseAmount: Number,
  finalAmount: Number,
  discountAmount: Number,
  offerCode: { type: String, enum: ["launch_offer", null] },
  currency: { type: String, enum: ["SAR"], default: "SAR" },
  opportunityDraft: {
    title: String, trainingType: String, city: String, majors: [String], deadline: Date,
    description: String, applicationMethod: String, applicationUrl: String, applicationEmail: String,
  },
  paymentStatus: { type: String, enum: ["UNPAID", "PENDING", "PAID"], default: "UNPAID" },
  orderStatus: {
    type: String, enum: ["DRAFT", "PAYMENT_PENDING", "PAID_PENDING_REVIEW", "ACTIVE", "REJECTED", "EXPIRED", "CANCELLED"],
    default: "DRAFT",
  },
  paymentId: { type: String, unique: true, sparse: true },
  paymentUrl: { type: String, select: false },
  paidAt: Date,
  reviewedAt: Date,
  activatedAt: Date,
  expiresAt: Date,
  reviewNote: String,
  companyId: mongoose.Schema.Types.ObjectId,
  opportunityId: mongoose.Schema.Types.ObjectId,
  campaignId: mongoose.Schema.Types.ObjectId,
}, { timestamps: true });

schema.index({ orderStatus: 1, createdAt: -1 });
schema.index({ orderStatus: 1, expiresAt: 1 });

module.exports = mongoose.model("company_advertising_orders", schema);
