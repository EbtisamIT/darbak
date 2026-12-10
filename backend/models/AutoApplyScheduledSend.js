const mongoose = require("mongoose");

// An approved application waiting for its send slot. The worker sends it only
// when real sending is enabled; until then it simply waits or is cancelled.
const schema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: "users", required: true, index: true },
  packageId: { type: mongoose.Schema.Types.ObjectId, ref: "AutoApplyPackage", required: true },
  channelId: { type: mongoose.Schema.Types.ObjectId, required: true },
  companyKey: { type: String, default: "", trim: true, index: true },
  // What the student approved; the send fails closed if the package changed since.
  review: {
    supplyContentHash: { type: String, default: null },
    supplyClassificationHash: { type: String, default: null },
    supplyChannelId: { type: String, default: null },
    reviewResumeId: { type: String, default: null },
  },
  subject: { type: String, required: true, maxlength: 300 },
  body: { type: String, required: true, maxlength: 5000 },
  scheduledFor: { type: Date, required: true, index: true },
  status: { type: String, enum: ["scheduled", "sending", "sent", "cancelled", "failed"], default: "scheduled", index: true },
  attempts: { type: Number, default: 0 },
  lastErrorCode: { type: String, default: "", trim: true },
  sentAt: { type: Date, default: null },
}, { timestamps: true, versionKey: false });

// One live schedule per package.
schema.index({ userId: 1, packageId: 1 }, { unique: true,
  partialFilterExpression: { status: { $in: ["scheduled", "sending"] } } });

module.exports = mongoose.models.AutoApplyScheduledSend || mongoose.model("AutoApplyScheduledSend", schema);
