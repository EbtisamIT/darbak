const assert = require("node:assert/strict");
const { test } = require("node:test");
const Supply = require("../models/AutoApplySupply");
const { revalidateLegacy, storedPolicy, canonicalLegacyMatch, writeSupplyBootstrap } = require("../services/autoApplySupplyBootstrap");
const { supplyDedupeKey, findEligibleSupply, ingestSupply } = require("../services/autoApplySupply");
const { matchSupply } = require("../services/autoApplySupplyRecommendations");

const now = new Date("2026-12-08T10:00:00Z");
const email = "coop@example.org";
const legacy = {
  _id: "123456789012345678901234", company: "Example Training",
  verificationStatus: "verified", acceptsTrainingApplications: true, channelType: "evergreen_training", email,
  evidenceUrl: "https://example.org/internships", evidenceType: "official_training_page",
  evidenceTextSummary: "COOP Training for university students. Send your COOP application to coop@example.org. Training in Riyadh, Saudi Arabia. Majors: Information Systems. Fields: تحليل البيانات.",
  evidenceDate: new Date("2026-11-01"), createdAt: new Date("2026-11-01"), verifiedAt: new Date("2026-11-02"),
  majors: ["Information Systems"], cities: ["Riyadh"], preferredFields: ["تحليل البيانات"],
};
const preferences = { major: "نظم المعلومات", preferredCities: ["الرياض"], preferredFields: ["تحليل البيانات"] };

test("an explicitly evidenced legacy training email can enter canonical VERIFIED with original provenance", () => {
  const result = revalidateLegacy(legacy, null, now);
  assert.equal(result.status, "VERIFIED");
  assert.equal(result.rule, "EXPLICIT_TRAINING_EMAIL");
  assert.equal(result.observation.emailTrainingConfirmed, true);
  assert.equal(result.provenance.kind, "LEGACY_VERIFIED_IMPORT");
  assert.equal(result.provenance.sourceId, legacy._id);
  assert.equal(result.provenance.firstSeenAt, legacy.createdAt);
  assert.equal(result.provenance.evidenceText, legacy.evidenceTextSummary);
  assert.equal(result.observation.destinationEmail, email);
  assert.deepEqual(result.observation.cities, ["Riyadh"]);
});

test("legacy verification flags, generic HR wording, headquarters, and a secondary domain do not establish verification", () => {
  const insufficient = [
    { evidenceTextSummary: "Send your CV to coop@example.org for recruitment in Saudi Arabia." },
    { evidenceTextSummary: "Training in Riyadh for COOP students. Email coop@example.org for inquiries." },
    { evidenceTextSummary: "Send COOP applications to coop@example.org. Headquarters located in Riyadh, Saudi Arabia." },
    { evidenceType: "official_social_post", evidenceUrl: "https://social.example/post" },
    { evidenceUrl: "https://aggregator.example/post" },
    { verifiedAt: null },
  ];
  for (const override of insufficient) {
    assert.notEqual(revalidateLegacy({ ...legacy, ...override }, null, now).status, "VERIFIED");
  }
  assert.equal(revalidateLegacy({ ...legacy, email: "info@example.org" }, null, now).status, "REJECTED");
  const hr = { ...legacy, email: "hr@example.org",
    evidenceTextSummary: "COOP training in Riyadh. For general recruitment send a CV to hr@example.org." };
  assert.notEqual(revalidateLegacy(hr, null, now).status, "VERIFIED");
});

test("expired evidence is excluded and active links must still be open", () => {
  const expired = revalidateLegacy({ ...legacy, expiresAt: new Date("2026-12-01") }, null, now);
  assert.equal(expired.status, "EXPIRED");
  assert.equal(expired.observation, undefined);
  const stale = revalidateLegacy({ ...legacy, evidenceDate: new Date("2025-10-01") }, null, now);
  assert.equal(stale.status, "EXPIRED");
  const opportunityId = "123456789012345678901235";
  assert.equal(revalidateLegacy({ ...legacy, channelType: "active_opportunity", activeOpportunityId: opportunityId },
    { _id: opportunityId, status: "draft" }, now).status, "REJECTED");
});

test("equivalent legacy records merge without overwriting stronger evidence or losing first seen", async () => {
  const entry = revalidateLegacy(legacy, null, now);
  const original = { ...entry.observation, _id: "123456789012345678901235", __v: 0,
    dedupeKey: supplyDedupeKey(entry.observation), verificationStatus: "VERIFIED",
    evidenceText: "Stronger official evidence", firstSeenAt: now, lastSeenAt: now };
  assert(canonicalLegacyMatch(original, entry.observation));
  assert(!canonicalLegacyMatch({ ...original, dedupeKey: "different", opportunityId: "separate", sourceUrl: "https://example.org/other" }, entry.observation));
  const queryResult = (value) => ({ lean: async () => value });
  const model = {
    findOne: () => queryResult(original),
    findOneAndUpdate: (_query, update) => {
      assert.equal(update.$set, undefined);
      original.legacyImports = [update.$addToSet.legacyImports];
      original.firstSeenAt = update.$min.firstSeenAt;
      return queryResult(original);
    },
  };
  const inject = { loadCanonical: async () => [original], ingest: (observation, options) => ingestSupply(observation, { ...options, model }) };
  const plan = { report: {}, rechecks: [], planned: [entry] };
  const result = await writeSupplyBootstrap(plan, now, inject);
  assert.equal(result.changes.created, 0);
  assert.equal(result.changes.merged, 1);
  assert.equal(original.evidenceText, "Stronger official evidence");
  assert.deepEqual(original.firstSeenAt, legacy.createdAt);
  assert.equal(original.legacyImports[0].sourceId, legacy._id);
  assert.equal((await writeSupplyBootstrap(plan, now, inject)).changes.merged, 0);
});

test("eligible inventory and synthetic match accept only the imported VERIFIED channel", async () => {
  const { observation, provenance } = revalidateLegacy(legacy, null, now);
  const created = await ingestSupply(observation, { model: {
    findOne: () => ({ lean: async () => null }),
    create: async (input) => {
      const doc = new Supply(input);
      await doc.validate();
      return doc.toObject();
    },
  }, now, legacyImport: provenance });
  const matching = await findEligibleSupply({ now, model: { find(filter) {
    assert.equal(filter.verificationStatus, "VERIFIED");
    assert.equal(filter.isActive, true);
    return { sort() { return this; }, limit() { return this; }, lean() { return [created.record]; } };
  } } });
  assert.equal(matchSupply(matching[0], preferences, now).eligibility, "eligible");
  assert.equal(matchSupply({ ...matching[0], verificationStatus: "LIKELY" }, preferences, now), null);
  assert.equal(matchSupply({ ...matching[0], expiresAt: now }, preferences, now), null);
});

test("stored canonical evidence rechecks under current policy, without AI or a forced promotion", () => {
  const row = { ...revalidateLegacy(legacy, null, now).observation, verificationStatus: "LIKELY",
    opportunityTitle: "COOP Training" };
  assert.equal(storedPolicy(row, now).status, "VERIFIED");
  assert.equal(storedPolicy({ ...row, sourceRole: "SECONDARY_DISCOVERY" }, now).status, "LIKELY");
  assert.equal(storedPolicy({ ...row, expiresAt: now }, now).status, "EXPIRED");
});
