const mongoose = require("mongoose");

// Server-side company portal sessions. Only the SHA-256 hash of the bearer
// token is stored, so a database read never yields a usable session.
const companyPortalSessionSchema = new mongoose.Schema(
  {
    tokenHash: { type: String, required: true, unique: true },
    kind: { type: String, enum: ["company", "admin_view"], required: true },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "company_portal_users",
      default: null,
      index: true,
    },
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: "companies", required: true },
    // Admin views are scoped to the campaign the admin opened.
    campaignIds: {
      type: [{ type: mongoose.Schema.Types.ObjectId }],
      default: [],
    },
    expiresAt: { type: Date, required: true },
    idleExpiresAt: { type: Date, required: true },
    revokedAt: { type: Date, default: null },
    userAgent: { type: String, default: "", maxlength: 240 },
  },
  { timestamps: true }
);

companyPortalSessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model("company_portal_sessions", companyPortalSessionSchema);
