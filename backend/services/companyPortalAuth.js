const crypto = require("crypto");

// Company portal accounts: password hashing, one-time tokens, sessions and
// campaign-scoped access. Storage goes through a small repository so the
// rules can be tested without a database.

const SCRYPT_PARAMS = { N: 16384, r: 8, p: 1, keylen: 64 };
const PASSWORD_MIN_LENGTH = 10;
const PASSWORD_MAX_LENGTH = 128;
const SETUP_TOKEN_TTL_MS = 72 * 60 * 60 * 1000;
const RESET_TOKEN_TTL_MS = 60 * 60 * 1000;
const COMPANY_SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const COMPANY_SESSION_IDLE_MS = 2 * 60 * 60 * 1000;
const ADMIN_VIEW_TTL_MS = 30 * 60 * 1000;
const SIGNUP_LINK_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const EMAIL_SIGNUP_LINK_TTL_MS = 24 * 60 * 60 * 1000;
const FAILED_LOGIN_ALERT_THRESHOLD = 5;
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const USERNAME_PATTERN = /^[a-z0-9][a-z0-9._-]{2,39}$/;
const ROLES = ["COMPANY_ADMIN", "PROGRAM_MANAGER"];

const GENERIC_LOGIN_ERROR = "اسم المستخدم أو كلمة المرور غير صحيحة.";
const TOO_MANY_ATTEMPTS_ERROR = "محاولات كثيرة. حاول مرة أخرى بعد ١٥ دقيقة.";
const INVALID_LINK_ERROR = "الرابط غير صالح أو انتهت صلاحيته. اطلب رابطًا جديدًا.";
const INVALID_SIGNUP_LINK_ERROR =
  "رابط التسجيل غير صالح أو استُخدم من قبل أو انتهت صلاحيته. اطلب رابطًا جديدًا من فريق دربك.";
const SIGNUP_REQUEST_MESSAGE =
  "إذا كان هذا البريد مسجلًا لجهتكم في دربك فسيصلك خلال دقائق رابط لإنشاء الحساب. افحص البريد غير المرغوب أيضًا.";
const COMPANY_HAS_ACCOUNT_ERROR =
  "جهتكم لديها حساب في بوابة الجهات بالفعل. ادخل به، أو استخدم «نسيت كلمة المرور».";
const FORGOT_PASSWORD_MESSAGE =
  "إذا كان البريد مرتبطًا بحساب في بوابة الجهات فسيصلك رابط إعادة التعيين خلال دقائق.";

const httpError = (status, message, code = "") => {
  const error = new Error(message);
  error.status = status;
  if (code) error.code = code;
  return error;
};

const scrypt = (password, salt) =>
  new Promise((resolve, reject) => {
    crypto.scrypt(
      password,
      salt,
      SCRYPT_PARAMS.keylen,
      { N: SCRYPT_PARAMS.N, r: SCRYPT_PARAMS.r, p: SCRYPT_PARAMS.p, maxmem: 64 * 1024 * 1024 },
      (error, key) => (error ? reject(error) : resolve(key))
    );
  });

const hashPassword = async (password = "") => {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(String(password), salt);
  const { N, r, p } = SCRYPT_PARAMS;
  return `scrypt$${N}$${r}$${p}$${salt.toString("base64")}$${key.toString("base64")}`;
};

// Used when the username does not exist so a miss costs as much as a hit.
let dummyHashPromise = null;
const getDummyHash = () => {
  if (!dummyHashPromise) dummyHashPromise = hashPassword(crypto.randomBytes(18).toString("hex"));
  return dummyHashPromise;
};

const verifyPassword = async (password = "", storedHash = "") => {
  const parts = String(storedHash || "").split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;
  const [, N, r, p, saltB64, keyB64] = parts;
  const expected = Buffer.from(keyB64, "base64");
  const key = await new Promise((resolve, reject) => {
    crypto.scrypt(
      String(password),
      Buffer.from(saltB64, "base64"),
      expected.length,
      { N: Number(N), r: Number(r), p: Number(p), maxmem: 64 * 1024 * 1024 },
      (error, derived) => (error ? reject(error) : resolve(derived))
    );
  });
  return key.length === expected.length && crypto.timingSafeEqual(key, expected);
};

const createToken = () => crypto.randomBytes(32).toString("base64url");
const hashToken = (token = "") =>
  crypto.createHash("sha256").update(String(token)).digest("hex");
const isWellFormedToken = (token = "") => TOKEN_PATTERN.test(String(token || ""));

const normalizeUsername = (value = "") => String(value || "").trim().toLowerCase();
const normalizeEmail = (value = "") => String(value || "").trim().toLowerCase();
const isValidEmail = (value = "") => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) && value.length <= 160;

const validateUsername = (username = "") => {
  if (!USERNAME_PATTERN.test(username)) {
    return "اسم المستخدم من 3 إلى 40 حرفًا إنجليزيًا صغيرًا أو أرقامًا أو (. _ -).";
  }
  return "";
};

const validatePassword = (password = "", { username = "", email = "" } = {}) => {
  const value = String(password || "");
  if (value.length < PASSWORD_MIN_LENGTH) {
    return `كلمة المرور يجب ألا تقل عن ${PASSWORD_MIN_LENGTH} أحرف.`;
  }
  if (value.length > PASSWORD_MAX_LENGTH) return "كلمة المرور طويلة جدًا.";
  if (!/[A-Za-z؀-ۿ]/.test(value) || !/\d/.test(value)) {
    return "كلمة المرور يجب أن تحتوي على حروف وأرقام.";
  }
  const lower = value.toLowerCase();
  if (username && lower.includes(String(username).toLowerCase())) {
    return "كلمة المرور يجب ألا تحتوي على اسم المستخدم.";
  }
  const emailName = String(email || "").split("@")[0];
  if (emailName.length >= 4 && lower.includes(emailName.toLowerCase())) {
    return "كلمة المرور يجب ألا تحتوي على البريد الإلكتروني.";
  }
  return "";
};

// In-memory attempt limiter. Darbak's API runs as a single instance, so this
// is enough for V1; counts reset on restart.
const createAttemptLimiter = ({ max, windowMs, now = () => Date.now() }) => {
  const hits = new Map();
  const prune = (key) => {
    const current = now();
    const list = (hits.get(key) || []).filter((time) => current - time < windowMs);
    if (list.length) hits.set(key, list);
    else hits.delete(key);
    return list;
  };
  return {
    isLimited: (key) => prune(key).length >= max,
    hit: (key) => {
      const list = prune(key);
      list.push(now());
      hits.set(key, list);
    },
    reset: (key) => hits.delete(key),
  };
};

const toId = (value) => (value?.toString ? value.toString() : String(value || ""));

const sanitizeUser = (user = {}) => ({
  id: toId(user._id || user.id),
  companyId: toId(user.companyId),
  name: user.name || "",
  username: user.username || "",
  email: user.email || "",
  role: user.role || "PROGRAM_MANAGER",
  status: user.status || "invited",
  campaignIds: (user.campaignIds || []).map(toId),
  lastLoginAt: user.lastLoginAt || null,
  lastInvitationSentAt: user.lastInvitationSentAt || null,
  passwordChangedAt: user.passwordChangedAt || null,
  createdAt: user.createdAt || null,
});

const escapeHtml = (value = "") =>
  String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

const emailLayout = ({ title, lines = [], actionLabel = "", actionUrl = "", footer = "" }) => {
  const htmlLines = lines
    .filter(Boolean)
    .map((line) => `<p style="margin:0 0 10px;color:#334155">${escapeHtml(line)}</p>`)
    .join("");
  const button = actionUrl
    ? `<a href="${escapeHtml(actionUrl)}" style="display:inline-block;margin:8px 0 14px;background:#7ddbcd;color:#07100e;text-decoration:none;font-weight:700;border-radius:12px;padding:12px 20px">${escapeHtml(actionLabel)}</a>`
    : "";
  return {
    html: `<div dir="rtl" style="font-family:Arial,sans-serif;line-height:1.8;color:#111827;background:#f4f8f7;padding:24px"><div style="max-width:560px;margin:auto;background:#ffffff;border:1px solid #dbe7e3;border-radius:18px;padding:26px"><p style="margin:0 0 6px;color:#0f766e;font-weight:700">دربك · بوابة الجهات</p><h2 style="margin:0 0 14px;color:#0c1f1b">${escapeHtml(title)}</h2>${htmlLines}${button}${footer ? `<p style="margin:12px 0 0;color:#64748b;font-size:13px">${escapeHtml(footer)}</p>` : ""}</div></div>`,
    text: [title, "", ...lines.filter(Boolean), actionUrl ? `\n${actionLabel}: ${actionUrl}` : "", footer ? `\n${footer}` : ""]
      .filter((line) => line !== undefined)
      .join("\n"),
  };
};

const buildInvitationEmail = ({ name = "", username = "", companyName = "", programTitles = [], url = "" }) => {
  const programs = programTitles.filter(Boolean).slice(0, 6);
  const body = emailLayout({
    title: `دعوة لبوابة ${companyName || "الجهة"} في دربك`,
    lines: [
      name ? `مرحبًا ${name}،` : "مرحبًا،",
      `تمت إضافتك مسؤولًا عن طلبات التقديم الخاصة بـ ${companyName || "جهتكم"} في دربك.`,
      programs.length ? `البرامج: ${programs.join("، ")}` : "",
      `اسم المستخدم: ${username}`,
      "اضغط الزر لتعيين كلمة المرور وتفعيل الحساب. الرابط صالح لمدة 72 ساعة ولمرة واحدة.",
    ],
    actionLabel: "تعيين كلمة المرور",
    actionUrl: url,
    footer: "إذا لم تتوقع هذه الدعوة يمكنك تجاهل الرسالة.",
  });
  return { subject: `دعوة بوابة الجهات - ${companyName || "دربك"}`, ...body };
};

const buildResetEmail = ({ name = "", username = "", companyName = "", url = "" }) => {
  const body = emailLayout({
    title: "إعادة تعيين كلمة المرور",
    lines: [
      name ? `مرحبًا ${name}،` : "مرحبًا،",
      `وصلنا طلب لإعادة تعيين كلمة مرور حسابك في بوابة ${companyName || "الجهات"} على دربك.`,
      `اسم المستخدم: ${username}`,
      "الرابط صالح لمدة ساعة واحدة ولمرة واحدة.",
    ],
    actionLabel: "تعيين كلمة مرور جديدة",
    actionUrl: url,
    footer: "إذا لم تطلب ذلك فتجاهل الرسالة، ولن تتغير كلمة المرور.",
  });
  return { subject: "إعادة تعيين كلمة مرور بوابة الجهات", ...body };
};

const buildPasswordChangedEmail = ({ name = "", username = "", companyName = "", loginUrl = "" }) => {
  const body = emailLayout({
    title: "تم تغيير كلمة المرور",
    lines: [
      name ? `مرحبًا ${name}،` : "مرحبًا،",
      `تم تعيين كلمة مرور جديدة لحساب ${username} في بوابة ${companyName || "الجهات"} على دربك، وتم إنهاء الجلسات السابقة.`,
      "إذا لم تقم بهذا التغيير فتواصل مع فريق دربك فورًا.",
    ],
    actionLabel: "الدخول إلى البوابة",
    actionUrl: loginUrl,
  });
  return { subject: "تم تغيير كلمة مرور بوابة الجهات", ...body };
};

const buildAccountCreatedEmail = ({ name = "", username = "", companyName = "", loginUrl = "" }) => {
  const body = emailLayout({
    title: `تم إنشاء حسابك في بوابة ${companyName || "الجهات"}`,
    lines: [
      name ? `مرحبًا ${name}،` : "مرحبًا،",
      `تم إنشاء حسابك لإدارة طلبات التقديم الخاصة بـ ${companyName || "جهتكم"} في دربك.`,
      `اسم المستخدم: ${username}`,
      "احتفظ باسم المستخدم وكلمة المرور، وادخل من الزر أدناه في أي وقت.",
    ],
    actionLabel: "الدخول إلى البوابة",
    actionUrl: loginUrl,
    footer: "إذا لم تنشئ هذا الحساب فتواصل مع فريق دربك فورًا.",
  });
  return { subject: `تم إنشاء حسابك في بوابة الجهات - ${companyName || "دربك"}`, ...body };
};

const buildSignupLinkEmail = ({ companyName = "", url = "" }) => {
  const body = emailLayout({
    title: `إنشاء حساب ${companyName || "جهتكم"} في بوابة الجهات`,
    lines: [
      "مرحبًا،",
      `وصلنا طلب لإنشاء حساب ${companyName || "جهتكم"} في بوابة الجهات على دربك، لمتابعة المتقدمين على برامجكم.`,
      "اضغط الزر واختر اسم المستخدم وكلمة المرور. الرابط صالح لمدة 24 ساعة ولمرة واحدة.",
    ],
    actionLabel: "إنشاء الحساب",
    actionUrl: url,
    footer: "إذا لم تطلب ذلك فتجاهل الرسالة، ولن يُنشأ أي حساب.",
  });
  return { subject: `إنشاء حساب بوابة الجهات - ${companyName || "دربك"}`, ...body };
};

const buildAccountExistsEmail = ({ companyName = "", username = "", loginUrl = "" }) => {
  const body = emailLayout({
    title: `${companyName || "جهتكم"} لديها حساب بالفعل`,
    lines: [
      "مرحبًا،",
      `وصلنا طلب لإنشاء حساب ${companyName || "جهتكم"} في بوابة الجهات، لكن الجهة لديها حساب بالفعل${username ? ` باسم المستخدم ${username}` : ""}.`,
      "ادخل بهذا الحساب، وإذا نسيت كلمة المرور فاضغط «نسيت كلمة المرور» في صفحة الدخول.",
    ],
    actionLabel: "صفحة الدخول",
    actionUrl: loginUrl,
    footer: "إذا لم تطلب ذلك فتجاهل الرسالة.",
  });
  return { subject: `حساب بوابة الجهات - ${companyName || "دربك"}`, ...body };
};

const sanitizeSignupLink = (link = {}) => ({
  id: toId(link._id || link.id),
  role: link.role || "PROGRAM_MANAGER",
  campaignIds: (link.campaignIds || []).map(toId),
  expiresAt: link.expiresAt || null,
  createdAt: link.createdAt || null,
});

const createCompanyPortalAuth = ({
  repo,
  sendEmail = async () => ({ emailStatus: "not_configured" }),
  frontendUrl = "https://darbak.space",
  now = () => new Date(),
  loginIpLimiter = createAttemptLimiter({ max: 30, windowMs: 15 * 60 * 1000 }),
  loginUserLimiter = createAttemptLimiter({ max: 8, windowMs: 15 * 60 * 1000 }),
  forgotIpLimiter = createAttemptLimiter({ max: 10, windowMs: 60 * 60 * 1000 }),
  forgotEmailLimiter = createAttemptLimiter({ max: 3, windowMs: 60 * 60 * 1000 }),
  signupIpLimiter = createAttemptLimiter({ max: 20, windowMs: 60 * 60 * 1000 }),
  signupRequestIpLimiter = createAttemptLimiter({ max: 10, windowMs: 60 * 60 * 1000 }),
  signupRequestEmailLimiter = createAttemptLimiter({ max: 3, windowMs: 60 * 60 * 1000 }),
  // Companies whose email on file (company contact or a program's
  // notification email) is exactly this address.
  findCompaniesForEmail = async () => [],
} = {}) => {
  const base = String(frontendUrl || "").replace(/\/$/, "");
  const audit = (entry) =>
    Promise.resolve(repo.audit(entry)).catch((error) =>
      console.error("❌ Company portal audit error:", error.message)
    );

  const companyName = async (companyId) => {
    const company = await repo.findCompany(companyId);
    return company?.nameAr || company?.name || "";
  };

  const programTitlesFor = async (user) => {
    const campaigns = await repo.listCompanyCampaigns(user.companyId);
    const allowed = user.role === "COMPANY_ADMIN"
      ? campaigns
      : campaigns.filter((item) => (user.campaignIds || []).map(toId).includes(toId(item._id)));
    return allowed.map((item) => item.opportunityTitle);
  };

  const deliver = async (user, message) => {
    try {
      const result = await sendEmail({ recipient: user.email, ...message });
      return result?.emailStatus || "sent";
    } catch (error) {
      console.error("❌ Company portal email error:", error.message);
      return "failed";
    }
  };

  const sendInvitation = async (user, { actor = "admin" } = {}) => {
    const token = createToken();
    const current = now();
    const updated = await repo.updateUser(user._id, {
      $set: {
        setupTokenHash: hashToken(token),
        setupTokenExpiresAt: new Date(current.getTime() + SETUP_TOKEN_TTL_MS),
        lastInvitationSentAt: current,
      },
    });
    const emailStatus = await deliver(updated || user, buildInvitationEmail({
      name: user.name,
      username: user.username,
      companyName: await companyName(user.companyId),
      programTitles: await programTitlesFor(user),
      url: `${base}/company-portal/set-password#token=${token}`,
    }));
    audit({ action: "invitation_sent", actorType: actor === "system" ? "system" : "admin", companyId: toId(user.companyId), targetUserId: toId(user._id), detail: { emailStatus } });
    return emailStatus;
  };

  const assertCampaignsBelongToCompany = async (companyId, campaignIds = []) => {
    const ids = Array.from(new Set((campaignIds || []).map(toId).filter(Boolean)));
    if (!ids.length) return [];
    const campaigns = await repo.listCompanyCampaigns(companyId);
    const allowed = new Set(campaigns.map((item) => toId(item._id)));
    if (ids.some((id) => !allowed.has(id))) {
      throw httpError(400, "أحد البرامج المحددة لا يتبع هذه الجهة.");
    }
    return ids;
  };

  // One portal account per company.
  const assertCompanyHasNoAccount = async (companyId) => {
    if (await repo.countUsersForCompany(companyId)) {
      throw httpError(409, COMPANY_HAS_ACCOUNT_ERROR, "company_has_account");
    }
  };

  const createUser = async ({ companyId, name, username, email, role, campaignIds } = {}) => {
    const company = companyId ? await repo.findCompany(companyId) : null;
    if (!company) throw httpError(404, "الجهة غير موجودة.");
    const cleanName = String(name || "").trim().replace(/\s+/g, " ").slice(0, 120);
    const cleanUsername = normalizeUsername(username);
    const cleanEmail = normalizeEmail(email);
    const cleanRole = ROLES.includes(role) ? role : "PROGRAM_MANAGER";
    if (!cleanName) throw httpError(400, "اسم المسؤول مطلوب.");
    const usernameError = validateUsername(cleanUsername);
    if (usernameError) throw httpError(400, usernameError);
    if (!isValidEmail(cleanEmail)) throw httpError(400, "البريد الإلكتروني غير صحيح.");
    const ids = await assertCampaignsBelongToCompany(company._id, campaignIds);
    if (cleanRole === "PROGRAM_MANAGER" && !ids.length) {
      throw httpError(400, "اختر برنامجًا واحدًا على الأقل لمسؤول البرنامج.");
    }
    await assertCompanyHasNoAccount(company._id);
    if (await repo.findUserByUsername(cleanUsername)) {
      throw httpError(409, "اسم المستخدم مستخدم مسبقًا.", "username_taken");
    }
    let user;
    try {
      user = await repo.insertUser({
        companyId: company._id,
        name: cleanName,
        username: cleanUsername,
        email: cleanEmail,
        role: cleanRole,
        status: "invited",
        campaignIds: ids,
        passwordHash: "",
      });
    } catch (error) {
      if (error?.code === 11000) throw httpError(409, "اسم المستخدم مستخدم مسبقًا.", "username_taken");
      throw error;
    }
    audit({ action: "account_created", actorType: "admin", companyId: toId(company._id), targetUserId: toId(user._id), detail: { role: cleanRole } });
    const emailStatus = await sendInvitation(user);
    return { user: sanitizeUser(await repo.findUserById(user._id)), emailStatus };
  };

  const resendInvitation = async (userId) => {
    const user = await repo.findUserById(userId);
    if (!user) throw httpError(404, "الحساب غير موجود.");
    if (user.status !== "invited") {
      throw httpError(409, "الحساب مفعّل أو معطّل. استخدم رابط إعادة التعيين للحسابات المفعّلة.");
    }
    return { emailStatus: await sendInvitation(user) };
  };

  const issueReset = async (user, { actorType = "anonymous" } = {}) => {
    const token = createToken();
    await repo.updateUser(user._id, {
      $set: {
        resetTokenHash: hashToken(token),
        resetTokenExpiresAt: new Date(now().getTime() + RESET_TOKEN_TTL_MS),
      },
    });
    const emailStatus = await deliver(user, buildResetEmail({
      name: user.name,
      username: user.username,
      companyName: await companyName(user.companyId),
      url: `${base}/company-portal/reset-password#token=${token}`,
    }));
    audit({ action: "password_reset_requested", actorType, companyId: toId(user.companyId), targetUserId: toId(user._id), detail: { emailStatus } });
    return emailStatus;
  };

  const sendResetLinkByAdmin = async (userId) => {
    const user = await repo.findUserById(userId);
    if (!user) throw httpError(404, "الحساب غير موجود.");
    if (user.status !== "active") {
      throw httpError(409, "رابط إعادة التعيين متاح للحسابات المفعّلة فقط. أعد إرسال الدعوة بدلًا منه.");
    }
    return { emailStatus: await issueReset(user, { actorType: "admin" }) };
  };

  const revokeUserSessions = (userId) => repo.revokeUserSessions(userId, now());

  const updateUserByAdmin = async (userId, { status, role, campaignIds, name } = {}) => {
    const user = await repo.findUserById(userId);
    if (!user) throw httpError(404, "الحساب غير موجود.");
    const set = {};
    if (typeof name === "string" && name.trim()) set.name = name.trim().replace(/\s+/g, " ").slice(0, 120);
    if (role !== undefined) {
      if (!ROLES.includes(role)) throw httpError(400, "الدور غير صحيح.");
      set.role = role;
    }
    if (campaignIds !== undefined) {
      set.campaignIds = await assertCampaignsBelongToCompany(user.companyId, campaignIds);
    }
    const nextRole = set.role || user.role;
    const nextCampaigns = set.campaignIds || (user.campaignIds || []).map(toId);
    if (nextRole === "PROGRAM_MANAGER" && !nextCampaigns.length) {
      throw httpError(400, "اختر برنامجًا واحدًا على الأقل لمسؤول البرنامج.");
    }
    if (status !== undefined) {
      if (status === "disabled") set.status = "disabled";
      else if (status === "active") set.status = user.passwordHash ? "active" : "invited";
      else throw httpError(400, "حالة الحساب غير صحيحة.");
    }
    const updated = await repo.updateUser(user._id, { $set: set });
    if (set.status === "disabled" || set.role || set.campaignIds) await revokeUserSessions(user._id);
    audit({
      action: set.status === "disabled" ? "account_disabled" : set.status ? "account_reactivated" : "account_updated",
      actorType: "admin",
      companyId: toId(user.companyId),
      targetUserId: toId(user._id),
      detail: { fields: Object.keys(set) },
    });
    return { user: sanitizeUser(updated) };
  };

  const listUsersForCompany = async (companyId) =>
    (await repo.listUsersForCompany(companyId)).map(sanitizeUser);

  const createSession = async ({ kind, userId = null, companyId, campaignIds = [], ttlMs, idleMs, userAgent = "" }) => {
    const token = createToken();
    const current = now();
    const expiresAt = new Date(current.getTime() + ttlMs);
    await repo.insertSession({
      tokenHash: hashToken(token),
      kind,
      userId,
      companyId,
      campaignIds,
      expiresAt,
      idleExpiresAt: new Date(current.getTime() + Math.min(idleMs, ttlMs)),
      revokedAt: null,
      userAgent: String(userAgent || "").slice(0, 240),
      createdAt: current,
    });
    return { token, expiresAt };
  };

  const login = async ({ username, password, ip = "", userAgent = "" } = {}) => {
    const cleanUsername = normalizeUsername(username).slice(0, 60);
    const ipKey = `ip:${ip || "unknown"}`;
    const userKey = `user:${cleanUsername}`;
    if (loginIpLimiter.isLimited(ipKey) || loginUserLimiter.isLimited(userKey)) {
      throw httpError(429, TOO_MANY_ATTEMPTS_ERROR, "rate_limited");
    }
    const user = cleanUsername && typeof password === "string" && password.length <= PASSWORD_MAX_LENGTH
      ? await repo.findUserByUsername(cleanUsername, { withPassword: true })
      : null;
    const passwordOk = user?.passwordHash
      ? await verifyPassword(password, user.passwordHash)
      : (await verifyPassword(String(password || ""), await getDummyHash()), false);
    if (!user || !passwordOk || user.status !== "active") {
      loginIpLimiter.hit(ipKey);
      loginUserLimiter.hit(userKey);
      if (user) {
        const updated = await repo.updateUser(user._id, {
          $inc: { failedLoginCount: 1 },
          $set: { lastFailedLoginAt: now() },
        });
        const count = Number(updated?.failedLoginCount || 0);
        if (count === FAILED_LOGIN_ALERT_THRESHOLD || (count > FAILED_LOGIN_ALERT_THRESHOLD && count % 10 === 0)) {
          audit({ action: "failed_login_threshold", actorType: "anonymous", companyId: toId(user.companyId), targetUserId: toId(user._id), ip, detail: { failedLoginCount: count } });
        }
      }
      throw httpError(401, GENERIC_LOGIN_ERROR, "invalid_login");
    }
    loginUserLimiter.reset(userKey);
    await repo.updateUser(user._id, { $set: { failedLoginCount: 0, lastLoginAt: now() } });
    const session = await createSession({
      kind: "company",
      userId: user._id,
      companyId: user.companyId,
      ttlMs: COMPANY_SESSION_TTL_MS,
      idleMs: COMPANY_SESSION_IDLE_MS,
      userAgent,
    });
    audit({ action: "login", actorType: "company_user", actorId: toId(user._id), companyId: toId(user.companyId), ip });
    return { ...session, user: sanitizeUser(user) };
  };

  const logout = async (token = "") => {
    if (!isWellFormedToken(token)) return;
    await repo.revokeSessionByHash(hashToken(token), now());
  };

  const requestPasswordReset = async ({ email, ip = "" } = {}) => {
    const cleanEmail = normalizeEmail(email).slice(0, 160);
    const response = { success: true, message: FORGOT_PASSWORD_MESSAGE };
    if (!isValidEmail(cleanEmail)) return response;
    const ipKey = `ip:${ip || "unknown"}`;
    const emailKey = `email:${cleanEmail}`;
    if (forgotIpLimiter.isLimited(ipKey) || forgotEmailLimiter.isLimited(emailKey)) return response;
    forgotIpLimiter.hit(ipKey);
    forgotEmailLimiter.hit(emailKey);
    const users = (await repo.findUsersByEmail(cleanEmail)).filter((user) => user.status === "active");
    for (const user of users) {
      await issueReset(user);
    }
    return response;
  };

  const setPasswordWithToken = async ({ token, password, kind }) => {
    if (!isWellFormedToken(token)) throw httpError(400, INVALID_LINK_ERROR, "invalid_token");
    const field = kind === "setup" ? "setupTokenHash" : "resetTokenHash";
    const expiresField = kind === "setup" ? "setupTokenExpiresAt" : "resetTokenExpiresAt";
    const requiredStatus = kind === "setup" ? "invited" : "active";
    const tokenHash = hashToken(token);
    const user = await repo.findUserByTokenHash(field, tokenHash);
    const current = now();
    if (!user || user.status !== requiredStatus || !user[expiresField] || new Date(user[expiresField]) <= current) {
      throw httpError(400, INVALID_LINK_ERROR, "invalid_token");
    }
    const passwordError = validatePassword(password, { username: user.username, email: user.email });
    if (passwordError) throw httpError(400, passwordError, "weak_password");
    const passwordHash = await hashPassword(password);
    // Consuming the token and setting the password is one conditional write,
    // so a token can be used only once even under concurrent requests.
    const updated = await repo.consumeToken({
      userId: user._id,
      field,
      tokenHash,
      expiresField,
      notExpiredAfter: current,
      requiredStatus,
      set: {
        passwordHash,
        passwordChangedAt: current,
        status: "active",
        failedLoginCount: 0,
      },
    });
    if (!updated) throw httpError(400, INVALID_LINK_ERROR, "invalid_token");
    await revokeUserSessions(user._id);
    loginUserLimiter.reset(`user:${user.username}`);
    audit({
      action: kind === "setup" ? "account_setup_completed" : "password_reset_completed",
      actorType: "company_user",
      actorId: toId(user._id),
      companyId: toId(user.companyId),
    });
    const emailStatus = await deliver(user, buildPasswordChangedEmail({
      name: user.name,
      username: user.username,
      companyName: await companyName(user.companyId),
      loginUrl: `${base}/company-portal/login`,
    }));
    return { success: true, username: user.username, emailStatus };
  };

  const authenticate = async (token = "") => {
    if (!isWellFormedToken(token)) return null;
    const session = await repo.findSessionByHash(hashToken(token));
    const current = now();
    if (!session || session.revokedAt) return null;
    if (new Date(session.expiresAt) <= current || new Date(session.idleExpiresAt) <= current) return null;
    let user = null;
    if (session.kind === "company") {
      user = await repo.findUserById(session.userId);
      if (!user || user.status !== "active") return null;
      if (toId(user.companyId) !== toId(session.companyId)) return null;
      if (user.passwordChangedAt && new Date(user.passwordChangedAt) > new Date(session.createdAt)) return null;
      const idleExpiresAt = new Date(Math.min(
        current.getTime() + COMPANY_SESSION_IDLE_MS,
        new Date(session.expiresAt).getTime()
      ));
      if (idleExpiresAt.getTime() - new Date(session.idleExpiresAt).getTime() > 5 * 60 * 1000) {
        await repo.updateSession(session._id, { $set: { idleExpiresAt } });
      }
    } else if (session.kind !== "admin_view") {
      return null;
    }
    return {
      kind: session.kind,
      sessionId: toId(session._id),
      companyId: toId(session.companyId),
      user: user ? sanitizeUser(user) : null,
      // null means every program of the company.
      campaignScope:
        session.kind === "admin_view"
          ? (session.campaignIds || []).map(toId)
          : user.role === "COMPANY_ADMIN"
            ? null
            : (user.campaignIds || []).map(toId),
      actor: session.kind === "admin_view"
        ? { type: "admin", id: "admin" }
        : { type: "company_user", id: toId(user._id) },
      expiresAt: session.expiresAt,
    };
  };

  const listAccessibleCampaigns = async (context) => {
    if (!context?.companyId) return [];
    const campaigns = await repo.listCompanyCampaigns(context.companyId);
    if (!context.campaignScope) return campaigns;
    const scope = new Set(context.campaignScope);
    return campaigns.filter((campaign) => scope.has(toId(campaign._id)));
  };

  // Returns the campaign only when it belongs to the session's company and is
  // inside its scope. Anything else is reported as not found.
  const getAccessibleCampaign = async (context, campaignId = "") => {
    const id = toId(campaignId);
    if (!context?.companyId || !/^[a-f0-9]{24}$/i.test(id)) return null;
    if (context.campaignScope && !context.campaignScope.includes(id)) return null;
    const campaign = await repo.findCampaign(id);
    if (!campaign || campaign.status === "archived") return null;
    if (toId(campaign.companyId) !== context.companyId) return null;
    return campaign;
  };

  // ---- Self sign-up through a one-time link from Darbak's admin ----
  const createSignupLink = async ({ companyId, role, campaignIds } = {}) => {
    const company = companyId ? await repo.findCompany(companyId) : null;
    if (!company) throw httpError(404, "الجهة غير موجودة.");
    const cleanRole = ROLES.includes(role) ? role : "PROGRAM_MANAGER";
    const ids = await assertCampaignsBelongToCompany(company._id, campaignIds);
    if (cleanRole === "PROGRAM_MANAGER" && !ids.length) {
      throw httpError(400, "اختر برنامجًا واحدًا على الأقل لمسؤول البرنامج.");
    }
    await assertCompanyHasNoAccount(company._id);
    const token = createToken();
    const current = now();
    const link = await repo.insertSignupLink({
      tokenHash: hashToken(token),
      companyId: company._id,
      email: "",
      role: cleanRole,
      campaignIds: cleanRole === "COMPANY_ADMIN" ? [] : ids,
      expiresAt: new Date(current.getTime() + SIGNUP_LINK_TTL_MS),
      usedAt: null,
      usedByUserId: null,
      revokedAt: null,
      createdBy: "admin",
    });
    audit({ action: "signup_link_created", actorType: "admin", companyId: toId(company._id), detail: { role: cleanRole, linkId: toId(link._id) } });
    return {
      url: `${base}/company-portal/register#token=${token}`,
      link: sanitizeSignupLink(link),
    };
  };

  const listSignupLinks = async (companyId) =>
    (await repo.listOpenSignupLinks(companyId, now())).map(sanitizeSignupLink);

  const revokeSignupLink = async (linkId) => {
    const link = await repo.revokeSignupLink(linkId, now());
    if (!link) throw httpError(404, "الرابط غير موجود أو استُخدم من قبل.");
    audit({ action: "signup_link_revoked", actorType: "admin", companyId: toId(link.companyId), detail: { linkId: toId(link._id) } });
    return { success: true };
  };

  const findOpenSignupLink = async (token = "") => {
    if (!isWellFormedToken(token)) return null;
    const link = await repo.findSignupLinkByHash(hashToken(token));
    if (!link || link.usedAt || link.revokedAt || new Date(link.expiresAt) <= now()) return null;
    return link;
  };

  const describeSignupLink = async (token = "") => {
    const link = await findOpenSignupLink(token);
    const company = link ? await repo.findCompany(link.companyId) : null;
    if (!company) throw httpError(400, INVALID_SIGNUP_LINK_ERROR, "invalid_token");
    const titles = await programTitlesFor({ companyId: link.companyId, role: link.role, campaignIds: link.campaignIds });
    return {
      email: link.email || "",
      companyName: company.nameAr || company.name || "",
      companyLogoUrl: company.logoUrl || "",
      programTitles: titles,
      role: link.role,
      expiresAt: link.expiresAt,
    };
  };

  const registerWithSignupLink = async ({ token, name, username, email, password, ip = "", userAgent = "" } = {}) => {
    const ipKey = `ip:${ip || "unknown"}`;
    if (signupIpLimiter.isLimited(ipKey)) throw httpError(429, TOO_MANY_ATTEMPTS_ERROR, "rate_limited");
    signupIpLimiter.hit(ipKey);
    const link = await findOpenSignupLink(token);
    if (!link) throw httpError(400, INVALID_SIGNUP_LINK_ERROR, "invalid_token");

    const cleanName = String(name || "").trim().replace(/\s+/g, " ").slice(0, 120);
    const cleanUsername = normalizeUsername(username);
    // A link sent to the company's email on file fixes the account email.
    const cleanEmail = link.email || normalizeEmail(email);
    if (!cleanName) throw httpError(400, "الاسم مطلوب.");
    const usernameError = validateUsername(cleanUsername);
    if (usernameError) throw httpError(400, usernameError);
    if (!isValidEmail(cleanEmail)) throw httpError(400, "البريد الإلكتروني غير صحيح.");
    const passwordError = validatePassword(password, { username: cleanUsername, email: cleanEmail });
    if (passwordError) throw httpError(400, passwordError, "weak_password");
    await assertCompanyHasNoAccount(link.companyId);
    if (await repo.findUserByUsername(cleanUsername)) {
      throw httpError(409, "اسم المستخدم مستخدم مسبقًا. اختر اسمًا آخر.", "username_taken");
    }
    // Programs archived since the link was made are dropped, not trusted.
    const campaigns = await repo.listCompanyCampaigns(link.companyId);
    const live = new Set(campaigns.map((item) => toId(item._id)));
    const campaignIds = (link.campaignIds || []).map(toId).filter((id) => live.has(id));
    if (link.role === "PROGRAM_MANAGER" && !campaignIds.length) {
      throw httpError(400, INVALID_SIGNUP_LINK_ERROR, "invalid_token");
    }
    const passwordHash = await hashPassword(password);
    const current = now();
    // Claiming the link is one conditional write, so it creates one account
    // even if the form is sent twice at the same time.
    const claimed = await repo.claimSignupLink({ id: link._id, tokenHash: link.tokenHash, at: current });
    if (!claimed) throw httpError(400, INVALID_SIGNUP_LINK_ERROR, "invalid_token");
    let user;
    try {
      user = await repo.insertUser({
        companyId: link.companyId,
        name: cleanName,
        username: cleanUsername,
        email: cleanEmail,
        role: link.role,
        status: "active",
        campaignIds,
        passwordHash,
        passwordChangedAt: new Date(current.getTime() - 1000),
        createdBy: "self_signup",
      });
    } catch (error) {
      await repo.releaseSignupLink(link._id);
      if (error?.code === 11000) throw httpError(409, "اسم المستخدم مستخدم مسبقًا. اختر اسمًا آخر.", "username_taken");
      throw error;
    }
    await repo.setSignupLinkUser(link._id, user._id);
    audit({ action: "account_self_registered", actorType: "company_user", actorId: toId(user._id), companyId: toId(link.companyId), targetUserId: toId(user._id), ip, detail: { role: link.role, linkId: toId(link._id) } });
    await repo.updateUser(user._id, { $set: { lastLoginAt: current } });
    const session = await createSession({
      kind: "company",
      userId: user._id,
      companyId: link.companyId,
      ttlMs: COMPANY_SESSION_TTL_MS,
      idleMs: COMPANY_SESSION_IDLE_MS,
      userAgent,
    });
    const emailStatus = await deliver(user, buildAccountCreatedEmail({
      name: cleanName,
      username: cleanUsername,
      companyName: await companyName(link.companyId),
      loginUrl: `${base}/company-portal/login`,
    }));
    return { ...session, user: sanitizeUser(user), emailStatus };
  };

  // The company asks for an account with its email on file. The answer is
  // always the same; only that inbox receives the sign-up link.
  const requestCompanySignup = async ({ email, ip = "" } = {}) => {
    const cleanEmail = normalizeEmail(email).slice(0, 160);
    const response = { success: true, message: SIGNUP_REQUEST_MESSAGE };
    if (!isValidEmail(cleanEmail)) return response;
    const ipKey = `ip:${ip || "unknown"}`;
    const emailKey = `email:${cleanEmail}`;
    if (signupRequestIpLimiter.isLimited(ipKey) || signupRequestEmailLimiter.isLimited(emailKey)) return response;
    signupRequestIpLimiter.hit(ipKey);
    signupRequestEmailLimiter.hit(emailKey);
    const companies = await findCompaniesForEmail(cleanEmail);
    const seen = new Set();
    for (const company of (companies || []).slice(0, 5)) {
      const companyId = toId(company?._id);
      if (!companyId || seen.has(companyId)) continue;
      seen.add(companyId);
      const name = company.nameAr || company.name || "";
      const existing = await repo.listUsersForCompany(company._id);
      if (existing.length) {
        const emailStatus = await deliver({ email: cleanEmail }, buildAccountExistsEmail({
          companyName: name,
          username: existing[0].username,
          loginUrl: `${base}/company-portal/login`,
        }));
        audit({ action: "signup_requested_account_exists", actorType: "anonymous", companyId, ip, detail: { emailStatus } });
        continue;
      }
      const token = createToken();
      await repo.insertSignupLink({
        tokenHash: hashToken(token),
        companyId: company._id,
        email: cleanEmail,
        role: "COMPANY_ADMIN",
        campaignIds: [],
        expiresAt: new Date(now().getTime() + EMAIL_SIGNUP_LINK_TTL_MS),
        usedAt: null,
        usedByUserId: null,
        revokedAt: null,
        createdBy: "email_verification",
      });
      const emailStatus = await deliver({ email: cleanEmail }, buildSignupLinkEmail({
        companyName: name,
        url: `${base}/company-portal/register#token=${token}`,
      }));
      audit({ action: "signup_link_emailed", actorType: "anonymous", companyId, ip, detail: { emailStatus } });
    }
    return response;
  };

  const createAdminViewSession = async ({ campaign, userAgent = "", ip = "" }) => {
    if (!campaign?.companyId) throw httpError(409, "البرنامج غير مرتبط بجهة بعد.");
    const session = await createSession({
      kind: "admin_view",
      companyId: campaign.companyId,
      campaignIds: [campaign._id],
      ttlMs: ADMIN_VIEW_TTL_MS,
      idleMs: ADMIN_VIEW_TTL_MS,
      userAgent,
    });
    audit({ action: "admin_view_opened", actorType: "admin", actorId: "admin", companyId: toId(campaign.companyId), campaignId: toId(campaign._id), ip });
    return session;
  };

  return {
    createUser,
    resendInvitation,
    sendResetLinkByAdmin,
    updateUserByAdmin,
    listUsersForCompany,
    login,
    logout,
    requestPasswordReset,
    completeSetup: ({ token, password }) => setPasswordWithToken({ token, password, kind: "setup" }),
    completeReset: ({ token, password }) => setPasswordWithToken({ token, password, kind: "reset" }),
    authenticate,
    listAccessibleCampaigns,
    getAccessibleCampaign,
    createAdminViewSession,
    createSignupLink,
    requestCompanySignup,
    listSignupLinks,
    revokeSignupLink,
    describeSignupLink,
    registerWithSignupLink,
    audit,
  };
};

module.exports = {
  createCompanyPortalAuth,
  createAttemptLimiter,
  hashPassword,
  verifyPassword,
  hashToken,
  createToken,
  validatePassword,
  validateUsername,
  sanitizeUser,
  buildInvitationEmail,
  buildResetEmail,
  buildPasswordChangedEmail,
  buildAccountCreatedEmail,
  buildSignupLinkEmail,
  GENERIC_LOGIN_ERROR,
  SIGNUP_REQUEST_MESSAGE,
  COMPANY_HAS_ACCOUNT_ERROR,
  INVALID_SIGNUP_LINK_ERROR,
  SIGNUP_LINK_TTL_MS,
  FORGOT_PASSWORD_MESSAGE,
  INVALID_LINK_ERROR,
  ADMIN_VIEW_TTL_MS,
  SETUP_TOKEN_TTL_MS,
  RESET_TOKEN_TTL_MS,
};
