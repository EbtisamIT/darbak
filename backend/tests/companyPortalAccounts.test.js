const test = require("node:test");
const assert = require("node:assert");
const crypto = require("crypto");
const express = require("express");
const {
  createCompanyPortalAuth,
  createAttemptLimiter,
  hashPassword,
  verifyPassword,
  validatePassword,
  GENERIC_LOGIN_ERROR,
  FORGOT_PASSWORD_MESSAGE,
  RESET_TOKEN_TTL_MS,
  SIGNUP_LINK_TTL_MS,
  INVALID_SIGNUP_LINK_ERROR,
  SIGNUP_REQUEST_MESSAGE,
} = require("../services/companyPortalAuth");
const { createCompanyPortalAccountRouter } = require("../services/companyPortalAccountRoutes");

const oid = () => crypto.randomBytes(12).toString("hex");
const clone = (value) => (value ? JSON.parse(JSON.stringify(value)) : value);

// In-memory stand-in for the Mongo repository.
const createMemoryRepo = () => {
  const db = { companies: [], campaigns: [], users: [], sessions: [], audit: [], signupLinks: [] };
  const findUser = (id) => db.users.find((user) => user._id === String(id));
  const applyUpdate = (doc, update = {}) => {
    Object.assign(doc, update.$set || {});
    Object.entries(update.$inc || {}).forEach(([key, value]) => {
      doc[key] = Number(doc[key] || 0) + value;
    });
    Object.keys(update.$unset || {}).forEach((key) => delete doc[key]);
    return doc;
  };
  return {
    db,
    findCompany: async (id) => clone(db.companies.find((item) => item._id === String(id))),
    listCompanyCampaigns: async (companyId) =>
      clone(db.campaigns.filter((item) => item.companyId === String(companyId) && item.status !== "archived")),
    findCampaign: async (id) => clone(db.campaigns.find((item) => item._id === String(id))),
    findUserById: async (id) => clone(findUser(id)),
    findUserByUsername: async (username) => clone(db.users.find((user) => user.username === username)),
    findUsersByEmail: async (email) => clone(db.users.filter((user) => user.email === email)),
    findUserByTokenHash: async (field, hash) => clone(db.users.find((user) => user[field] === hash)),
    listUsersForCompany: async (companyId) => clone(db.users.filter((user) => user.companyId === String(companyId))),
    countUsersForCompany: async (companyId) => db.users.filter((user) => user.companyId === String(companyId)).length,
    insertUser: async (doc) => {
      if (db.users.some((user) => user.username === doc.username)) {
        const error = new Error("duplicate");
        error.code = 11000;
        throw error;
      }
      const user = { ...clone(doc), companyId: String(doc.companyId), _id: oid(), createdAt: new Date().toISOString() };
      db.users.push(user);
      return clone(user);
    },
    updateUser: async (id, update) => {
      const user = findUser(id);
      return user ? clone(applyUpdate(user, clone(update))) : null;
    },
    consumeToken: async ({ userId, field, tokenHash, expiresField, notExpiredAfter, requiredStatus, set }) => {
      const user = findUser(userId);
      if (!user || user[field] !== tokenHash || user.status !== requiredStatus) return null;
      if (!(new Date(user[expiresField]) > new Date(notExpiredAfter))) return null;
      applyUpdate(user, { $set: clone(set), $unset: { [field]: 1, [expiresField]: 1 } });
      return clone(user);
    },
    insertSession: async (doc) => {
      db.sessions.push({ ...clone(doc), _id: oid(), userId: doc.userId ? String(doc.userId) : null, companyId: String(doc.companyId), campaignIds: (doc.campaignIds || []).map(String) });
    },
    findSessionByHash: async (hash) => clone(db.sessions.find((item) => item.tokenHash === hash)),
    updateSession: async (id, update) => {
      const session = db.sessions.find((item) => item._id === id);
      if (session) applyUpdate(session, clone(update));
    },
    revokeSessionByHash: async (hash, at) => {
      const session = db.sessions.find((item) => item.tokenHash === hash);
      if (session && !session.revokedAt) session.revokedAt = at.toISOString();
    },
    revokeUserSessions: async (userId, at) => {
      db.sessions.filter((item) => item.userId === String(userId) && !item.revokedAt)
        .forEach((item) => { item.revokedAt = at.toISOString(); });
    },
    audit: async (entry) => { db.audit.push(entry); },
    insertSignupLink: async (doc) => {
      const link = { ...clone(doc), _id: oid(), companyId: String(doc.companyId), campaignIds: (doc.campaignIds || []).map(String), createdAt: new Date().toISOString() };
      db.signupLinks.push(link);
      return clone(link);
    },
    findSignupLinkByHash: async (hash) => clone(db.signupLinks.find((item) => item.tokenHash === hash)),
    listOpenSignupLinks: async (companyId, at) => clone(db.signupLinks.filter((item) =>
      item.companyId === String(companyId) && !item.usedAt && !item.revokedAt && new Date(item.expiresAt) > at)),
    revokeSignupLink: async (id, at) => {
      const link = db.signupLinks.find((item) => item._id === String(id) && !item.usedAt && !item.revokedAt);
      if (!link) return null;
      link.revokedAt = at.toISOString();
      return clone(link);
    },
    claimSignupLink: async ({ id, tokenHash, at }) => {
      const link = db.signupLinks.find((item) => item._id === String(id));
      if (!link || link.tokenHash !== tokenHash || link.usedAt || link.revokedAt || !(new Date(link.expiresAt) > at)) return null;
      link.usedAt = at.toISOString();
      return clone(link);
    },
    releaseSignupLink: async (id) => {
      const link = db.signupLinks.find((item) => item._id === String(id) && !item.usedByUserId);
      if (link) link.usedAt = null;
    },
    setSignupLinkUser: async (id, userId) => {
      const link = db.signupLinks.find((item) => item._id === String(id));
      if (link) link.usedByUserId = String(userId);
    },
  };
};

const setup = ({ clock } = {}) => {
  const repo = createMemoryRepo();
  const emails = [];
  let time = clock || new Date("2026-12-09T10:00:00Z").getTime();
  const auth = createCompanyPortalAuth({
    repo,
    frontendUrl: "https://darbak.space",
    now: () => new Date(time),
    sendEmail: async (message) => { emails.push(message); return { emailStatus: "sent" }; },
    loginIpLimiter: createAttemptLimiter({ max: 1000, windowMs: 60000, now: () => time }),
    loginUserLimiter: createAttemptLimiter({ max: 8, windowMs: 15 * 60000, now: () => time }),
    forgotIpLimiter: createAttemptLimiter({ max: 1000, windowMs: 60000, now: () => time }),
    forgotEmailLimiter: createAttemptLimiter({ max: 3, windowMs: 3600000, now: () => time }),
    findCompaniesForEmail: async (email) =>
      repo.db.companies.filter((company) => company.contactEmail === email),
  });
  const companyA = { _id: oid(), name: "ركيز", nameAr: "ركيز", contactEmail: "hr@rakeez.sa" };
  const companyB = { _id: oid(), name: "شركة أخرى" };
  repo.db.companies.push(companyA, companyB);
  const campaignA1 = { _id: oid(), companyId: companyA._id, opportunityTitle: "تدريب المحاسبة", status: "open" };
  const campaignA2 = { _id: oid(), companyId: companyA._id, opportunityTitle: "تدريب التقنية", status: "open" };
  const campaignB1 = { _id: oid(), companyId: companyB._id, opportunityTitle: "برنامج ب", status: "open" };
  repo.db.campaigns.push(campaignA1, campaignA2, campaignB1);
  return {
    repo, auth, emails, companyA, companyB, campaignA1, campaignA2, campaignB1,
    advance: (ms) => { time += ms; },
  };
};

const tokenFromEmail = (email) => {
  const match = /#token=([A-Za-z0-9_-]{43})/.exec(email.text);
  assert.ok(match, "email contains a token link");
  return match[1];
};

const createActiveUser = async (ctx, overrides = {}) => {
  const { user } = await ctx.auth.createUser({
    companyId: ctx.companyA._id,
    name: "نورة",
    username: "noura.rakeez",
    email: "Noura@Rakeez.SA ",
    role: "PROGRAM_MANAGER",
    campaignIds: [ctx.campaignA1._id],
    ...overrides,
  });
  const token = tokenFromEmail(ctx.emails.at(-1));
  await ctx.auth.completeSetup({ token, password: "Strong-pass-2026" });
  return user;
};

test("password hashing never stores plaintext and verifies correctly", async () => {
  const hash = await hashPassword("Strong-pass-2026");
  assert.ok(hash.startsWith("scrypt$"));
  assert.ok(!hash.includes("Strong-pass-2026"));
  assert.strictEqual(await verifyPassword("Strong-pass-2026", hash), true);
  assert.strictEqual(await verifyPassword("strong-pass-2026", hash), false);
  assert.notStrictEqual(await hashPassword("Strong-pass-2026"), hash, "salted");
});

test("password rules reject short, letter-only and username passwords", () => {
  assert.ok(validatePassword("short1"));
  assert.ok(validatePassword("onlyletterslong"));
  assert.ok(validatePassword("noura.rakeez123", { username: "noura.rakeez" }));
  assert.strictEqual(validatePassword("Strong-pass-2026", { username: "noura.rakeez" }), "");
});

test("admin creates an account: normalized email, invitation email, no password, unique username", async () => {
  const ctx = setup();
  const { user, emailStatus } = await ctx.auth.createUser({
    companyId: ctx.companyA._id,
    name: "نورة",
    username: "Noura.Rakeez",
    email: " Noura@Rakeez.SA ",
    role: "PROGRAM_MANAGER",
    campaignIds: [ctx.campaignA1._id],
  });
  assert.strictEqual(emailStatus, "sent");
  assert.strictEqual(user.username, "noura.rakeez");
  assert.strictEqual(user.email, "noura@rakeez.sa");
  assert.strictEqual(user.status, "invited");
  assert.ok(!("passwordHash" in user));
  assert.ok(!("setupTokenHash" in user));
  const stored = ctx.repo.db.users[0];
  const token = tokenFromEmail(ctx.emails[0]);
  assert.notStrictEqual(stored.setupTokenHash, token, "token stored hashed");
  assert.match(ctx.emails[0].subject, /ركيز/);
  assert.match(ctx.emails[0].text, /تدريب المحاسبة/);
  assert.doesNotMatch(ctx.emails[0].text, /(^|\n)كلمة المرور:/, "no password line in the invitation");

  await assert.rejects(
    ctx.auth.createUser({ companyId: ctx.companyA._id, name: "آخر", username: "noura.rakeez", email: "x@y.sa", role: "COMPANY_ADMIN" }),
    (error) => error.status === 409
  );
  await assert.rejects(
    ctx.auth.createUser({ companyId: ctx.companyA._id, name: "آخر", username: "other", email: "x@y.sa", role: "PROGRAM_MANAGER", campaignIds: [ctx.campaignB1._id] }),
    (error) => error.status === 400,
    "cannot assign another company's program"
  );
});

test("invitation sets password once; login works; invalid and disabled logins are generic", async () => {
  const ctx = setup();
  await ctx.auth.createUser({
    companyId: ctx.companyA._id, name: "نورة", username: "noura", email: "noura@rakeez.sa",
    role: "PROGRAM_MANAGER", campaignIds: [ctx.campaignA1._id],
  });
  const token = tokenFromEmail(ctx.emails[0]);
  await assert.rejects(ctx.auth.login({ username: "noura", password: "anything123" }), (error) => error.status === 401);
  await assert.rejects(ctx.auth.completeSetup({ token, password: "weak" }), (error) => error.status === 400);
  await ctx.auth.completeSetup({ token, password: "Strong-pass-2026" });
  assert.match(ctx.emails.at(-1).subject, /تم تغيير كلمة مرور/);
  await assert.rejects(ctx.auth.completeSetup({ token, password: "Other-pass-2026" }), (error) => error.status === 400, "setup token single use");

  const ok = await ctx.auth.login({ username: "NOURA", password: "Strong-pass-2026" });
  assert.match(ok.token, /^[A-Za-z0-9_-]{43}$/);
  assert.ok(!JSON.stringify(ok).includes("scrypt$"), "no hash in response");
  assert.ok(ctx.repo.db.sessions[0].tokenHash !== ok.token, "session token stored hashed");

  const wrong = await ctx.auth.login({ username: "noura", password: "Wrong-pass-2026" }).catch((error) => error);
  const missing = await ctx.auth.login({ username: "ghost", password: "Wrong-pass-2026" }).catch((error) => error);
  assert.strictEqual(wrong.status, 401);
  assert.strictEqual(missing.status, 401);
  assert.strictEqual(wrong.message, GENERIC_LOGIN_ERROR);
  assert.strictEqual(missing.message, GENERIC_LOGIN_ERROR);

  const user = ctx.repo.db.users[0];
  await ctx.auth.updateUserByAdmin(user._id, { status: "disabled" });
  assert.strictEqual(await ctx.auth.authenticate(ok.token), null, "disabling revokes sessions");
  const disabled = await ctx.auth.login({ username: "noura", password: "Strong-pass-2026" }).catch((error) => error);
  assert.strictEqual(disabled.status, 401);
  assert.strictEqual(disabled.message, GENERIC_LOGIN_ERROR);

  await ctx.auth.updateUserByAdmin(user._id, { status: "active" });
  assert.ok(await ctx.auth.login({ username: "noura", password: "Strong-pass-2026" }));
});

test("login is rate limited per username and audits the failure threshold", async () => {
  const ctx = setup();
  await createActiveUser(ctx);
  for (let i = 0; i < 8; i += 1) {
    const error = await ctx.auth.login({ username: "noura.rakeez", password: `Wrong-${i}-pass` }).catch((err) => err);
    assert.strictEqual(error.status, 401);
  }
  const limited = await ctx.auth.login({ username: "noura.rakeez", password: "Strong-pass-2026" }).catch((err) => err);
  assert.strictEqual(limited.status, 429);
  const ghost = setup();
  for (let i = 0; i < 8; i += 1) await ghost.auth.login({ username: "ghost", password: "x" }).catch(() => {});
  const ghostLimited = await ghost.auth.login({ username: "ghost", password: "x" }).catch((err) => err);
  assert.strictEqual(ghostLimited.status, 429, "same limiter response whether or not the user exists");
  assert.ok(ctx.repo.db.audit.some((entry) => entry.action === "failed_login_threshold"));
  ctx.advance(16 * 60 * 1000);
  assert.ok(await ctx.auth.login({ username: "noura.rakeez", password: "Strong-pass-2026" }));
});

test("forgot password: generic response, hashed single-use token, expiry, sessions revoked", async () => {
  const ctx = setup();
  await createActiveUser(ctx);
  const session = await ctx.auth.login({ username: "noura.rakeez", password: "Strong-pass-2026" });
  const before = ctx.emails.length;

  const unknown = await ctx.auth.requestPasswordReset({ email: "nobody@example.com" });
  const known = await ctx.auth.requestPasswordReset({ email: "NOURA@rakeez.sa" });
  assert.deepStrictEqual(unknown, known, "same response for known and unknown email");
  assert.strictEqual(known.message, FORGOT_PASSWORD_MESSAGE);
  assert.strictEqual(ctx.emails.length, before + 1);
  const resetToken = tokenFromEmail(ctx.emails.at(-1));
  assert.notStrictEqual(ctx.repo.db.users[0].resetTokenHash, resetToken);

  await ctx.auth.completeReset({ token: resetToken, password: "Brand-new-2027" });
  assert.strictEqual(await ctx.auth.authenticate(session.token), null, "old sessions end after reset");
  await assert.rejects(ctx.auth.completeReset({ token: resetToken, password: "Again-new-2028" }), (error) => error.status === 400, "single use");
  assert.ok(await ctx.auth.login({ username: "noura.rakeez", password: "Brand-new-2027" }));
  await assert.rejects(ctx.auth.login({ username: "noura.rakeez", password: "Strong-pass-2026" }), (error) => error.status === 401);

  await ctx.auth.requestPasswordReset({ email: "noura@rakeez.sa" });
  const expiring = tokenFromEmail(ctx.emails.at(-1));
  ctx.advance(RESET_TOKEN_TTL_MS + 1000);
  await assert.rejects(ctx.auth.completeReset({ token: expiring, password: "Late-pass-2029" }), (error) => error.status === 400, "expired");
  await assert.rejects(ctx.auth.completeReset({ token: "not-a-token", password: "Late-pass-2029" }), (error) => error.status === 400);
});

// ---- HTTP-level access control ----
const ADMIN_PASSWORD = "test-admin-password";
const startServer = async (ctx) => {
  const applications = [
    { _id: oid(), campaignId: ctx.campaignA1._id, fullName: "طالب أ1", status: "submitted" },
    { _id: oid(), campaignId: ctx.campaignA2._id, fullName: "طالب أ2", status: "submitted" },
    { _id: oid(), campaignId: ctx.campaignB1._id, fullName: "طالب ب1", status: "submitted" },
  ];
  const statusUpdates = [];
  const app = express();
  app.use(express.json());
  app.use(createCompanyPortalAccountRouter({
    auth: ctx.auth,
    requireAdmin: (req, res, next) =>
      req.headers["x-admin-password"] === ADMIN_PASSWORD ? next() : res.status(401).json({ error: "Unauthorized" }),
    ensureCompanyForCampaign: async (campaign) => ctx.repo.findCompany(campaign.companyId),
    findCampaignById: (id) => ctx.repo.findCampaign(id),
    findCompanyById: (id) => ctx.repo.findCompany(id),
    getCampaignApplications: async ({ campaign }) => {
      const rows = applications.filter((item) => item.campaignId === String(campaign._id));
      return { applications: rows, totalCount: rows.length, statusSummary: {}, pagination: {}, filters: {} };
    },
    getCampaignApplication: async ({ campaign, applicationId }) =>
      applications.find((item) => item._id === applicationId && item.campaignId === String(campaign._id)) || null,
    summarizeCampaigns: async () => new Map(),
    updateApplicationStatuses: async ({ campaign, applicationIds, status, changedBy }) => {
      const rows = applications.filter((item) => applicationIds.includes(item._id));
      if (rows.some((item) => item.campaignId !== String(campaign._id))) {
        const error = new Error("أحد الطلبات لا يتبع هذا البرنامج.");
        error.status = 403;
        throw error;
      }
      statusUpdates.push({ applicationIds, status, changedBy });
      return { changed: rows, applications: rows };
    },
    saveCampaignOutcome: async () => ({}),
    recordCsvExport: async () => {},
    sendCsv: (res, rows) => res.type("text/csv").send(rows.map((row) => row.fullName).join("\n")),
    serializeCampaign: (campaign) => ({ id: String(campaign._id), opportunityTitle: campaign.opportunityTitle }),
    serializeApplication: (item) => ({ id: item._id, fullName: item.fullName }),
    serializeCompany: (company) => ({ id: company._id, name: company.name }),
  }));
  const server = await new Promise((resolve) => {
    const instance = app.listen(0, () => resolve(instance));
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, { token, admin, body } = {}) => {
    const response = await fetch(`${base}${path}`, {
      method,
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(admin ? { "x-admin-password": admin } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await response.text();
    let json = null;
    try { json = JSON.parse(text); } catch { json = null; }
    return { status: response.status, json, text };
  };
  return { server, call, applications, statusUpdates };
};

test("company users see only their company and assigned programs (IDOR)", async () => {
  const ctx = setup();
  await createActiveUser(ctx);
  const { server, call, applications, statusUpdates } = await startServer(ctx);
  try {
    const login = await call("POST", "/api/company-portal-auth/login", {
      body: { username: "noura.rakeez", password: "Strong-pass-2026" },
    });
    assert.strictEqual(login.status, 200);
    const token = login.json.token;
    assert.ok(!login.text.includes("scrypt$") && !login.text.includes("passwordHash"));

    assert.strictEqual((await call("GET", "/api/company-portal-account/me")).status, 401, "no token");
    const me = await call("GET", "/api/company-portal-account/me", { token });
    assert.strictEqual(me.status, 200);
    assert.deepStrictEqual(me.json.programs.map((item) => item.id), [ctx.campaignA1._id], "only assigned program");

    const own = await call("GET", `/api/company-portal-account/programs/${ctx.campaignA1._id}/applications`, { token });
    assert.strictEqual(own.status, 200);
    assert.deepStrictEqual(own.json.applications.map((item) => item.fullName), ["طالب أ1"]);

    const sameCompanyUnassigned = await call("GET", `/api/company-portal-account/programs/${ctx.campaignA2._id}/applications`, { token });
    assert.strictEqual(sameCompanyUnassigned.status, 404, "unassigned campaign of same company blocked");
    const otherCompany = await call("GET", `/api/company-portal-account/programs/${ctx.campaignB1._id}/applications`, { token });
    assert.strictEqual(otherCompany.status, 404, "another company's campaign blocked");
    assert.strictEqual((await call("GET", `/api/company-portal-account/programs/${ctx.campaignB1._id}/export`, { token })).status, 404);

    const foreignApplicant = applications[2]._id;
    const detail = await call("GET", `/api/company-portal-account/programs/${ctx.campaignA1._id}/applications/${foreignApplicant}`, { token });
    assert.strictEqual(detail.status, 404, "another company's applicant via own campaign path blocked");

    const crossUpdate = await call("PATCH", `/api/company-portal-account/programs/${ctx.campaignA1._id}/applications/status`, {
      token, body: { applicationIds: [foreignApplicant], status: "accepted" },
    });
    assert.strictEqual(crossUpdate.status, 403);
    assert.strictEqual(statusUpdates.length, 0);

    const ownUpdate = await call("PATCH", `/api/company-portal-account/programs/${ctx.campaignA1._id}/applications/status`, {
      token, body: { applicationIds: [applications[0]._id], status: "under_review" },
    });
    assert.strictEqual(ownUpdate.status, 200);
    assert.strictEqual(statusUpdates[0].changedBy, "company");
    assert.ok(ctx.repo.db.audit.some((entry) => entry.action === "status_update"));

    const csv = await call("GET", `/api/company-portal-account/programs/${ctx.campaignA1._id}/export`, { token });
    assert.strictEqual(csv.status, 200);
    assert.ok(csv.text.includes("طالب أ1") && !csv.text.includes("طالب ب1"));
    assert.ok(ctx.repo.db.audit.some((entry) => entry.action === "csv_export"));

    const adminRoute = await call("GET", `/api/admin/company-portal-users?companyId=${ctx.companyA._id}`, { token });
    assert.strictEqual(adminRoute.status, 401, "company token cannot reach admin routes");
    const adminView = await call("POST", "/api/admin/company-portal/view-sessions", { token, body: { campaignId: ctx.campaignB1._id } });
    assert.strictEqual(adminView.status, 401, "company token cannot open admin view");

    await call("POST", "/api/company-portal-auth/logout", { token });
    assert.strictEqual((await call("GET", "/api/company-portal-account/me", { token })).status, 401, "logout ends session");
  } finally {
    server.close();
  }
});

test("company admin role sees all programs of its company only", async () => {
  const ctx = setup();
  await createActiveUser(ctx, { username: "lead", role: "COMPANY_ADMIN", campaignIds: [] });
  const { server, call } = await startServer(ctx);
  try {
    const login = await call("POST", "/api/company-portal-auth/login", { body: { username: "lead", password: "Strong-pass-2026" } });
    const me = await call("GET", "/api/company-portal-account/me", { token: login.json.token });
    assert.deepStrictEqual(me.json.programs.map((item) => item.id).sort(), [ctx.campaignA1._id, ctx.campaignA2._id].sort());
    const other = await call("GET", `/api/company-portal-account/programs/${ctx.campaignB1._id}/applications`, { token: login.json.token });
    assert.strictEqual(other.status, 404);
  } finally {
    server.close();
  }
});

test("admin opens the applicant portal without company credentials, scoped and short-lived", async () => {
  const ctx = setup();
  await createActiveUser(ctx);
  const { server, call, statusUpdates } = await startServer(ctx);
  try {
    const denied = await call("POST", "/api/admin/company-portal/view-sessions", { body: { campaignId: ctx.campaignA2._id } });
    assert.strictEqual(denied.status, 401, "non-admin cannot open admin view");
    const wrongPassword = await call("POST", "/api/admin/company-portal/view-sessions", { admin: "guess", body: { campaignId: ctx.campaignA2._id } });
    assert.strictEqual(wrongPassword.status, 401);

    const opened = await call("POST", "/api/admin/company-portal/view-sessions", { admin: ADMIN_PASSWORD, body: { campaignId: ctx.campaignA2._id } });
    assert.strictEqual(opened.status, 201);
    assert.ok(!opened.text.includes("scrypt$") && !opened.text.includes("password"), "no company password exposed");
    const token = opened.json.token;

    const me = await call("GET", "/api/company-portal-account/me", { token });
    assert.strictEqual(me.json.mode, "admin_view");
    assert.strictEqual(me.json.user, null);
    assert.deepStrictEqual(me.json.programs.map((item) => item.id), [ctx.campaignA2._id], "scoped to the opened campaign");
    assert.strictEqual((await call("GET", `/api/company-portal-account/programs/${ctx.campaignA2._id}/applications`, { token })).status, 200);
    assert.strictEqual((await call("GET", `/api/company-portal-account/programs/${ctx.campaignA1._id}/applications`, { token })).status, 404);
    assert.strictEqual((await call("GET", `/api/company-portal-account/programs/${ctx.campaignB1._id}/applications`, { token })).status, 404);

    const update = await call("PATCH", `/api/company-portal-account/programs/${ctx.campaignA2._id}/applications/status`, {
      token, body: { applicationIds: [], status: "accepted" },
    });
    assert.ok(update.status === 200 || update.status === 400);
    if (statusUpdates.length) assert.strictEqual(statusUpdates.at(-1).changedBy, "admin");
    assert.ok(ctx.repo.db.audit.some((entry) => entry.action === "admin_view_opened" && entry.campaignId === ctx.campaignA2._id));

    const users = await call("GET", `/api/admin/company-portal-users?campaignId=${ctx.campaignA1._id}`, { admin: ADMIN_PASSWORD });
    assert.strictEqual(users.status, 200);
    assert.ok(!users.text.includes("passwordHash") && !users.text.includes("scrypt$") && !users.text.includes("TokenHash"));
    assert.strictEqual(users.json.users[0].username, "noura.rakeez");

    ctx.advance(31 * 60 * 1000);
    assert.strictEqual((await call("GET", "/api/company-portal-account/me", { token })).status, 401, "admin view expires");
  } finally {
    server.close();
  }
});

test("admin reset link and invitation resend follow account state", async () => {
  const ctx = setup();
  const { user } = await ctx.auth.createUser({
    companyId: ctx.companyA._id, name: "سارة", username: "sara", email: "sara@rakeez.sa", role: "COMPANY_ADMIN",
  });
  await assert.rejects(ctx.auth.sendResetLinkByAdmin(user.id), (error) => error.status === 409);
  const first = tokenFromEmail(ctx.emails.at(-1));
  await ctx.auth.resendInvitation(user.id);
  const second = tokenFromEmail(ctx.emails.at(-1));
  await assert.rejects(ctx.auth.completeSetup({ token: first, password: "Strong-pass-2026" }), (error) => error.status === 400, "old invitation replaced");
  await ctx.auth.completeSetup({ token: second, password: "Strong-pass-2026" });
  await assert.rejects(ctx.auth.resendInvitation(user.id), (error) => error.status === 409);
  const { emailStatus } = await ctx.auth.sendResetLinkByAdmin(user.id);
  assert.strictEqual(emailStatus, "sent");
  assert.match(ctx.emails.at(-1).text, /reset-password#token=/);
});

const tokenFromUrl = (url) => {
  const match = /\/company-portal\/register#token=([A-Za-z0-9_-]{43})$/.exec(url);
  assert.ok(match, "signup url carries the token in the fragment");
  return match[1];
};

const registration = (overrides = {}) => ({
  name: "  ريم   الحربي ",
  username: "Reem.HR",
  email: " Reem@Rakeez.SA",
  password: "Rakeez-team-2026",
  ip: "10.0.0.9",
  ...overrides,
});

test("a company responsible creates their own account from a one-time signup link", async () => {
  const ctx = setup();
  const { url, link } = await ctx.auth.createSignupLink({
    companyId: ctx.companyA._id,
    role: "PROGRAM_MANAGER",
    campaignIds: [ctx.campaignA1._id],
  });
  const token = tokenFromUrl(url);
  assert.ok(!JSON.stringify(ctx.repo.db.signupLinks).includes(token), "only the hash is stored");
  assert.strictEqual((await ctx.auth.listSignupLinks(ctx.companyA._id)).length, 1);
  assert.strictEqual(link.role, "PROGRAM_MANAGER");

  const info = await ctx.auth.describeSignupLink(token);
  assert.strictEqual(info.companyName, "ركيز");
  assert.deepStrictEqual(info.programTitles, ["تدريب المحاسبة"]);

  const result = await ctx.auth.registerWithSignupLink({ token, ...registration() });
  assert.strictEqual(result.user.username, "reem.hr");
  assert.strictEqual(result.user.email, "reem@rakeez.sa");
  assert.strictEqual(result.user.name, "ريم الحربي");
  assert.strictEqual(result.user.status, "active");
  assert.ok(!JSON.stringify(result.user).includes("Rakeez-team-2026"));

  // Signed in straight away, scoped to the link's program only.
  const context = await ctx.auth.authenticate(result.token);
  assert.ok(context);
  assert.deepStrictEqual(context.campaignScope, [ctx.campaignA1._id]);
  assert.strictEqual(context.companyId, ctx.companyA._id);

  // The account can sign in later with the password it chose.
  const login = await ctx.auth.login({ username: "reem.hr", password: "Rakeez-team-2026", ip: "10.0.0.9" });
  assert.ok(login.token);

  // Welcome email, never the password.
  const welcome = ctx.emails.at(-1);
  assert.strictEqual(welcome.recipient, "reem@rakeez.sa");
  assert.ok(!welcome.text.includes("Rakeez-team-2026"));
  assert.ok(welcome.text.includes("reem.hr"));

  // The link works once.
  await assert.rejects(
    ctx.auth.registerWithSignupLink({ token, ...registration({ username: "someone.else" }) }),
    { message: INVALID_SIGNUP_LINK_ERROR }
  );
  await assert.rejects(ctx.auth.describeSignupLink(token), { status: 400 });
  assert.strictEqual((await ctx.auth.listSignupLinks(ctx.companyA._id)).length, 0);
  assert.ok(ctx.repo.db.audit.some((entry) => entry.action === "account_self_registered"));
});

test("signup links reject bad input without being used up, and expire or can be revoked", async () => {
  const ctx = setup();
  // Takes the username "noura.rakeez" in the other company.
  await createActiveUser(ctx, { companyId: ctx.companyB._id, campaignIds: [ctx.campaignB1._id] });

  // Expired link.
  const expired = tokenFromUrl((await ctx.auth.createSignupLink({ companyId: ctx.companyA._id, role: "COMPANY_ADMIN" })).url);
  ctx.advance(SIGNUP_LINK_TTL_MS + 1000);
  await assert.rejects(ctx.auth.registerWithSignupLink({ token: expired, ...registration({ username: "late.user" }) }), { message: INVALID_SIGNUP_LINK_ERROR });

  // Revoked link.
  const revoked = await ctx.auth.createSignupLink({ companyId: ctx.companyA._id, role: "PROGRAM_MANAGER", campaignIds: [ctx.campaignA2._id] });
  await ctx.auth.revokeSignupLink(revoked.link.id);
  await assert.rejects(ctx.auth.registerWithSignupLink({ token: tokenFromUrl(revoked.url), ...registration({ username: "revoked.user" }) }), { status: 400 });

  const { url } = await ctx.auth.createSignupLink({ companyId: ctx.companyA._id, role: "COMPANY_ADMIN" });
  const token = tokenFromUrl(url);
  await assert.rejects(ctx.auth.registerWithSignupLink({ token, ...registration({ password: "short1" }) }), { status: 400 });
  await assert.rejects(
    ctx.auth.registerWithSignupLink({ token, ...registration({ username: "noura.rakeez" }) }),
    { status: 409, code: "username_taken" }
  );
  await assert.rejects(ctx.auth.registerWithSignupLink({ token, ...registration({ email: "not-an-email" }) }), { status: 400 });
  await assert.rejects(ctx.auth.registerWithSignupLink({ token: "x".repeat(43), ...registration() }), { status: 400 });

  // Still usable after the rejected attempts; COMPANY_ADMIN sees every program.
  const result = await ctx.auth.registerWithSignupLink({ token, ...registration() });
  const context = await ctx.auth.authenticate(result.token);
  assert.strictEqual(context.campaignScope, null);

  // A program manager link needs a program of that company.
  await assert.rejects(
    ctx.auth.createSignupLink({ companyId: ctx.companyB._id, role: "PROGRAM_MANAGER", campaignIds: [ctx.campaignA1._id] }),
    { status: 400 }
  );
});

test("one account per company: further links and admin-made accounts are refused", async () => {
  const ctx = setup();
  const first = await ctx.auth.createSignupLink({ companyId: ctx.companyA._id, role: "COMPANY_ADMIN" });
  const second = await ctx.auth.createSignupLink({ companyId: ctx.companyA._id, role: "COMPANY_ADMIN" });
  await ctx.auth.registerWithSignupLink({ token: tokenFromUrl(first.url), ...registration() });

  await assert.rejects(
    ctx.auth.registerWithSignupLink({ token: tokenFromUrl(second.url), ...registration({ username: "second.user" }) }),
    { status: 409, code: "company_has_account" }
  );
  await assert.rejects(ctx.auth.createSignupLink({ companyId: ctx.companyA._id, role: "COMPANY_ADMIN" }), { code: "company_has_account" });
  await assert.rejects(
    ctx.auth.createUser({ companyId: ctx.companyA._id, name: "x", username: "admin.made", email: "x@rakeez.sa", role: "COMPANY_ADMIN" }),
    { code: "company_has_account" }
  );
  assert.strictEqual(ctx.repo.db.users.filter((user) => user.companyId === ctx.companyA._id).length, 1);
});

test("a company signs itself up with its email on file; others get the same answer and nothing", async () => {
  const ctx = setup();
  const unknown = await ctx.auth.requestCompanySignup({ email: "someone@else.sa", ip: "1.1.1.1" });
  assert.strictEqual(unknown.message, SIGNUP_REQUEST_MESSAGE);
  assert.strictEqual(ctx.emails.length, 0);
  assert.strictEqual(ctx.repo.db.signupLinks.length, 0);

  const known = await ctx.auth.requestCompanySignup({ email: " HR@Rakeez.sa ", ip: "1.1.1.1" });
  assert.deepStrictEqual(known, unknown, "same answer whether or not the email is on file");
  const message = ctx.emails.at(-1);
  assert.strictEqual(message.recipient, "hr@rakeez.sa");
  const token = tokenFromEmail(message);
  assert.ok(message.text.includes("/company-portal/register#token="));
  assert.ok(!JSON.stringify(ctx.repo.db.signupLinks).includes(token));

  const info = await ctx.auth.describeSignupLink(token);
  assert.strictEqual(info.email, "hr@rakeez.sa");
  assert.strictEqual(info.role, "COMPANY_ADMIN");

  // The verified email wins over whatever is typed in the form.
  const result = await ctx.auth.registerWithSignupLink({ token, ...registration({ email: "attacker@evil.sa" }) });
  assert.strictEqual(result.user.email, "hr@rakeez.sa");
  assert.strictEqual(result.user.role, "COMPANY_ADMIN");
  assert.strictEqual((await ctx.auth.authenticate(result.token)).campaignScope, null);

  // Asking again only reminds them of the existing account.
  const before = ctx.repo.db.signupLinks.length;
  await ctx.auth.requestCompanySignup({ email: "hr@rakeez.sa", ip: "1.1.1.2" });
  assert.strictEqual(ctx.repo.db.signupLinks.length, before);
  assert.ok(ctx.emails.at(-1).text.includes("reem.hr"));
  assert.ok(!/#token=/.test(ctx.emails.at(-1).text));

  // Per-email limit: 3 requests per hour.
  await ctx.auth.requestCompanySignup({ email: "hr@rakeez.sa", ip: "1.1.1.3" });
  const sent = ctx.emails.length;
  await ctx.auth.requestCompanySignup({ email: "hr@rakeez.sa", ip: "1.1.1.4" });
  assert.strictEqual(ctx.emails.length, sent);
});

test("signup link HTTP routes: admin only to create, public register signs the user in", async () => {
  const ctx = setup();
  const { server, call } = await startServer(ctx);
  try {
    const denied = await call("POST", "/api/admin/company-portal-signup-links", { body: { campaignId: ctx.campaignA1._id } });
    assert.strictEqual(denied.status, 401);

    const created = await call("POST", "/api/admin/company-portal-signup-links", {
      admin: ADMIN_PASSWORD,
      body: { campaignId: ctx.campaignA1._id, role: "PROGRAM_MANAGER", campaignIds: [ctx.campaignA1._id] },
    });
    assert.strictEqual(created.status, 201);
    const token = tokenFromUrl(created.json.url);

    const listed = await call("GET", `/api/admin/company-portal-users?campaignId=${ctx.campaignA1._id}`, { admin: ADMIN_PASSWORD });
    assert.strictEqual(listed.json.signupLinks.length, 1);
    assert.ok(!listed.text.includes(token));

    const info = await call("POST", "/api/company-portal-auth/signup-link", { body: { token } });
    assert.strictEqual(info.status, 200);
    assert.strictEqual(info.json.companyName, "ركيز");

    const registered = await call("POST", "/api/company-portal-auth/register", {
      body: { token, name: "ريم", username: "reem.hr", email: "reem@rakeez.sa", password: "Rakeez-team-2026" },
    });
    assert.strictEqual(registered.status, 201);
    assert.ok(!registered.text.includes("Rakeez-team-2026"));
    const me = await call("GET", "/api/company-portal-account/me", { token: registered.json.token });
    assert.strictEqual(me.status, 200);
    assert.deepStrictEqual(me.json.programs.map((item) => item.id), [ctx.campaignA1._id]);

    const again = await call("POST", "/api/company-portal-auth/register", {
      body: { token, name: "x", username: "other.user", email: "o@rakeez.sa", password: "Rakeez-team-2026" },
    });
    assert.strictEqual(again.status, 400);

    const request = await call("POST", "/api/company-portal-auth/signup-request", { body: { email: "nobody@else.sa" } });
    assert.strictEqual(request.status, 200);
    assert.strictEqual(request.json.message, SIGNUP_REQUEST_MESSAGE);

    const revokeDenied = await call("DELETE", `/api/admin/company-portal-signup-links/${created.json.link.id}`);
    assert.strictEqual(revokeDenied.status, 401);
  } finally {
    server.close();
  }
});
