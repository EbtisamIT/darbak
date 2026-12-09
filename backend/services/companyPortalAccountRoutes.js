const express = require("express");
const { createCompanyPortalAuth } = require("./companyPortalAuth");

const OBJECT_ID = /^[a-f0-9]{24}$/i;
const toId = (value) => (value?.toString ? value.toString() : String(value || ""));

const getClientIp = (req = {}) =>
  String(req.headers?.["x-forwarded-for"] || "").split(",")[0].trim() || req.ip || "";

const getBearerToken = (req = {}) => {
  const header = String(req.headers?.authorization || "");
  return header.startsWith("Bearer ") ? header.slice(7).trim() : "";
};

const noStore = (res) => {
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("X-Robots-Tag", "noindex, nofollow, noarchive");
};

const sendError = (res, error, fallback) => {
  const status = error?.status || 500;
  if (status >= 500) console.error("❌ Company portal error:", error);
  res.status(status).json({
    error: status >= 500 ? fallback : error.message,
    ...(error?.code ? { code: error.code } : {}),
  });
};

// Mongo-backed repository for the auth service.
const createMongoCompanyPortalRepository = ({
  CompanyPortalUser,
  CompanyPortalSession,
  CompanyPortalAuditLog,
  CompanyPortalSignupLink,
  Company,
  CompanyApplicationCampaign,
}) => ({
  findCompany: (id) => (OBJECT_ID.test(toId(id)) ? Company.findById(id).lean() : null),
  listCompanyCampaigns: (companyId) =>
    CompanyApplicationCampaign.find({ companyId, status: { $ne: "archived" } })
      .sort({ updatedAt: -1 })
      .limit(200)
      .lean(),
  findCampaign: (id) => CompanyApplicationCampaign.findById(id).lean(),
  findUserById: (id) =>
    OBJECT_ID.test(toId(id)) ? CompanyPortalUser.findById(id).select("+passwordHash").lean() : null,
  findUserByUsername: (username, { withPassword = false } = {}) => {
    const query = CompanyPortalUser.findOne({ username });
    if (withPassword) query.select("+passwordHash");
    return query.lean();
  },
  findUsersByEmail: (email) => CompanyPortalUser.find({ email }).limit(10).lean(),
  findUserByTokenHash: (field, tokenHash) =>
    CompanyPortalUser.findOne({ [field]: tokenHash }).lean(),
  countUsersForCompany: (companyId) => CompanyPortalUser.countDocuments({ companyId }),
  listUsersForCompany: (companyId) =>
    CompanyPortalUser.find({ companyId }).sort({ createdAt: 1 }).limit(100).lean(),
  insertUser: async (doc) => (await CompanyPortalUser.create(doc)).toObject(),
  updateUser: (id, update) =>
    CompanyPortalUser.findByIdAndUpdate(id, update, { new: true }).lean(),
  consumeToken: ({ userId, field, tokenHash, expiresField, notExpiredAfter, requiredStatus, set }) =>
    CompanyPortalUser.findOneAndUpdate(
      {
        _id: userId,
        [field]: tokenHash,
        [expiresField]: { $gt: notExpiredAfter },
        status: requiredStatus,
      },
      { $set: set, $unset: { [field]: 1, [expiresField]: 1 } },
      { new: true }
    ).lean(),
  insertSession: (doc) => CompanyPortalSession.create(doc),
  findSessionByHash: (tokenHash) => CompanyPortalSession.findOne({ tokenHash }).lean(),
  updateSession: (id, update) => CompanyPortalSession.updateOne({ _id: id }, update),
  revokeSessionByHash: (tokenHash, at) =>
    CompanyPortalSession.updateOne({ tokenHash, revokedAt: null }, { $set: { revokedAt: at } }),
  revokeUserSessions: (userId, at) =>
    CompanyPortalSession.updateMany({ userId, revokedAt: null }, { $set: { revokedAt: at } }),
  audit: (entry) => CompanyPortalAuditLog.create(entry),
  insertSignupLink: async (doc) => (await CompanyPortalSignupLink.create(doc)).toObject(),
  findSignupLinkByHash: (tokenHash) => CompanyPortalSignupLink.findOne({ tokenHash }).lean(),
  listOpenSignupLinks: (companyId, at) =>
    CompanyPortalSignupLink.find({ companyId, usedAt: null, revokedAt: null, expiresAt: { $gt: at } })
      .sort({ createdAt: -1 })
      .limit(50)
      .lean(),
  revokeSignupLink: (id, at) =>
    OBJECT_ID.test(toId(id))
      ? CompanyPortalSignupLink.findOneAndUpdate(
        { _id: id, usedAt: null, revokedAt: null },
        { $set: { revokedAt: at } },
        { new: true }
      ).lean()
      : null,
  claimSignupLink: ({ id, tokenHash, at }) =>
    CompanyPortalSignupLink.findOneAndUpdate(
      { _id: id, tokenHash, usedAt: null, revokedAt: null, expiresAt: { $gt: at } },
      { $set: { usedAt: at } },
      { new: true }
    ).lean(),
  releaseSignupLink: (id) =>
    CompanyPortalSignupLink.updateOne({ _id: id, usedByUserId: null }, { $set: { usedAt: null } }),
  setSignupLinkUser: (id, userId) =>
    CompanyPortalSignupLink.updateOne({ _id: id }, { $set: { usedByUserId: userId } }),
});

const createCompanyPortalAccountRouter = ({
  auth,
  requireAdmin,
  ensureCompanyForCampaign,
  findCampaignById,
  findCompanyById,
  getCampaignApplications,
  getCampaignApplication,
  summarizeCampaigns,
  updateApplicationStatuses,
  saveCampaignOutcome,
  recordCsvExport,
  sendCsv,
  serializeCampaign,
  serializeApplication,
  serializeCompany,
}) => {
  const router = express.Router();

  const requireCompanySession = async (req, res, next) => {
    try {
      const context = await auth.authenticate(getBearerToken(req));
      if (!context) {
        return res.status(401).json({ error: "انتهت الجلسة. سجّل الدخول مرة أخرى.", code: "session_expired" });
      }
      req.portal = context;
      next();
    } catch (error) {
      sendError(res, error, "تعذر التحقق من الجلسة.");
    }
  };

  const requireCampaign = async (req, res, next) => {
    try {
      const campaign = await auth.getAccessibleCampaign(req.portal, req.params.campaignId);
      if (!campaign) return res.status(404).json({ error: "البرنامج غير موجود." });
      req.campaign = campaign;
      next();
    } catch (error) {
      sendError(res, error, "تعذر تحميل البرنامج.");
    }
  };

  const changedByFor = (context) => (context.kind === "admin_view" ? "admin" : "company");
  const auditFor = (req, action, detail = {}) =>
    auth.audit({
      action,
      actorType: req.portal.actor.type,
      actorId: req.portal.actor.id,
      companyId: req.portal.companyId,
      campaignId: toId(req.campaign?._id),
      ip: getClientIp(req),
      detail: { ...detail, ...(req.portal.kind === "admin_view" ? { adminView: true } : {}) },
    });

  // ---- Public auth ----
  router.post("/api/company-portal-auth/login", async (req, res) => {
    noStore(res);
    try {
      const result = await auth.login({
        username: req.body?.username,
        password: req.body?.password,
        ip: getClientIp(req),
        userAgent: req.headers["user-agent"],
      });
      res.json({ token: result.token, expiresAt: result.expiresAt, user: result.user });
    } catch (error) {
      sendError(res, error, "تعذر تسجيل الدخول الآن.");
    }
  });

  router.post("/api/company-portal-auth/logout", async (req, res) => {
    noStore(res);
    try {
      await auth.logout(getBearerToken(req));
    } catch (error) {
      console.error("❌ Company portal logout error:", error.message);
    }
    res.json({ success: true });
  });

  router.post("/api/company-portal-auth/forgot-password", async (req, res) => {
    noStore(res);
    try {
      res.json(await auth.requestPasswordReset({ email: req.body?.email, ip: getClientIp(req) }));
    } catch (error) {
      console.error("❌ Company portal forgot password error:", error.message);
      res.json({ success: true, message: "إذا كان البريد مرتبطًا بحساب في بوابة الجهات فسيصلك رابط إعادة التعيين خلال دقائق." });
    }
  });

  router.post("/api/company-portal-auth/set-password", async (req, res) => {
    noStore(res);
    try {
      const kind = req.body?.kind === "setup" ? "setup" : "reset";
      const payload = { token: req.body?.token, password: req.body?.password };
      const result = kind === "setup" ? await auth.completeSetup(payload) : await auth.completeReset(payload);
      res.json({ success: true, username: result.username });
    } catch (error) {
      sendError(res, error, "تعذر حفظ كلمة المرور الآن.");
    }
  });

  router.post("/api/company-portal-auth/signup-request", async (req, res) => {
    noStore(res);
    try {
      res.json(await auth.requestCompanySignup({ email: req.body?.email, ip: getClientIp(req) }));
    } catch (error) {
      console.error("❌ Company portal signup request error:", error.message);
      res.json({ success: true, message: "إذا كان هذا البريد مسجلًا لجهتكم في دربك فسيصلك خلال دقائق رابط لإنشاء الحساب. افحص البريد غير المرغوب أيضًا." });
    }
  });

  // Shows who the sign-up link is for. POST keeps the token out of URLs and logs.
  router.post("/api/company-portal-auth/signup-link", async (req, res) => {
    noStore(res);
    try {
      res.json(await auth.describeSignupLink(req.body?.token));
    } catch (error) {
      sendError(res, error, "تعذر التحقق من الرابط الآن.");
    }
  });

  router.post("/api/company-portal-auth/register", async (req, res) => {
    noStore(res);
    try {
      const result = await auth.registerWithSignupLink({
        token: req.body?.token,
        name: req.body?.name,
        username: req.body?.username,
        email: req.body?.email,
        password: req.body?.password,
        ip: getClientIp(req),
        userAgent: req.headers["user-agent"],
      });
      res.status(201).json({ token: result.token, expiresAt: result.expiresAt, user: result.user });
    } catch (error) {
      sendError(res, error, "تعذر إنشاء الحساب الآن.");
    }
  });

  // ---- Authenticated company portal ----
  router.get("/api/company-portal-account/me", requireCompanySession, async (req, res) => {
    noStore(res);
    try {
      const [company, campaigns] = await Promise.all([
        findCompanyById(req.portal.companyId),
        auth.listAccessibleCampaigns(req.portal),
      ]);
      const summaries = await summarizeCampaigns(campaigns.map((item) => toId(item._id)));
      res.json({
        mode: req.portal.kind,
        expiresAt: req.portal.expiresAt,
        user: req.portal.user
          ? { name: req.portal.user.name, username: req.portal.user.username, role: req.portal.user.role }
          : null,
        company: company ? serializeCompany(company) : null,
        programs: campaigns.map((campaign) =>
          serializeCampaign(campaign, {
            applicationCount: summaries.get(toId(campaign._id))?.total || 0,
            statusSummary: summaries.get(toId(campaign._id)),
          })
        ),
      });
    } catch (error) {
      sendError(res, error, "تعذر تحميل البوابة.");
    }
  });

  router.get(
    "/api/company-portal-account/programs/:campaignId/applications",
    requireCompanySession,
    requireCampaign,
    async (req, res) => {
      noStore(res);
      try {
        const data = await getCampaignApplications({ campaign: req.campaign, query: req.query });
        res.json({
          campaign: serializeCampaign(req.campaign, {
            applicationCount: data.totalCount,
            statusSummary: data.statusSummary,
          }),
          applicationCount: data.totalCount,
          statusSummary: data.statusSummary,
          pagination: data.pagination,
          filters: data.filters,
          applications: data.applications.map(serializeApplication),
        });
      } catch (error) {
        sendError(res, error, "تعذر تحميل الطلبات الآن.");
      }
    }
  );

  router.get(
    "/api/company-portal-account/programs/:campaignId/applications/:applicationId",
    requireCompanySession,
    requireCampaign,
    async (req, res) => {
      noStore(res);
      try {
        const application = OBJECT_ID.test(req.params.applicationId)
          ? await getCampaignApplication({ campaign: req.campaign, applicationId: req.params.applicationId })
          : null;
        if (!application) return res.status(404).json({ error: "الطلب غير موجود." });
        res.json({ application: serializeApplication(application) });
      } catch (error) {
        sendError(res, error, "تعذر تحميل الطلب.");
      }
    }
  );

  router.patch(
    "/api/company-portal-account/programs/:campaignId/applications/status",
    requireCompanySession,
    requireCampaign,
    async (req, res) => {
      noStore(res);
      try {
        const applicationIds = Array.isArray(req.body?.applicationIds) ? req.body.applicationIds : [];
        const result = await updateApplicationStatuses({
          campaign: req.campaign,
          applicationIds,
          status: req.body?.status,
          changedBy: changedByFor(req.portal),
        });
        auditFor(req, "status_update", {
          status: String(req.body?.status || "").slice(0, 40),
          applicationIds: result.changed.map((item) => toId(item._id)).slice(0, 100),
        });
        res.json({
          success: true,
          changedCount: result.changed.length,
          data: result.applications.map(serializeApplication),
        });
      } catch (error) {
        sendError(res, error, "تعذر تحديث الطلبات.");
      }
    }
  );

  router.patch(
    "/api/company-portal-account/programs/:campaignId/outcome",
    requireCompanySession,
    requireCampaign,
    async (req, res) => {
      noStore(res);
      try {
        const result = await saveCampaignOutcome({
          campaign: req.campaign,
          outcomeStatus: req.body?.outcomeStatus,
          selectedApplicationIds: req.body?.selectedApplicationIds,
          changedBy: changedByFor(req.portal),
        });
        auditFor(req, "outcome_update", { outcomeStatus: String(req.body?.outcomeStatus || "").slice(0, 40) });
        res.json({ success: true, ...result });
      } catch (error) {
        sendError(res, error, "تعذر حفظ نتيجة البرنامج.");
      }
    }
  );

  router.get(
    "/api/company-portal-account/programs/:campaignId/export",
    requireCompanySession,
    requireCampaign,
    async (req, res) => {
      try {
        const data = await getCampaignApplications({ campaign: req.campaign, query: {}, includeAll: true });
        await recordCsvExport(req.campaign);
        auditFor(req, "csv_export", { rows: data.applications.length });
        sendCsv(res, data.applications);
      } catch (error) {
        sendError(res, error, "تعذر تصدير الطلبات الآن.");
      }
    }
  );

  // ---- Darbak admin ----
  const resolveAdminCompany = async (req) => {
    const campaignId = toId(req.body?.campaignId || req.query?.campaignId);
    if (OBJECT_ID.test(campaignId)) {
      const campaign = await findCampaignById(campaignId);
      if (!campaign) return { error: [404, "البرنامج غير موجود."] };
      const company = await ensureCompanyForCampaign(campaign);
      if (!company) return { error: [409, "تعذر ربط البرنامج بجهة."] };
      return { company, campaign: { ...campaign, companyId: company._id } };
    }
    const companyId = toId(req.body?.companyId || req.query?.companyId);
    const company = OBJECT_ID.test(companyId) ? await findCompanyById(companyId) : null;
    return company ? { company } : { error: [404, "الجهة غير موجودة."] };
  };

  router.get("/api/admin/company-portal-users", requireAdmin, async (req, res) => {
    noStore(res);
    try {
      const resolved = await resolveAdminCompany(req);
      if (resolved.error) return res.status(resolved.error[0]).json({ error: resolved.error[1] });
      const [users, signupLinks, programs] = await Promise.all([
        auth.listUsersForCompany(resolved.company._id),
        auth.listSignupLinks(resolved.company._id),
        auth.listAccessibleCampaigns({ companyId: toId(resolved.company._id), campaignScope: null }),
      ]);
      const signupEmails = Array.from(new Set([
        resolved.company.contactEmail,
        ...programs.map((item) => item.applicationNotificationEmail),
      ].map((value) => String(value || "").trim().toLowerCase()).filter(Boolean)));
      res.json({
        company: { id: toId(resolved.company._id), name: resolved.company.nameAr || resolved.company.name, signupEmails },
        users,
        signupLinks,
        programs: programs.map((item) => ({ id: toId(item._id), title: item.opportunityTitle, status: item.status })),
      });
    } catch (error) {
      sendError(res, error, "تعذر تحميل مسؤولي الجهة.");
    }
  });

  router.post("/api/admin/company-portal-users", requireAdmin, async (req, res) => {
    noStore(res);
    try {
      const resolved = await resolveAdminCompany(req);
      if (resolved.error) return res.status(resolved.error[0]).json({ error: resolved.error[1] });
      const result = await auth.createUser({
        companyId: resolved.company._id,
        name: req.body?.name,
        username: req.body?.username,
        email: req.body?.email,
        role: req.body?.role,
        campaignIds: req.body?.campaignIds,
      });
      res.status(201).json(result);
    } catch (error) {
      sendError(res, error, "تعذر إنشاء الحساب.");
    }
  });

  router.post("/api/admin/company-portal-signup-links", requireAdmin, async (req, res) => {
    noStore(res);
    try {
      const resolved = await resolveAdminCompany(req);
      if (resolved.error) return res.status(resolved.error[0]).json({ error: resolved.error[1] });
      res.status(201).json(await auth.createSignupLink({
        companyId: resolved.company._id,
        role: req.body?.role,
        campaignIds: req.body?.campaignIds,
      }));
    } catch (error) {
      sendError(res, error, "تعذر إنشاء رابط التسجيل.");
    }
  });

  router.delete("/api/admin/company-portal-signup-links/:linkId", requireAdmin, async (req, res) => {
    noStore(res);
    try {
      res.json(await auth.revokeSignupLink(req.params.linkId));
    } catch (error) {
      sendError(res, error, "تعذر إلغاء الرابط.");
    }
  });

  router.post("/api/admin/company-portal-users/:userId/invitation", requireAdmin, async (req, res) => {
    noStore(res);
    try {
      res.json(await auth.resendInvitation(req.params.userId));
    } catch (error) {
      sendError(res, error, "تعذر إرسال الدعوة.");
    }
  });

  router.post("/api/admin/company-portal-users/:userId/reset-link", requireAdmin, async (req, res) => {
    noStore(res);
    try {
      res.json(await auth.sendResetLinkByAdmin(req.params.userId));
    } catch (error) {
      sendError(res, error, "تعذر إرسال رابط إعادة التعيين.");
    }
  });

  router.patch("/api/admin/company-portal-users/:userId", requireAdmin, async (req, res) => {
    noStore(res);
    try {
      res.json(await auth.updateUserByAdmin(req.params.userId, {
        status: req.body?.status,
        role: req.body?.role,
        campaignIds: req.body?.campaignIds,
        name: req.body?.name,
      }));
    } catch (error) {
      sendError(res, error, "تعذر تحديث الحساب.");
    }
  });

  // Opens the applicant portal for one campaign with admin authority. The
  // session is short-lived, scoped to that campaign and never uses or reveals
  // a company user's credentials.
  router.post("/api/admin/company-portal/view-sessions", requireAdmin, async (req, res) => {
    noStore(res);
    try {
      const campaignId = toId(req.body?.campaignId);
      if (!OBJECT_ID.test(campaignId)) return res.status(400).json({ error: "معرّف البرنامج غير صحيح." });
      const resolved = await resolveAdminCompany(req);
      if (resolved.error) return res.status(resolved.error[0]).json({ error: resolved.error[1] });
      const session = await auth.createAdminViewSession({
        campaign: resolved.campaign,
        userAgent: req.headers["user-agent"],
        ip: getClientIp(req),
      });
      res.status(201).json({ token: session.token, expiresAt: session.expiresAt, campaignId });
    } catch (error) {
      sendError(res, error, "تعذر فتح بوابة المتقدمين.");
    }
  });

  return router;
};

const mountCompanyPortalAccountRoutes = (app, deps) => {
  const repo = createMongoCompanyPortalRepository(deps.models);
  const { Company, CompanyApplicationCampaign } = deps.models;
  const findCompaniesForEmail = async (email) => {
    const [companies, campaigns] = await Promise.all([
      Company.find({ contactEmail: email }).limit(10).lean(),
      CompanyApplicationCampaign.find({ applicationNotificationEmail: email, status: { $ne: "archived" } })
        .limit(20)
        .lean(),
    ]);
    const linked = await Promise.all(campaigns.map((campaign) => deps.ensureCompanyForCampaign(campaign)));
    const byId = new Map();
    [...companies, ...linked].filter(Boolean).forEach((company) => byId.set(toId(company._id), company));
    return Array.from(byId.values());
  };
  const auth = createCompanyPortalAuth({
    repo,
    sendEmail: deps.sendEmail,
    frontendUrl: deps.frontendUrl,
    findCompaniesForEmail,
  });
  app.use(createCompanyPortalAccountRouter({ ...deps, auth }));
  return auth;
};

module.exports = {
  createCompanyPortalAccountRouter,
  createMongoCompanyPortalRepository,
  mountCompanyPortalAccountRoutes,
  getBearerToken,
};
