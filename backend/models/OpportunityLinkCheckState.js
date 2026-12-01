const mongoose = require("mongoose");

// Singleton (_id "link-check"): last daily link-check run and a short lease
// so only one worker checks links at a time.
const schema = new mongoose.Schema({
  _id: { type: String, default: "link-check" },
  lastRunAt: { type: Date, default: null },
  lastSummary: { type: mongoose.Schema.Types.Mixed, default: null },
  leaseUntil: { type: Date, default: null },
  leaseOwner: { type: String, default: "" },
}, { timestamps: true, collection: "opportunitylinkcheckstate" });

module.exports = mongoose.model("OpportunityLinkCheckState", schema);
