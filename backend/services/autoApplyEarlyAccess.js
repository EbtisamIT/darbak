// Early-access interest for the public «سلّمها لدربك» launch.
// This module never grants sending: pilot access stays on AUTO_APPLY_PILOT_USER_IDS.

const MODES = ["AUTO", "REVIEW_FIRST", "UNDECIDED"];
const STATUSES = ["NEW", "PILOT_APPROVED", "DECLINED", "TRIAL_COMPLETED"];
const PLACEMENTS = ["navbar", "homepage", "where_to_train", "opportunity", "my_applications", "landing", "direct"];
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const clean = (value, max) => String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);

function validateEarlyAccess(input = {}, account = null) {
  const email = clean(input.email || account?.contact, 160).toLowerCase();
  if (!EMAIL_PATTERN.test(email)) {
    throw Object.assign(new Error("اكتب بريدًا إلكترونيًا صحيحًا."), { status: 400 });
  }
  const preferredMode = MODES.includes(input.preferredMode) ? input.preferredMode : "UNDECIDED";
  const sourcePlacement = PLACEMENTS.includes(input.sourcePlacement) ? input.sourcePlacement : "direct";
  return {
    userId: account?._id || null,
    name: clean(input.name || account?.firstName, 80),
    email,
    major: clean(input.major || account?.preferredMajor, 120),
    city: clean(input.city || account?.preferredCity, 80),
    preferredMode,
    sourcePlacement,
  };
}

// One request per email. A repeat keeps the original status and source,
// and only refreshes the student's answers so we never lose their latest choice.
async function submitEarlyAccess({ Model, input, account }) {
  const data = validateEarlyAccess(input, account);
  const existing = await Model.findOne({ email: data.email });
  if (existing) {
    const updates = { preferredMode: data.preferredMode };
    if (data.major) updates.major = data.major;
    if (data.city) updates.city = data.city;
    if (data.name) updates.name = data.name;
    if (data.userId && !existing.userId) updates.userId = data.userId;
    await Model.updateOne({ _id: existing._id }, { $set: updates });
    return { duplicate: true, status: existing.status };
  }
  try {
    const created = await Model.create({ ...data, status: "NEW" });
    return { duplicate: false, status: created.status };
  } catch (error) {
    if (error?.code === 11000) return { duplicate: true, status: "NEW" };
    throw error;
  }
}

const topValues = (rows, field, limit = 3) => {
  const counts = new Map();
  rows.forEach((row) => {
    const value = clean(row[field], 120);
    if (value) counts.set(value, (counts.get(value) || 0) + 1);
  });
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, limit).map(([label, count]) => ({ label, count }));
};

function earlyAccessStats(rows = []) {
  const byMode = (mode) => rows.filter((row) => row.preferredMode === mode).length;
  return {
    total: rows.length,
    auto: byMode("AUTO"),
    reviewFirst: byMode("REVIEW_FIRST"),
    undecided: byMode("UNDECIDED"),
    topMajors: topValues(rows, "major"),
    topCities: topValues(rows, "city"),
  };
}

// Marks the request approved and reports what still has to be done by hand.
// It does not change the env allowlist or the Google OAuth test-user list.
function pilotApprovalReport({ request, isPilotUser, allowlistCount, maxPilotUsers }) {
  const userId = request.userId ? String(request.userId) : "";
  return {
    userId,
    email: request.email,
    hasAccount: Boolean(userId),
    alreadyAllowlisted: Boolean(userId) && isPilotUser(userId),
    allowlistCount,
    maxPilotUsers,
    allowlistFull: allowlistCount >= maxPilotUsers,
    requiresGoogleTestUser: true,
  };
}

module.exports = {
  MODES,
  STATUSES,
  PLACEMENTS,
  validateEarlyAccess,
  submitEarlyAccess,
  earlyAccessStats,
  pilotApprovalReport,
};
