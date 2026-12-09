const assert = require("node:assert/strict");
const { test } = require("node:test");
const { collectSharedOpportunityDiscovery, freshProgram, candidateInput } = require("../services/sharedOpportunityDiscovery");
const { matchSupply } = require("../services/autoApplySupplyRecommendations");

const now = new Date("2026-12-10T00:00:00Z");
const program = {
  companyName: "Example Employer", opportunityTitle: "Cooperative Training", trainingType: "coop",
  sourceUrl: "https://example.org/coop", sourceType: "official_job_program_page",
  geographyStatus: "SAUDI", sourceRole: "OFFICIAL_EMPLOYER", cities: ["Riyadh"],
  evidencePublishedAt: "2026-12-08T00:00:00Z", evidenceText: "Cooperative training for university students in Riyadh.",
};
const portal = { ...program, channelType: "COMPANY_PORTAL", applicationUrl: "https://example.org/coop/apply" };
const email = { ...program, channelType: "EMAIL", destinationEmail: "hr@example.org", emailEvidenceText: "For general inquiries email hr@example.org." };

test("shared discovery invokes the existing extractor once and writes only an Inbox candidate", async () => {
  const writes = [];
  let called = 0;
  const result = await collectSharedOpportunityDiscovery({ now, collect: async (run) => {
    called += 1;
    assert.equal(run.preview, true);
    assert.equal(run.searchQueries.length, 8);
    assert.equal(run.env.AUTO_APPLY_SUPPLY_AI_ENABLED, "false");
    run.onProgram(program);
    run.onObservation(portal);
    run.onObservation(email);
    run.onProgram({ ...program, companyName: "Foreign Employer", geographyStatus: "NON_SAUDI" });
    run.onObservation({ ...portal, companyName: "Stale Employer", evidencePublishedAt: "2024-01-01" });
    return { status: "completed", pages: 2, pagesFetched: 2, queries: 8, resultsFound: 18,
      duplicates: 1, fetchFailures: 0, stages: { relevanceQualified: 9 } };
  }, write: async (row, channels) => {
    writes.push({ row, channels });
    return "drafts";
  } });
  assert.equal(called, 1);
  assert.equal(result.drafts, 1);
  assert.equal(result.rawResults, 18);
  assert.equal(result.relevantResults, 9);
  assert.equal(result.pagesFetched, 2);
  assert.equal(result.applicationChannels, 2);
  assert.equal(result.officialSources, 1);
  assert.equal(result.repeatedDiscoveries, 1);
  assert.equal(result.published, 0);
  assert.equal(result.stale, 1);
  assert.equal(writes[0].channels.length, 2);
  assert.equal(writes[0].channels[1].emailEvidenceText, email.emailEvidenceText);
});

test("preview performs no Inbox writes, and keeps unknown city/major out of draft facts", async () => {
  await collectSharedOpportunityDiscovery({ preview: true, now,
    collect: async (run) => { run.onObservation(portal); return { status: "completed", stages: {} }; },
    write: () => { throw Error("unexpected write"); },
  });
  const pending = candidateInput({ ...program, cities: [] }, [{ ...email, cities: [] }]);
  assert.deepEqual(pending.opportunityDraft.cities, []);
  assert.deepEqual(pending.opportunityDraft.specialties, []);
  assert.equal(pending.opportunityDraft.applicationUrl, "");
  assert.equal(pending.discoveredEmails[0].type, "general");
  assert.equal(freshProgram({ ...program, deadline: "2026-12-09" }, now), false);
});

test("the IS/Riyadh result remains in needs review with unknown field or major", () => {
  const row = { ...portal, verificationStatus: "VERIFIED", isActive: true, contentHash: "fixture", cities: ["الرياض"] };
  const preferences = { major: "نظم المعلومات", preferredFields: ["تحليل البيانات"], preferredCities: ["الرياض"] };
  for (const unknown of [{ majors: [], fields: ["تحليل البيانات"] }, { majors: ["نظم المعلومات"], fields: [] }]) {
    const result = matchSupply({ ...row, ...unknown }, preferences, now);
    assert.equal(result.eligibility, "needs_review");
    assert(result.blockers.some((item) => /غير محدد/.test(item)));
  }
});
