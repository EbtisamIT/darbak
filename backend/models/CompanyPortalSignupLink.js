const mongoose = require("mongoose");

// A one-time link Darbak's admin sends to a company's responsible so they can
// create their own portal account. Only the SHA-256 of the token is stored.
const companyPortalSignupLinkSchema = new mongoose.Schema(
  {
    tokenHash: { type: String, required: true, unique: true },
    companyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "companies",
      required: true,
      index: true,
    },
    role: {
      type: String,
      enum: ["COMPANY_ADMIN", "PROGRAM_MANAGER"],
      default: "PROGRAM_MANAGER",
    },
    campaignIds: {
      type: [{ type: mongoose.Schema.Types.ObjectId, ref: "company_application_campaigns" }],
      default: [],
    },
    // Set when the link was sent to the company's email on file: the account
    // then uses this verified email, not one typed in the form.
    email: { type: String, default: "", trim: true, lowercase: true, maxlength: 160 },
    expiresAt: { type: Date, required: true },
    usedAt: { type: Date, default: null },
    usedByUserId: { type: mongoose.Schema.Types.ObjectId, ref: "company_portal_users", default: null },
    revokedAt: { type: Date, default: null },
    createdBy: { type: String, default: "admin", trim: true, maxlength: 80 },
  },
  { timestamps: true }
);

module.exports = mongoose.model("company_portal_signup_links", companyPortalSignupLinkSchema);
