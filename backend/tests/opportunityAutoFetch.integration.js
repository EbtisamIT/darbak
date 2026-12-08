// Run with INBOX_TEST_RUNTIME pointing at a folder that has mongodb-memory-server installed.
const assert = require("node:assert/strict");
const path = require("path");
const mongoose = require("mongoose");
const { MongoMemoryServer } = require(path.join(process.env.INBOX_TEST_RUNTIME, "node_modules/mongodb-memory-server"));
const Opportunity = require("../models/Opportunity");
const { createOpportunityAutoFetcher } = require("../services/opportunityAutoFetch");

const draft = (extra) => ({ organizationName: "", title: "برنامج التدريب التعاوني", cities: ["الرياض"], majorCategories: [], allMajors: true, trainingMode: "",
  targetAudience: "", hasReward: "", deadline: "2030-01-15", applicationUrl: "", applicationMethod: "website", sourceUrl: "", note: "", requirements: ["طالب في الفصل الأخير", "معدل لا يقل عن 3 من 4"], benefits: [], duration: "", ...extra });
const pages = {
  "https://a.example/new": draft({ organizationName: "شركة كاتريون", applicationUrl: "https://careers.catrion.example/coop" }),
  "https://b.example/new": draft({ organizationName: "كاتريون للتموين القابضة", applicationUrl: "https://b.example/new" }),
  "https://a.example/listed": draft({ organizationName: "هيئة المقيمين المعتمدين", applicationUrl: "https://taqeem.example/jobs" }),
  "https://a.example/weak": draft({ organizationName: "الهيئة العامة للغذاء والدواء", applicationUrl: "https://a.example/weak" }),
  "https://a.example/old": draft({ organizationName: "شركة قديمة", deadline: "2020-01-01", applicationUrl: "https://old.example/x" }),
  "https://a.example/not": draft({ organizationName: "شركة توظيف" }),
};
(async () => {
  const mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  await Opportunity.create({ organizationName: "الهيئة السعودية للمقيّمين المعتمدين (تقييم)", title: "تدريب تعاوني", status: "active" });
  let changed = 0, extracted = 0;
  const fetcher = createOpportunityAutoFetcher({
    sanitize: (body) => ({ ...body }), onChange: () => { changed++; }, log: { warn() {}, error() {} },
    search: async (query) => (query.includes("تقديم") ? Object.keys(pages).map((url) => ({ url, domain: new URL(url).hostname, title: "برنامج تدريب تعاوني", description: "" })) : []),
    fetcher: async (url) => ({ status: 200, finalUrl: url, text: `<main>${"إعلان برنامج التدريب التعاوني ".repeat(10)}</main>` }),
    extract: async ({ url }) => { extracted++; return { draft: { ...pages[url], sourceUrl: url }, warnings: url.endsWith("/not") ? ["الإعلان لا يبدو تدريبًا تعاونيًا. راجعيه قبل النشر."] : [] }; },
  });
  const realTimeout = global.setTimeout; global.setTimeout = (fn, ms, ...rest) => realTimeout(fn, Math.min(ms, 1), ...rest);
  process.env.OPPORTUNITY_AUTO_FETCH_PUBLISH = "on";
  const first = await fetcher.run();
  assert.deepEqual({ pages: first.pages, adverts: first.adverts, alreadyListed: first.alreadyListed, published: first.published, drafts: first.drafts },
    { pages: 6, adverts: 4, alreadyListed: 1, published: 1, drafts: 1 });
  const published = await Opportunity.findOne({ "autoFetch.publishedAt": { $ne: null } }).lean();
  assert.equal(published.status, "active");
  assert.equal(published.applicationUrl, "https://careers.catrion.example/coop", "official link kept over the aggregator copy");
  assert.equal(published.autoFetch.sources.length, 2);
  assert.deepEqual(published.requirements, ["طالب في الفصل الأخير", "معدل لا يقل عن 3 من 4"]);
  const pending = await Opportunity.findOne({ status: "draft" }).lean();
  assert.equal(pending.organizationName, "الهيئة العامة للغذاء والدواء");
  assert.equal(changed, 1);

  // Second run: the same pages are not read or analysed again, nothing is duplicated.
  const second = await fetcher.run({ now: new Date(Date.now() + 60000) });
  assert.equal(second.pages, 0); assert.equal(extracted, 6);
  assert.equal(await Opportunity.countDocuments({}), 3);

  // Admin decisions.
  let status = await fetcher.status();
  assert.equal(status.drafts.length, 1); assert.equal(status.published.length, 1);
  await fetcher.review(String(pending._id), "publish");
  assert.equal((await Opportunity.findById(pending._id).lean()).status, "active");
  await fetcher.review(String(published._id), "unpublish");
  assert.equal((await Opportunity.findById(published._id).lean()).status, "draft");
  status = await fetcher.status();
  assert.equal(status.drafts.length, 0, "a withdrawn opportunity is not offered again");
  await assert.rejects(fetcher.review(String(published._id), "nonsense"), /إجراء غير معروف/);
  const manual = await Opportunity.create({ organizationName: "يدوية", title: "x", status: "draft" });
  await assert.rejects(fetcher.review(String(manual._id), "publish"), /غير موجودة/, "manual drafts are never touched");

  // Default (auto-publish not enabled): everything waits for review.
  delete process.env.OPPORTUNITY_AUTO_FETCH_PUBLISH;
  pages["https://c.example/fresh"] = draft({ organizationName: "شركة جديدة تمامًا", applicationUrl: "https://careers.fresh.example/coop" });
  const third = await fetcher.run({ now: new Date(Date.now() + 120000) });
  assert.deepEqual({ published: third.published, drafts: third.drafts }, { published: 0, drafts: 1 });
  const waiting = await Opportunity.findOne({ organizationName: "شركة جديدة تمامًا" }).lean();
  assert.deepEqual([waiting.status, waiting.targetAudience, waiting.trainingMode], ["draft", "all", "onsite"]);
  assert.equal((await fetcher.status()).autoPublish, false);
  global.setTimeout = realTimeout;
  await mongoose.disconnect(); await mongo.stop();
  console.log("Opportunity auto fetch integration PASS: publish, draft, skip, no re-reading, admin decisions, auto-publish switch.");
})().catch((error) => { console.error(error); process.exit(1); });
