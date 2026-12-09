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
} = require("../services/companyPortalAuth");
const { createCompanyPortalAccountRouter } = require("../services/companyPortalAccountRoutes");

const oid = () => crypto.randomBytes(12).toString("hex");
const clone = (value) => (value ? JSON.parse(JSON.stringify(value)) : value);

// In-memory stand-in for the Mongo repository.
const createMemoryRepo = () => {
  const db = { companies: [], campaigns: [], users: [], sessions: [], audit: [] };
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
  });
  const companyA = { _id: oid(), name: "ركيز", nameAr: "ركيز" };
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
