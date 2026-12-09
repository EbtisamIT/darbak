const mongoose = require("mongoose");

const channelTypes = Object.freeze(["EMAIL", "EXTERNAL_FORM", "COMPANY_PORTAL", "DARBAK_APPLICATION"]);
const verificationStatuses = Object.freeze(["VERIFIED", "LIKELY", "NEEDS_REVIEW", "REJECTED", "EXPIRED"]);
const date = { type: Date, default: null };

const observation = {
  companyName: { type: String, required: true },
  employerName: { type: String, default: undefined },
  publisherName: { type: String, default: undefined },
  sourceDomain: String,
  sourceRole: { type: String, enum: ["OFFICIAL_EMPLOYER", "OFFICIAL_ATS", "SECONDARY_DISCOVERY", "OTHER"] },
  geographyStatus: { type: String, enum: ["SAUDI", "REMOTE_SAUDI_ELIGIBLE", "UNKNOWN", "NON_SAUDI"] },
  discoverySourceUrl: String,
  officialApplicationSourceUrl: String,
  destinationSource: { type: String, enum: ["OFFICIAL_EMPLOYER_LINK", "OFFICIAL_ATS_PAGE"] },
  atsProvider: String,
  atsFetchStatus: { type: String, enum: ["FETCHED", "ROBOTS_BLOCKED"] },
  companyId: { type: mongoose.Schema.Types.ObjectId, ref: "companies", default: null },
  companyLogo: String,
  opportunityId: String,
  sourceOpportunityId: mongoose.Schema.Types.ObjectId,
  sourceCampaignId: String,
  verificationProvenance: { type: String, enum: ["OFFICIAL_EVIDENCE", "DARBAK_EDITORIAL", "COMPANY_CONFIRMED", "AUTOMATED_DISCOVERY", "LEGACY_IMPORT"] },
  verificationSource: String,
  verifiedBy: String,
  verifiedAt: Date,
  companyConfirmation: {
    source: String, confirmedAt: Date, companyId: String, campaignId: String, orderId: String,
  },
  opportunityTitle: String,
  opportunityType: String,
  trainingType: String,
  channelType: { type: String, enum: channelTypes, required: true },
  destinationEmail: String,
  applicationUrl: String,
  majors: [String],
  fields: [String],
  cities: [String],
  allMajors: { type: Boolean, default: null },
  allSaudi: { type: Boolean, default: null },
  remote: { type: Boolean, default: null },
  emailTrainingConfirmed: { type: Boolean, default: null },
  educationLevels: [String],
  requiredDocuments: { type: [String], default: null },
  startDate: date,
  deadline: date,
  sourceUrl: String,
  sourceType: { type: String, required: true },
  evidenceText: String,
  pageTitle: String,
  emailEvidenceText: String,
  applicationEvidenceText: String,
  collectorSource: String,
  searchQuery: String,
  evidencePublishedAt: date,
  verificationStatus: { type: String, enum: verificationStatuses, required: true },
  verificationReason: String,
  confidence: { type: Number, min: 0, max: 1, default: null },
  isActive: { type: Boolean, required: true },
  lastCheckedAt: date,
  expiresAt: date,
  contentHash: { type: String, required: true },
};

const classificationDetails = new mongoose.Schema({
  contentHash: String,
  model: String,
  requestedModel: String,
  sourceUrl: String,
  policyRule: String,
  evidenceReferences: [mongoose.Schema.Types.Mixed],
  extraction: mongoose.Schema.Types.Mixed,
  effectiveDeadline: Date,
  recommendedVerificationStatus: { type: String, enum: verificationStatuses },
  emailExplicitlySupported: Boolean,
}, { _id: false });
const classificationFields = {
  classifierVersion: String,
  classifiedAt: Date,
  classificationHash: String,
  classification: classificationDetails,
};
const historySchema = new mongoose.Schema({ ...observation, ...classificationFields,
  supersededAt: { type: Date, required: true } }, { _id: false });
const schema = new mongoose.Schema({
  ...observation,
  ...classificationFields,
  legacyImports: {
    type: [new mongoose.Schema({
      sourceId: String, kind: String, verifiedAt: Date, evidenceDate: Date, expiresAt: Date, firstSeenAt: Date,
      sourceUrl: String, evidenceType: String, evidenceText: String, previousStatus: String, policyRule: String,
    }, { _id: false })],
    default: undefined,
  },
  bootstrapReview: {
    contentHash: String, checkedAt: Date, rule: String,
  },
  classificationAttempt: {
    hash: String,
    id: String,
    retryAfter: Date,
    failureCode: String,
  },
  verificationAttempts: Number,
  lastVerificationAttemptAt: Date,
  nextVerificationAttemptAt: Date,
  firstSeenAt: { type: Date, required: true },
  lastSeenAt: { type: Date, required: true },
  dedupeKey: { type: String, required: true, immutable: true },
  history: { type: [historySchema], default: [], select: false },
});

schema.index({ verificationStatus: 1, isActive: 1, nextVerificationAttemptAt: 1, lastVerificationAttemptAt: 1, _id: 1 });
schema.index({ sourceOpportunityId: 1, channelType: 1 });
schema.index({ dedupeKey: 1 }, { unique: true });
schema.index({ verificationStatus: 1, isActive: 1, channelType: 1, expiresAt: 1, deadline: 1 });
schema.index({ collectorSource: 1, isActive: 1, lastCheckedAt: 1, _id: 1 });
schema.index({ verificationStatus: 1, isActive: 1, firstSeenAt: 1, _id: 1 });

module.exports = mongoose.model("AutoApplySupply", schema);
module.exports.channelTypes = channelTypes;
module.exports.verificationStatuses = verificationStatuses;
