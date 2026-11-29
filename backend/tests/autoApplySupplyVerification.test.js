const assert = require("node:assert/strict");
const { test } = require("node:test");
const { runAutoApplySupplyVerificationSweep, verificationBackoff, verificationDueFilter, expiredFilter } =
  require("../services/autoApplySupplyVerification");
const { classifyByPolicy } = require("../services/autoApplySupplyClassificationPolicy");
const { summarizeShadowRuns } = require("../services/autoApplySupplyShadowReport");
const { ingestSupply } = require("../services/autoApplySupply");

const now = new Date("2026-11-29T22:00:00Z");
const day = 86400000;
const record = (id, status = "NEEDS_REVIEW", fields = {}) => ({
  _id: id, verificationStatus: status, isActive: true, sourceUrl: "https://example.org/careers/coop",
  companyName: "Example Training", employerName: "Example Training", opportunityTitle: "Cooperative Training",
  sourceType: "official_careers_page", collectorSource: "example", sourceRole: "OFFICIAL_EMPLOYER",
  channelType: "EMAIL", destinationEmail: "coop@example.org", trainingType: "coop",
  evidenceText: "Cooperative training for university students. Training in Riyadh, Saudi Arabia.", ...fields,
});
const resolved = record("proof", "NEEDS_REVIEW", { emailEvidenceText: "Send your COOP application and CV to coop@example.org." });
const suggested = { isTrainingRelevant: true, evidenceQuotes: [], evidenceStrength: "explicit",
  channelAssessment: "explicit_application", recommendedVerificationStatus: "VERIFIED" };

test("due filter covers unresolved only; eligible verified rows are checked only on explicit expiry", () => {
  assert.deepEqual(verificationDueFilter(now).verificationStatus.$in, ["LIKELY", "NEEDS_REVIEW"]);
  assert.ok(expiredFilter(now).verificationStatus.$in.includes("VERIFIED"));
  assert.ok(!expiredFilter(now).verificationStatus.$in.includes("REJECTED"));
  assert.ok(expiredFilter(now).$or.every((filter) => Object.values(filter)[0].$lte === now));
});

test("backoff schedules 1, 3, and 7 days, then weekly", () => {
  for (const [attempts, delay] of [[0, 1], [1, 3], [2, 7], [3, 7], [30, 7]]) {
    const result = verificationBackoff(attempts, now);
    assert.equal(+result.nextVerificationAttemptAt - +now, delay * day);
    assert.equal(result.verificationAttempts, attempts + 1);
  }
});

test("new canonical evidence resets backoff; identical evidence leaves it intact", async () => {
  let current;
  const model = {
    findOne: () => ({ lean: async () => current }),
    create: async (data) => (current = { ...data, __v: 0, _id: "fixture" }),
    findOneAndUpdate: (_filter, update) => ({ lean: async () => (current = { ...current, ...update.$set, __v: current.__v + 1 }) }),
  };
  await ingestSupply(resolved, { model, now });
  current.verificationAttempts = 4;
  current.nextVerificationAttemptAt = new Date(+now + 7 * day);
  const same = await ingestSupply(resolved, { model, now });
  assert.equal(same.action, "duplicate");
  assert.equal(same.record.verificationAttempts, 4);
  const changed = await ingestSupply({ ...resolved, evidenceText: resolved.evidenceText + " New details." }, { model, now });
  assert.equal(changed.record.verificationAttempts, 0);
  assert.equal(changed.record.nextVerificationAttemptAt, now);
});

test("sweep isolates failed records, expires only dated verified, and caps AI and targeted searches", async () => {
  const expired = record("expired", "VERIFIED", { deadline: new Date(+now - day) });
  const rows = [expired, record("likely", "LIKELY"), record("bad"), record("untouched", "VERIFIED"),
    record("more"), record("other"), record("extra")];
  const map = new Map(rows.map((row) => [row._id, row]));
  const scheduled = [];
  const classified = [];
  let queries = 0;
  let unlocks = 0;
  const store = {
    list: async (_now, limit) => { assert.equal(limit, 20); return rows; },
    expire: async (item) => { assert.equal(item, expired); item.verificationStatus = "EXPIRED"; return { action: "expired" }; },
    refresh: async (item, proof) => {
      Object.assign(item, proof, { verificationStatus: "NEEDS_REVIEW" });
      return { action: "updated", record: item };
    },
    schedule: async (item) => { scheduled.push(item._id); return true; },
    statuses: async (ids) => ids.map((id) => map.get(id)),
    countEligible: async () => 2,
  };
  const result = await runAutoApplySupplyVerificationSweep({
    clock: () => now, env: { MAX_VERIFICATION_RECHECKS_PER_RUN: "999", MAX_VERIFICATION_SEARCH_QUERIES_PER_RECORD: "8",
      MAX_AI_RECLASSIFICATIONS_PER_SWEEP: "2" },
    runs: { acquire: async (kind) => { assert.equal(kind, "verification"); return { _id: "run" }; },
      current: async () => true, finish: async () => { unlocks += 1; } },
    store, registry: async () => [], makeReader: () => ({ read: async () => { throw new Error("ROBOTS_DISALLOWED"); } }),
    provider: { search: async () => { queries += 1; return []; } },
    resolver: async ({ record: row, queryLimit, search }) => {
      assert.equal(queryLimit, 2);
      if (row._id === "bad") throw new Error("fixture failure");
      await search("one"); await search("two"); await search("excess");
      return row._id === "likely" ? { channel: { ...resolved, _id: row._id } } : {};
    },
    classify: async ({ env, candidateIds, beforeWrite, metrics }) => {
      assert.equal(env.AUTO_APPLY_SUPPLY_MAX_AI_CLASSIFICATIONS_PER_RUN, "2");
      for (const id of candidateIds) {
        await beforeWrite();
        classified.push(id);
        const item = map.get(id);
        item.verificationStatus = classifyByPolicy(item, suggested, now).status;
        metrics.aiCalls += 1;
      }
    },
  });
  assert.equal(result.status, "partial");
  assert.equal(result.expired, 1);
  assert.equal(result.promoted, 1);
  assert.equal(result.verifiedEligibleSupplyCount, 2);
  assert.ok(scheduled.includes("bad") && scheduled.includes("extra"));
  assert.ok(!scheduled.includes("untouched"));
  assert.deepEqual(classified, ["likely", "more"]);
  assert.equal(queries, 8);
  assert.equal(unlocks, 1);
});

test("an AI recommendation alone cannot verify an unrelated or secondary channel", () => {
  assert.equal(classifyByPolicy(resolved, suggested, now).status, "VERIFIED");
  assert.notEqual(classifyByPolicy({ ...resolved, emailEvidenceText: "General HR contact: coop@example.org" }, suggested, now).status, "VERIFIED");
  assert.notEqual(classifyByPolicy({ ...resolved, sourceRole: "SECONDARY_DISCOVERY" }, suggested, now).status, "VERIFIED");
});

test("sweep does no work when another supply run holds the shared lock", async () => {
  const result = await runAutoApplySupplyVerificationSweep({ runs: { acquire: async () => null }, store: { list: assert.fail } });
  assert.equal(result.status, "already_running");
});

test("daily summaries use Riyadh dates and warn only after repeated failures", () => {
  const run = { trigger: "scheduler", status: "failed", metrics: { pagesFetched: 0, created: 1,
    ai: { aiCalls: 1, failedClassifications: 1 } } };
  assert.deepEqual(summarizeShadowRuns([run], [run], [run], now).warnings, []);
  const report = summarizeShadowRuns([run], [run, run, run], [run, run, run], now);
  assert.equal(report.daily.date, "2026-11-30");
  assert.equal(report.daily.created, 1);
  assert.equal(report.warnings.length, 3);
});
