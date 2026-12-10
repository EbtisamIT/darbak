const mongoose = require("mongoose");
const { MODES, STATUSES, PLACEMENTS } = require("../services/autoApplyEarlyAccess");

// Interest list for the public «سلّمها لدربك» launch. One request per email;
// it grants nothing by itself — pilot access stays on the env allowlist.
const schema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: "users", default: null, index: true },
  name: { type: String, default: "", trim: true, maxlength: 80 },
  email: { type: String, required: true, trim: true, lowercase: true, maxlength: 160 },
  major: { type: String, default: "", trim: true, maxlength: 120 },
  city: { type: String, default: "", trim: true, maxlength: 80 },
  preferredMode: { type: String, enum: MODES, default: "UNDECIDED", index: true },
  sourcePlacement: { type: String, enum: PLACEMENTS, default: "direct" },
  status: { type: String, enum: STATUSES, default: "NEW", index: true },
  pilotApprovedAt: { type: Date, default: null },
}, { timestamps: true });

schema.index({ email: 1 }, { unique: true });

module.exports = mongoose.models.AutoApplyEarlyAccess || mongoose.model("AutoApplyEarlyAccess", schema);
