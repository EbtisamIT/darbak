const assert = require("node:assert/strict");
const { isPilotUser } = require("../services/autoApplyPilot");
const { matchSupply, discoverSupply, dedupeMatches, recordExternalApplication, supplyTarget } =
  require("../services/autoApplySupplyRecommendations");
const Supply = require("../models/AutoApplySupply");
const Tracker = require("../models/ApplicationTracker");
const Campaign = require("../models/CompanyApplicationCampaign");
const CompanyApplication = require("../models/CompanyApplication");
const Send = require("../models/AutoApplySend");
const Package = require("../models/AutoApplyPackage");

const userId = "123456789012345678901234";
const opportunityId = "123456789012345678901235";
const profile = {
  major: "نظم المعلومات", educationLevel: "bachelor", preferredFields: ["تحليل البيانات"],
  preferredCities: ["الرياض"], trainingTypes: ["coop"],
};
const row = {
  _id: "123456789012345678901236", companyName: "جهة اختبار", opportunityTitle: "تدريب تعاوني",
  majors: ["Information Systems"], fields: ["تحليل البيانات"], cities: ["Riyadh"], trainingType: "coop",
  verificationStatus: "VERIFIED", isActive: true, channelType: "EMAIL",
  destinationEmail: "training@example.test", emailTrainingConfirmed: true, contentHash: "phase-6",
};
const external = { ...row, _id: "123456789012345678901237", channelType: "EXTERNAL_FORM",
  applicationUrl: "https://example.test/apply" };
const internal = { ...row, _id: "123456789012345678901238", channelType: "DARBAK_APPLICATION",
  applicationUrl: "https://darbak.space/apply/qa" };

async function main() {
  const env = { AUTO_APPLY_PILOT_USER_IDS: userId };
  assert(isPilotUser(userId, env));
  assert(!isPilotUser(opportunityId, env));
  assert.equal(matchSupply(row, profile).eligibility, "eligible");
  assert.equal(matchSupply({ ...row, cities: [] }, profile).eligibility, "needs_review");
  const cityOnly = matchSupply({ ...row, majors: [], fields: [] }, profile);
  assert.equal(cityOnly.eligibility, "needs_review");
  assert.deepEqual(cityOnly.reasons, ["مدينة التدريب ضمن مدنك المختارة"]);
  assert.equal(matchSupply({ ...row, fields: [] }, profile).matchedFields.length, 0);
  assert.equal(matchSupply({ ...row, fields: [] }, profile).eligibility, "needs_review");
  assert.equal(matchSupply({ ...row, cities: ["Jeddah"] }, profile).eligibility, "not_eligible");
  assert.equal(matchSupply({ ...row, majors: ["Computer Science"] }, profile), null);
  for (const status of ["LIKELY", "NEEDS_REVIEW", "REJECTED", "EXPIRED"]) {
    assert.equal(matchSupply({ ...row, verificationStatus: status }, profile), null, status);
  }
  assert.equal(matchSupply({ ...row, isActive: false }, profile), null);
  assert.equal(matchSupply({ ...row, deadline: "2000-01-01" }, profile), null);
  assert.equal(matchSupply({ ...row, classification: { effectiveDeadline: "2000-01-01" } }, profile), null);
  assert.equal(supplyTarget({ ...row, emailTrainingConfirmed: false }), null);
  assert(supplyTarget({ ...row, emailTrainingConfirmed: false,
    classification: { contentHash: row.contentHash, emailExplicitlySupported: true } }));
  assert.equal(supplyTarget({ ...row, emailTrainingConfirmed: false,
    classification: { contentHash: "older", emailExplicitlySupported: true } }), null);
  assert.equal(supplyTarget({ ...external, applicationUrl: "https://example.test@unrelated.test" }), null);
  assert.equal(supplyTarget({ ...internal, applicationUrl: "https://unrelated.test/apply/qa" }), null);
  assert.equal(supplyTarget(internal).url, "/apply/qa");
  assert.deepEqual(dedupeMatches([external, row].map((item) => matchSupply(item, profile))).map((item) => item.channelType), ["EMAIL"]);

  let results = [{ ...row, opportunityId }, external, internal];
  let tracked = [];
  let submitted = [];
  let sends = [];
  let packages = [];
  const lookup = (value) => ({
    sort() { return this; }, limit() { return this; }, select() { return this; },
    lean() { return Promise.resolve(value); },
  });
  Supply.find = (query) => {
    assert.equal(query.verificationStatus, "VERIFIED");
    assert.equal(query.isActive, true);
    return lookup(results);
  };
  Tracker.find = () => lookup(tracked);
  CompanyApplication.find = () => lookup(submitted);
  Send.find = () => lookup(sends);
  Package.find = () => lookup(packages);
  Campaign.find = () => lookup([{ _id: "campaign-qa", slug: "qa", organizationName: row.companyName }]);
  const user = { _id: userId };
  const audit = { eligibleSupply: 0, hiddenDuplicates: 0, alreadyApplied: 0 };
  assert.deepEqual((await discoverSupply(user, profile, audit)).map((item) => item.channelType), ["DARBAK_APPLICATION"]);
  assert.deepEqual(audit, { eligibleSupply: 3, hiddenDuplicates: 2, alreadyApplied: 0 });
  submitted = [{ campaignId: "campaign-qa", organizationName: row.companyName, opportunityTitle: row.opportunityTitle }];
  const appliedAudit = { eligibleSupply: 0, hiddenDuplicates: 0, alreadyApplied: 0 };
  assert.deepEqual(await discoverSupply(user, profile, appliedAudit), []);
  assert.equal(appliedAudit.alreadyApplied, 3);
  submitted = [];
  tracked = [{ opportunityId, companyName: row.companyName, roleTitle: row.opportunityTitle }];
  assert.deepEqual(await discoverSupply(user, profile), []);
  tracked = [];
  results = [row, external];
  sends = [{ channelId: row._id, packageId: "123456789012345678901239" }];
  packages = [{ targetKey: matchSupply(row, profile).targetKey }];
  assert.deepEqual(await discoverSupply(user, profile), []);
  sends = [];
  packages = [];
  results = [{ ...row, verificationStatus: "REJECTED" }];
  assert.deepEqual(await discoverSupply(user, profile), []);

  let saved;
  Tracker.findOneAndUpdate = (filter, update) => {
    assert.equal(filter.studentId, userId);
    assert.equal(update.$setOnInsert.sourceType, "external_link");
    assert.equal(update.$setOnInsert.studentStatus, "applied");
    saved ||= update.$setOnInsert;
    return lookup(saved);
  };
  const first = await recordExternalApplication(user, supplyTarget(external));
  assert.equal(await recordExternalApplication(user, supplyTarget(external)), first);
  const validated = new Tracker(first);
  assert.equal(validated.validateSync(), undefined);

  console.log("Verified canonical supply, conservative matching, dedupe and external tracking: PASS");
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
