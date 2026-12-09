const assert = require("node:assert/strict");
const { organizationKey, sameOrganization, matchExisting, pageLinks, advertText, pickBest, decide, pageLogo, specialtiesByCategory, completeDraft, isCoopDraft } = require("../services/opportunityAutoFetch");

const same = (a, b) => sameOrganization(organizationKey(a), organizationKey(b));
// Accepted: one organisation written different ways, including aliases.
assert.ok(same("الهيئة السعودية للمقيّمين المعتمدين (تقييم)", "هيئة المقيمين المعتمدين"));
assert.ok(same("شركة المياه الوطنية", "المياه الوطنية"));
assert.ok(same("المركز الوطني للوقاية من الآفات النباتية «وقاء»", "مركز وقاء"));
assert.ok(same("أرامكو السعودية | Aramco", "Saudi Aramco"));
assert.ok(same("شركة كاتريون", "كاتريون للتموين القابضة"));
// Rejected: different organisations that share generic words.
assert.ok(!same("الهيئة السعودية للمياه", "شركة المياه الوطنية"));
assert.ok(!same("البنك الأهلي السعودي", "البنك السعودي الأول"));
assert.ok(!same("الهيئة العامة للغذاء والدواء", "الهيئة العامة للترفيه"));
assert.ok(!same("بنك الرياض", "بنك البلاد"));
assert.ok(!same("", "شركة علم"));

// Only outbound https links are offered as application links.
const html = `<main><p>برنامج التدريب التعاوني</p><a href="/jobs/2">وظائف أخرى</a>
  <a href="https://careers.example.sa/coop">رابط التقديم</a><a href="https://wa.me/123">واتساب</a>
  <a href="http://plain.example.sa/x">غير آمن</a><a href="https://careers.example.sa/coop">مكرر</a></main>`;
assert.deepEqual(pageLinks(html, "https://www.aggregator.sa/post/1"), [{ text: "رابط التقديم", href: "https://careers.example.sa/coop" }]);
assert.strictEqual(isCoopDraft({ title: "برامج الدبلوم التطبيقي والتدريب المهني" }), false);
assert.strictEqual(isCoopDraft({ title: "وظائف إدارية" }), false);
assert.strictEqual(isCoopDraft({ title: "برنامج التدريب التعاوني" }), true);
assert.strictEqual(isCoopDraft({ title: "Co-op Trainee – Job ID 12" }), true);
assert.strictEqual(isCoopDraft({ title: "متدرب هندسة" }), true);
assert.ok(advertText({ text: html }, "https://www.aggregator.sa/post/1").includes("- رابط التقديم: https://careers.example.sa/coop"));

// The same advert on several sites becomes one opportunity; the copy with the official link wins.
const draft = (extra) => ({ organizationName: "شركة كاتريون", title: "برنامج التدريب التعاوني", cities: ["الرياض"], requirements: ["أ", "ب"], deadline: "", applicationUrl: "", ...extra });
const found = [
  { url: "https://a.sa/1", key: organizationKey("شركة كاتريون"), official: false, draft: draft({ applicationUrl: "https://a.sa/1" }) },
  { url: "https://b.sa/9", key: organizationKey("كاتريون للتموين القابضة"), official: true, draft: draft({ applicationUrl: "https://careers.catrion.com/", deadline: "2026-12-31" }) },
  { url: "https://b.sa/7", key: organizationKey("الهيئة العامة للترفيه"), official: false, draft: draft({ organizationName: "الهيئة العامة للترفيه" }) },
];
const best = pickBest(found);
assert.equal(best.length, 2);
assert.equal(best[0].draft.applicationUrl, "https://careers.catrion.com/");
assert.equal(best[0].siteCount, 2);
assert.deepEqual(best[0].sources, ["https://a.sa/1", "https://b.sa/9"]);

// Decisions: publish only a clearly new organisation with an official link and clear conditions.
const none = matchExisting(best[0], []);
assert.equal(decide(best[0], none), "publish");
assert.equal(decide(best[1], matchExisting(best[1], [])), "draft", "no official link → review");
assert.equal(decide({ ...best[0], draft: draft({ requirements: ["أ"] }) }, none), "draft", "too few conditions → review");
const active = matchExisting(best[0], [{ key: organizationKey("كاتريون"), status: "active", applicationUrl: "" }]);
assert.equal(decide(best[0], active), "skip_listed", "already listed and open → nothing added");
const expired = matchExisting(best[0], [{ key: organizationKey("كاتريون"), status: "expired", applicationUrl: "" }]);
assert.equal(decide(best[0], expired), "draft", "organisation seen before → never published unreviewed");
const sameSite = matchExisting(best[0], [{ key: organizationKey("اسم آخر تمامًا"), status: "active", applicationUrl: "https://careers.catrion.com/jobs/1" }]);
assert.equal(decide(best[0], sameSite), "draft", "same careers site under another name → review");
const sameLink = matchExisting(best[0], [{ key: organizationKey("اسم آخر تمامًا"), status: "active", applicationUrl: "https://careers.catrion.com/" }]);
assert.equal(decide(best[0], sameLink), "skip_listed", "same application link → same opportunity");
const shared = { ...best[0], draft: draft({ applicationUrl: "https://docs.google.com/forms/d/e/abc/viewform", deadline: "2026-12-31" }) };
assert.equal(decide(shared, matchExisting(shared, [{ key: organizationKey("جهة أخرى"), status: "active", applicationUrl: "https://docs.google.com/forms/d/e/zzz/viewform" }])), "publish", "shared form hosts are not an identity");

// A found opportunity is filled the way the admin fills one by hand.
const taxonomy = specialtiesByCategory([
  { majorCategories: ["الحاسب والتقنية"], specialties: ["علوم الحاسب", "الأمن السيبراني"] },
  { majorCategories: ["الحاسب والتقنية"], specialties: ["علم البيانات"] },
  { majorCategories: ["الحاسب والتقنية", "الهندسة والطاقة"], specialties: ["هندسة كهربائية"] },
]);
const broad = completeDraft({ allMajors: false, majorCategories: ["الحاسب والتقنية"], specialties: [], cities: ["الرياض"], targetAudience: "", trainingMode: "" }, taxonomy);
assert.deepEqual(broad.specialties, ["علوم الحاسب", "الأمن السيبراني", "علم البيانات"], "a broad field gets every specialty of its category");
assert.equal(broad.targetAudience, "all"); assert.equal(broad.trainingMode, "onsite"); assert.ok(!("allMajors" in broad));
const exact = completeDraft({ allMajors: false, majorCategories: ["الحاسب والتقنية"], specialties: ["علم البيانات"], cities: [], targetAudience: "women", trainingMode: "remote" }, taxonomy);
assert.deepEqual([exact.specialties, exact.targetAudience, exact.trainingMode], [["علم البيانات"], "women", "remote"], "what the advert states is kept");
assert.deepEqual(completeDraft({ allMajors: true, majorCategories: ["الحاسب والتقنية"], specialties: ["علم البيانات"], cities: [] }, taxonomy).specialties, []);
// Logo: the organisation's own icon, never a shared form host's.
const head = `<head><link rel="icon" href="/favicon.ico"><link rel="apple-touch-icon" href="/img/logo-180.png"></head>`;
assert.equal(pageLogo(head, "https://careers.example.sa/coop"), "https://careers.example.sa/img/logo-180.png");
assert.equal(pageLogo(head, "https://docs.google.com/forms/d/e/x/viewform"), "");
assert.equal(pageLogo(`<link rel="icon" href="/favicon.ico">`, "https://careers.example.sa/coop"), "");

console.log("Opportunity auto fetch PASS: organisation matching, outbound links, merge across sites, publish/draft/skip rules, manual-style completion, logo.");
