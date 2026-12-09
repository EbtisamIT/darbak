const assert = require("node:assert/strict");
const { test } = require("node:test");
const { publishedObservation, equivalent, explicitConfirmation, importEditorial } = require("../services/autoApplySupplyEditorial");
const { currentEditorialSupply } = require("../services/autoApplyEditorialSource");
const { supplyDedupeKey } = require("../services/autoApplySupply");
const Supply = require("../models/AutoApplySupply");

const now = new Date("2026-12-09T10:00:00Z");
const id = "507f1f77bcf86cd799439011";
const campaignId = "507f1f77bcf86cd799439012";
const listing = { _id: id, organizationName: "شركة اختبار", sourceType: "admin", status: "active",
  title: "برنامج التدريب التعاوني", applicationMethod: "website",
  applicationUrl: "https://forms.office.com/r/valid", deadline: new Date("2027-01-01") };
const email = { ...listing, applicationMethod: "email", applicationUrl: "mailto:coop@example.org" };
const make = (row, options = {}) => publishedObservation(row, { now, ...options });

test("open editorial applications become verified without inventing city, field, or majors", async () => {
  const result = make(listing);
  assert.equal(result.channelType, "EXTERNAL_FORM");
  assert.equal(result.verificationStatus, "VERIFIED");
  assert.equal(result.verificationProvenance, "DARBAK_EDITORIAL");
  assert.equal(result.sourceOpportunityId, id);
  assert.deepEqual(result.majors, []);
  assert.deepEqual(result.fields, []);
  assert.deepEqual(result.cities, []);
  await new Supply({ ...result, dedupeKey: supplyDedupeKey(result), contentHash: "test",
    firstSeenAt: now, lastSeenAt: now }).validate();
});

test("drafts, closed opportunities, jobs and unreviewed automation are excluded", () => {
  for (const edits of [{ status: "draft" }, { status: "expired" }, { deadline: "2026-12-01" },
    { sourceType: "visitor" }, { automationKey: "no-human-review" }, { automationCheck: { autoPublished: true } },
    { autoFetch: { foundAt: now, publishedAt: now } }, { title: "وظيفة بدوام كامل" }, { title: "فرصة تطوعية" }]) assert.equal(make({ ...listing, ...edits }), null);
  assert.equal(make({ ...listing, autoFetch: { foundAt: now, reviewedAt: now } }).verificationStatus, "VERIFIED");
  assert.equal(make({ ...listing, automationKey: "some-key" }, { candidate: { status: "published" } }).verificationStatus, "VERIFIED");
});

test("unsafe destinations do not become verified", () => {
  for (const applicationUrl of ["https://127.0.0.1/apply", "http://company.com/apply", "https://user@company.com/apply",
    "https://company.local/apply", "https://darbak.space/other", "javascript:alert(1)", "https://company.com/"]) {
    assert.equal(make({ ...listing, applicationUrl }), null, applicationUrl);
  }
});

test("published email requires exact evidence, admin review, or an attested company confirmation", () => {
  assert.equal(make(email).verificationStatus, "NEEDS_REVIEW");
  assert.equal(make({ ...email, applicationUrl: "mailto:info@example.org" }).verificationStatus, "NEEDS_REVIEW");
  assert.equal(make({ ...email, note: "Send your COOP application to coop@example.org." }).verificationStatus, "VERIFIED");
  assert.equal(make({ ...email, note: "Send your COOP application to different@example.org." }).verificationStatus, "NEEDS_REVIEW");
  const previous = { company: email.organizationName, email: "coop@example.org", channelType: "active_opportunity",
    activeOpportunityId: id, verificationStatus: "verified", acceptsTrainingApplications: true,
    verifiedAt: new Date("2026-12-01"), evidenceDate: new Date("2026-12-01"),
    evidenceUrl: "https://example.org/coop", evidenceTextSummary: "The admin reviewed the training channel" };
  assert.equal(make(email, { channel: previous }).verificationStatus, "VERIFIED");
  assert.equal(make(email, { channel: { ...previous, activeOpportunityId: campaignId } }).verificationStatus, "NEEDS_REVIEW");
  const unconfirmed = make(email);
  assert.equal(explicitConfirmation({ source: "COMPANY_ADVERTISING", confirmedAt: now }, unconfirmed, now), null);
  const confirmed = explicitConfirmation({ source: "COMPANY_ADVERTISING", confirmedAt: now,
    orderId: campaignId, destinationEmail: "coop@example.org", evidence: "Employer supplied an explicit training application destination." }, unconfirmed, now);
  assert.equal(confirmed.verificationProvenance, "COMPANY_CONFIRMED");
  assert.equal(confirmed.companyConfirmation.orderId, campaignId);
});

test("native applications reuse the linked open campaign; lifecycle changes block eligibility", async () => {
  const row = { ...listing, isDarbakApplication: true, applicationMethod: "darbak", companyApplicationCampaignId: campaignId };
  const campaign = { _id: campaignId, slug: "coop-test", status: "open", applicationDeadline: new Date("2027-01-01") };
  const record = make(row, { campaign });
  assert.equal(record.channelType, "DARBAK_APPLICATION");
  assert.equal(record.sourceCampaignId, campaignId);
  assert.equal(make(row, { campaign: { ...campaign, status: "closed" } }), null);
  const model = (rows) => ({ find: () => ({ select: () => ({ lean: async () => rows }) }) });
  assert.deepEqual(await currentEditorialSupply([record], now, { OpportunityModel: model([row]), CampaignModel: model([campaign]) }), [record]);
  assert.deepEqual(await currentEditorialSupply([record], now, { OpportunityModel: model([{ ...row, status: "draft" }]),
    CampaignModel: model([campaign]) }), []);
  assert.deepEqual(await currentEditorialSupply([make(listing)], now, {
    OpportunityModel: model([{ ...listing, applicationUrl: "https://company.com/replaced" }]), CampaignModel: model([]),
  }), []);
});

test("discovered duplicates are merged through canonical ingestion, retaining the old identity", async () => {
  const observation = make(listing);
  const discovered = { ...observation, sourceOpportunityId: undefined, opportunityId: undefined,
    verificationProvenance: "AUTOMATED_DISCOVERY", dedupeKey: "existing-canonical-id", verificationStatus: "LIKELY" };
  assert(equivalent(discovered, observation));
  const plan = { canonical: [discovered], planned: [observation] };
  const result = await importEditorial(plan, { now, ingest: async (value, options) => {
    assert.equal(options.existingDedupeKey, discovered.dedupeKey);
    assert.equal(value.verificationProvenance, "DARBAK_EDITORIAL");
    return { action: "updated", record: value };
  } });
  assert.equal(result.created, 0);
  assert.equal(result.merged, 1);
  assert.equal(plan.canonical.length, 1);
});
