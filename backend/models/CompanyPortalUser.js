const mongoose = require("mongoose");

// A named person responsible for a company's programs in the company portal.
// Passwords and one-time tokens are stored only as hashes.
const companyPortalUserSchema = new mongoose.Schema(
  {
    companyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "companies",
      required: true,
      index: true,
    },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    username: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      lowercase: true,
      maxlength: 40,
    },
    email: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      maxlength: 160,
      index: true,
    },
    passwordHash: { type: String, default: "", select: false },
    // COMPANY_ADMIN sees every program of the company. PROGRAM_MANAGER sees
    // only the programs listed in campaignIds.
    role: {
      type: String,
      enum: ["COMPANY_ADMIN", "PROGRAM_MANAGER"],
      default: "PROGRAM_MANAGER",
    },
    status: {
      type: String,
      enum: ["invited", "active", "disabled"],
      default: "invited",
      index: true,
    },
    campaignIds: {
      type: [{ type: mongoose.Schema.Types.ObjectId, ref: "company_application_campaigns" }],
      default: [],
    },
    setupTokenHash: { type: String, default: undefined, select: false, index: { sparse: true } },
    setupTokenExpiresAt: { type: Date, default: null },
    resetTokenHash: { type: String, default: undefined, select: false, index: { sparse: true } },
    resetTokenExpiresAt: { type: Date, default: null },
    passwordChangedAt: { type: Date, default: null },
    failedLoginCount: { type: Number, default: 0, min: 0 },
    lastFailedLoginAt: { type: Date, default: null },
    lastLoginAt: { type: Date, default: null },
    lastInvitationSentAt: { type: Date, default: null },
    createdBy: { type: String, default: "admin", trim: true, maxlength: 80 },
  },
  { timestamps: true }
);

module.exports = mongoose.model("company_portal_users", companyPortalUserSchema);
