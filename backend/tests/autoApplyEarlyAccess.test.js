const assert = require("node:assert/strict");
const {
  validateEarlyAccess, submitEarlyAccess, earlyAccessStats, pilotApprovalReport,
} = require("../services/autoApplyEarlyAccess");

// Accepted input, normalized.
const valid = validateEarlyAccess({ email: "  Student@Example.COM ", major: "نظم المعلومات", city: "الرياض",
  preferredMode: "AUTO", sourcePlacement: "homepage" });
assert.equal(valid.email, "student@example.com");
assert.equal(valid.preferredMode, "AUTO");
assert.equal(valid.sourcePlacement, "homepage");
assert.equal(valid.userId, null);

// Unknown mode/placement fall back instead of being stored.
const fallback = validateEarlyAccess({ email: "a@b.co", preferredMode: "SEND_ALL", sourcePlacement: "popup" });
assert.equal(fallback.preferredMode, "UNDECIDED");
assert.equal(fallback.sourcePlacement, "direct");

// Rejected: missing or malformed email.
assert.throws(() => validateEarlyAccess({}), /بريد/);
assert.throws(() => validateEarlyAccess({ email: "not-an-email" }), (error) => error.status === 400);

// Signed-in account fills what the form left empty.
const account = { _id: "507f1f77bcf86cd799439011", contact: "me@example.com", firstName: "سارة",
  preferredMajor: "المحاسبة", preferredCity: "جدة" };
const fromAccount = validateEarlyAccess({ preferredMode: "REVIEW_FIRST" }, account);
assert.equal(fromAccount.email, "me@example.com");
assert.equal(fromAccount.name, "سارة");
assert.equal(fromAccount.major, "المحاسبة");
assert.equal(fromAccount.userId, account._id);

// In-memory model to exercise duplicate handling.
function fakeModel() {
  const rows = [];
  return {
    rows,
    async findOne(query) { return rows.find((row) => row.email === query.email) || null; },
    async create(data) { const row = { _id: String(rows.length + 1), ...data }; rows.push(row); return row; },
    async updateOne(query, update) { Object.assign(rows.find((row) => row._id === query._id), update.$set); },
  };
}

(async () => {
  const Model = fakeModel();
  const first = await submitEarlyAccess({ Model, input: { email: "x@example.com", preferredMode: "AUTO", sourcePlacement: "navbar" } });
  assert.deepEqual(first, { duplicate: false, status: "NEW" });

  Model.rows[0].status = "PILOT_APPROVED";
  const second = await submitEarlyAccess({ Model, input: { email: "X@example.com", preferredMode: "REVIEW_FIRST", city: "الدمام", sourcePlacement: "homepage" } });
  assert.equal(second.duplicate, true);
  assert.equal(Model.rows.length, 1);
  assert.equal(Model.rows[0].preferredMode, "REVIEW_FIRST", "latest mode preference is saved");
  assert.equal(Model.rows[0].city, "الدمام");
  assert.equal(Model.rows[0].status, "PILOT_APPROVED", "a repeat never resets the admin status");
  assert.equal(Model.rows[0].sourcePlacement, "navbar", "first source is kept");

  // Stats are real counts only.
  const stats = earlyAccessStats([
    { preferredMode: "AUTO", major: "نظم المعلومات", city: "الرياض" },
    { preferredMode: "AUTO", major: "نظم المعلومات", city: "جدة" },
    { preferredMode: "REVIEW_FIRST", major: "المحاسبة", city: "الرياض" },
    { preferredMode: "UNDECIDED", major: "", city: "" },
  ]);
  assert.equal(stats.total, 4);
  assert.equal(stats.auto, 2);
  assert.equal(stats.reviewFirst, 1);
  assert.equal(stats.undecided, 1);
  assert.deepEqual(stats.topMajors[0], { label: "نظم المعلومات", count: 2 });
  assert.deepEqual(stats.topCities[0], { label: "الرياض", count: 2 });
  assert.equal(earlyAccessStats([]).total, 0);

  // Approval only reports; it never claims the allowlist was changed.
  const report = pilotApprovalReport({ request: { userId: "abc", email: "x@example.com" },
    isPilotUser: () => false, allowlistCount: 5, maxPilotUsers: 5 });
  assert.equal(report.alreadyAllowlisted, false);
  assert.equal(report.allowlistFull, true);
  assert.equal(report.requiresGoogleTestUser, true);
  const noAccount = pilotApprovalReport({ request: { userId: null, email: "y@example.com" },
    isPilotUser: () => true, allowlistCount: 0, maxPilotUsers: 5 });
  assert.equal(noAccount.hasAccount, false);
  assert.equal(noAccount.alreadyAllowlisted, false);

  console.log("autoApplyEarlyAccess tests passed");
})().catch((error) => { console.error(error); process.exit(1); });
