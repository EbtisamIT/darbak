const mongoose = require("mongoose");

const companyPortalAuditLogSchema = new mongoose.Schema(
  {
    action: { type: String, required: true, trim: true, maxlength: 60, index: true },
    actorType: {
      type: String,
      enum: ["company_user", "admin", "system", "anonymous"],
      required: true,
    },
    actorId: { type: String, default: "", maxlength: 80 },
    companyId: { type: String, default: "", maxlength: 80, index: true },
    campaignId: { type: String, default: "", maxlength: 80 },
    targetUserId: { type: String, default: "", maxlength: 80 },
    detail: { type: mongoose.Schema.Types.Mixed, default: {} },
    ip: { type: String, default: "", maxlength: 80 },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

companyPortalAuditLogSchema.index({ companyId: 1, createdAt: -1 });

module.exports = mongoose.model("company_portal_audit_logs", companyPortalAuditLogSchema);
