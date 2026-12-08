const mongoose = require("mongoose");

// Pages the automatic sourcing already read (_id = sha1 of the URL), so the
// same advert is not fetched and analysed again every day. Forgotten after 45 days.
const schema = new mongoose.Schema({
  _id: { type: String },
  at: { type: Date, default: Date.now, expires: 45 * 86400 },
}, { collection: "opportunityautofetchseen" });

module.exports = mongoose.model("OpportunityAutoFetchSeen", schema);
