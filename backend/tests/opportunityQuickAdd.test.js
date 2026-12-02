const assert = require("node:assert/strict");
const { extractOpportunityDraft, buildDraft, readAdvert, htmlToText, fetchPage } = require("../services/opportunityQuickAdd");
const { classifyPage, nextLinkState, linkFor } = require("../services/opportunityLinkCheck");

const now = new Date("2026-12-01T09:00:00Z");
const cities = ["الرياض", "جدة", "الدمام"], majors = ["تقنية المعلومات", "إدارة الأعمال"];
const advert = `الهيئة العامة للترفيه تعلن فتح باب التقديم على برنامج التدريب التعاوني لطلاب الجامعات في الرياض.
التخصصات: علوم الحاسب ونظم المعلومات. المدة 6 أشهر مع مكافأة شهرية. آخر موعد للتقديم 15 ديسمبر.
للتقديم: https://careers.example.sa/coop/apply أو عبر البريد coop@example.sa`;
const parsed = { organizationName: "الهيئة العامة للترفيه", title: "برنامج التدريب التعاوني", isCooperativeTraining: true,
  cities: ["الرياض"], allMajors: false, majorCategories: ["تقنية المعلومات"], trainingMode: "", targetAudience: "", hasReward: "yes",
  deadline: "2026-12-15", applicationUrl: "https://careers.example.sa/coop/apply", applicationEmail: "coop@example.sa", note: "المدة: 6 أشهر" };
const fakeClient = (output) => ({ responses: { parse: async (request) => { fakeClient.last = request; return { output_parsed: output }; } } });

(async () => {
  // Accepted: facts found in the advert are kept and mapped to the form.
  const { draft, warnings } = await extractOpportunityDraft({ text: advert, cityOptions: cities, majorOptions: majors }, { client: fakeClient(parsed), now });
  assert.equal(draft.organizationName, "الهيئة العامة للترفيه");
  assert.deepEqual(draft.cities, ["الرياض"]);
  assert.deepEqual(draft.majorCategories, ["تقنية المعلومات"]);
  assert.equal(draft.deadline, "2026-12-15");
  assert.equal(draft.applicationUrl, "https://careers.example.sa/coop/apply");
  assert.equal(draft.applicationMethod, "website");
  assert.equal(draft.sourceUrl, "https://careers.example.sa/coop/apply", "first link in pasted text is kept as the source");
  assert.deepEqual(warnings, []);
  assert.ok(fakeClient.last.input.includes("Reference date: 2026-12-01"));
  assert.equal(fakeClient.last.store, false);

  // Accepted: conditions, benefits and duration arrive as clean separate points.
  const styled = buildDraft({ ...parsed, note: "يعمل المتدرب مع فريق تقنية المعلومات.",
    requirements: ["• طالب في الفصل الأخير ✅.", "2) معدل لا يقل عن 3.5 من 5!", "**إجادة Excel**", "طالب في الفصل الأخير", ""],
    benefits: ["- مكافأة شهرية 🎉"], duration: "6 أشهر." }, { advert, cities, majors, now });
  assert.deepEqual(styled.draft.requirements, ["طالب في الفصل الأخير", "معدل لا يقل عن 3.5 من 5", "إجادة Excel"]);
  assert.deepEqual(styled.draft.benefits, ["مكافأة شهرية"]);
  assert.equal(styled.draft.duration, "6 أشهر");
  assert.equal(styled.draft.note, "يعمل المتدرب مع فريق تقنية المعلومات.");
  // Rejected: missing or malformed lists never break the draft.
  assert.deepEqual(buildDraft({ ...parsed, requirements: "نص", benefits: null }, { advert, cities, majors, now }).draft.requirements, []);
  assert.equal(draft.duration, "");

  // Rejected: invented link/email, values outside the allowed lists, malformed dates.
  const invented = buildDraft({ ...parsed, applicationUrl: "https://evil.example/apply", applicationEmail: "made-up@example.com",
    cities: ["الرياض", "دبي"], majorCategories: ["الطب"], deadline: "15/12/2026", isCooperativeTraining: false },
  { advert, sourceUrl: "", cities, majors, now });
  assert.equal(invented.draft.applicationUrl, "");
  assert.equal(invented.draft.applicationMethod, "");
  assert.deepEqual(invented.draft.cities, ["الرياض"]);
  assert.deepEqual(invented.draft.majorCategories, []);
  assert.equal(invented.draft.deadline, "");
  assert.ok(invented.warnings.some((w) => w.includes("لا يبدو تدريبًا تعاونيًا")));
  assert.ok(invented.warnings.some((w) => w.includes("رابط أو بريد التقديم")));

  // Email-only adverts become a mailto application; a passed deadline is flagged.
  const emailOnly = buildDraft({ ...parsed, applicationUrl: "", deadline: "2026-11-01", allMajors: true }, { advert, sourceUrl: "", cities, majors, now });
  assert.equal(emailOnly.draft.applicationUrl, "mailto:coop@example.sa");
  assert.equal(emailOnly.draft.applicationMethod, "email");
  assert.equal(emailOnly.draft.allMajors, true);
  assert.deepEqual(emailOnly.draft.majorCategories, []);
  assert.ok(emailOnly.warnings.some((w) => w.includes("قد انتهى")));
  // No application link in the advert: fall back to the page the admin pasted.
  const fallback = buildDraft({ ...parsed, applicationUrl: "", applicationEmail: "" }, { advert, sourceUrl: "https://www.linkedin.com/posts/abc", cities, majors, now });
  assert.equal(fallback.draft.applicationMethod, "linkedin");

  // Reading the advert: links are fetched, login walls and thin pages ask for pasted text.
  const html = `<html><head><title>Co-op Program</title><meta name="description" content="Cooperative training in Riyadh"></head>
    <body><nav>Menu</nav><main><h1>Co-op Program 2027</h1><p>${"Open to university students in Saudi Arabia. ".repeat(4)}</p></main><script>var x=1</script></body></html>`;
  const read = await readAdvert({ text: "https://careers.example.sa/jobs/1" }, { fetcher: async () => ({ status: 200, finalUrl: "https://careers.example.sa/jobs/1", text: html, contentType: "text/html" }) });
  assert.equal(read.sourceUrl, "https://careers.example.sa/jobs/1");
  assert.ok(read.advert.includes("Co-op Program 2027") && !read.advert.includes("var x") && !read.advert.includes("Menu"));
  await assert.rejects(readAdvert({ url: "https://www.linkedin.com/jobs/view/1" }), (e) => e.status === 422 && e.message.includes("تسجيل دخول"));
  await assert.rejects(readAdvert({ url: "https://x.example/1" }, { fetcher: async () => ({ status: 200, text: "<html><body><div id=root></div></body></html>", contentType: "text/html" }) }), (e) => e.status === 422);
  await assert.rejects(readAdvert({ url: "https://x.example/1" }, { fetcher: async () => ({ status: 403, text: "" }) }), (e) => e.status === 422);
  await assert.rejects(readAdvert({ text: "قصير" }), (e) => e.status === 400);
  assert.ok(htmlToText('<script type="application/ld+json">{"@type":"JobPosting","title":"COOP"}</script><body>x</body>').includes("JobPosting"));

  // Fetch safety: http is upgraded, redirects are followed, non-443 ports are refused.
  const hops = [];
  const page = await fetchPage("http://a.example/x", { request: async (url) => { hops.push(url.href);
    return hops.length === 1 ? { status: 302, headers: { location: "/y" } } : { status: 200, headers: { "content-type": "text/html" }, text: "ok" }; } });
  assert.deepEqual(hops, ["https://a.example/x", "https://a.example/y"]);
  assert.equal(page.finalUrl, "https://a.example/y");
  assert.equal((await fetchPage("https://a.example:8443/x", { request: async () => { throw new Error("must not be called"); } })).error, "UNSUPPORTED_URL");
  await assert.rejects(fetchPage("ftp://a.example/x"), (e) => e.status === 400);

  // Link check classification: only removal or explicit closure counts.
  const ok = (text, finalUrl = "https://c.example/jobs/1") => ({ status: 200, finalUrl, text: `<body><main>${text}</main></body>` });
  assert.equal(classifyPage(ok("Apply now for our co-op program"), "https://c.example/jobs/1").state, "ok");
  assert.equal(classifyPage({ status: 404, finalUrl: "https://c.example/jobs/1", text: "" }, "https://c.example/jobs/1").state, "gone");
  assert.equal(classifyPage({ status: 410, finalUrl: "x", text: "" }, "https://c.example/jobs/1").state, "gone");
  for (const status of [401, 403, 429, 500, 503]) assert.equal(classifyPage({ status, finalUrl: "x", text: "" }, "https://c.example/jobs/1").state, "unreachable");
  assert.equal(classifyPage({ error: "REDIRECT_LIMIT" }, "https://c.example/jobs/1").state, "unreachable");
  for (const text of ["انتهى التقديم على البرنامج", "تم إغلاق التسجيل", "التقديم مغلق حاليًا", "This job is no longer accepting applications",
    "Applications are now closed", "This position has been filled", "The job posting has expired"]) {
    const result = classifyPage(ok(text), "https://c.example/jobs/1");
    assert.equal(result.state, "closed", text); assert.ok(result.evidence.length > 0);
  }
  assert.equal(classifyPage(ok("يغلق التقديم يوم 15 ديسمبر"), "https://c.example/jobs/1").state, "ok", "a future closing date is not closed");
  assert.equal(classifyPage(ok("Welcome", "https://c.example/"), "https://c.example/jobs/1").state, "closed", "redirect to the homepage");
  assert.equal(classifyPage(ok("Welcome", "https://c.example/"), "https://c.example/").state, "ok", "homepage links are not flagged");

  // Auto-close needs "gone" on two separate days; anything else never closes.
  const first = nextLinkState({}, { state: "gone" }, now);
  assert.deepEqual([first.goneDays, first.autoClose], [1, false]);
  const sameDay = nextLinkState(first, { state: "gone" }, new Date(now.getTime() + 3600000));
  assert.deepEqual([sameDay.goneDays, sameDay.autoClose], [1, false], "a retry the same day does not count");
  const nextDay = nextLinkState(first, { state: "gone" }, new Date(now.getTime() + 24 * 3600000));
  assert.deepEqual([nextDay.goneDays, nextDay.autoClose], [2, true]);
  assert.equal(nextLinkState(first, { state: "ok" }, now).goneDays, 0, "a working page resets the count");
  assert.equal(nextLinkState(first, { state: "unreachable" }, now).autoClose, false);
  assert.equal(nextLinkState({ goneDays: 5 }, { state: "closed" }, now).autoClose, false);

  // Which link is checked: application link first, never login-walled or mailto links.
  assert.equal(linkFor({ applicationUrl: "https://c.example/apply", sourceUrl: "https://c.example/post" }), "https://c.example/apply");
  assert.equal(linkFor({ applicationUrl: "mailto:hr@c.example", sourceUrl: "https://c.example/post" }), "https://c.example/post");
  assert.equal(linkFor({ applicationUrl: "https://www.linkedin.com/jobs/view/1", sourceUrl: "" }), "");
  assert.equal(linkFor({ applicationUrl: "", sourceUrl: "" }), "");

  // Daily run with in-memory doubles.
  const Opportunity = require("../models/Opportunity");
  const State = require("../models/OpportunityLinkCheckState");
  const { createOpportunityLinkChecker } = require("../services/opportunityLinkCheck");
  const writes = {}; let changed = 0, leaseFree = true;
  State.updateOne = async () => ({});
  State.findOneAndUpdate = async () => (leaseFree ? { _id: "link-check" } : null);
  const chain = (rows) => ({ select() { return this; }, sort() { return this; }, limit() { return this; }, lean: async () => rows });
  Opportunity.find = () => chain([
    { _id: "gone2", applicationUrl: "https://c.example/gone2", linkCheck: { goneDays: 1, lastGoneAt: new Date(now.getTime() - 24 * 3600000) } },
    { _id: "gone1", applicationUrl: "https://c.example/gone1" },
    { _id: "closed", applicationUrl: "https://c.example/closed", linkCheck: { keptOpenAt: new Date("2026-11-20") } },
    { _id: "fine", applicationUrl: "https://c.example/fine", linkCheck: { goneDays: 1, keptOpenAt: new Date("2026-11-20") } },
    { _id: "blocked", applicationUrl: "https://c.example/blocked" },
    { _id: "throws", applicationUrl: "https://c.example/throws" },
    { _id: "mail", applicationUrl: "mailto:hr@c.example" },
  ]);
  Opportunity.updateOne = async (filter, update) => { writes[filter._id] = update.$set; return {}; };
  const pages = { gone2: { status: 404 }, gone1: { status: 404 }, closed: { status: 200, text: "<main>انتهى التقديم</main>" },
    fine: { status: 200, text: "<main>Apply now</main>" }, blocked: { status: 403 } };
  const checker = createOpportunityLinkChecker({ onChange: () => { changed++; }, log: { error() {} },
    fetcher: async (url) => { const key = url.split("/").pop(); if (key === "throws") throw new Error("REQUEST_TIMEOUT"); return { finalUrl: url, text: "", ...pages[key] }; } });
  const summary = await checker.run({ now });
  assert.deepEqual(summary, { checked: 6, ok: 1, closedSuggested: 1, autoClosed: 1, unreachable: 3, skipped: 1 });
  assert.equal(writes.gone2.status, "expired");
  assert.equal(writes.gone1.status, undefined, "first removal only counts");
  assert.equal(writes.gone1["linkCheck.goneDays"], 1);
  assert.equal(writes.closed.status, undefined, "closed wording is only suggested");
  assert.equal("linkCheck.keptOpenAt" in writes.closed, false, "an earlier keep-open decision is respected");
  assert.equal(writes.fine["linkCheck.goneDays"], 0);
  assert.equal(writes.fine["linkCheck.keptOpenAt"], null);
  assert.equal(writes.blocked.status, undefined);
  assert.equal(writes.throws["linkCheck.state"], "unreachable");
  assert.equal(writes.mail, undefined);
  assert.equal(changed, 1);
  leaseFree = false;
  assert.deepEqual(await checker.run({ now }), { skipped: "BUSY" });

  // Admin decisions.
  const decisions = [];
  Opportunity.findOneAndUpdate = (filter, update) => { decisions.push([filter, update.$set]); return chain({ _id: filter._id, status: update.$set.status || "active" }); };
  const id = "0123456789abcdef01234567";
  await checker.decide(id, "close"); await checker.decide(id, "keep", { now }); await checker.decide(id, "reopen", { now });
  assert.deepEqual(decisions[0], [{ _id: id, status: "active" }, { status: "expired" }]);
  assert.deepEqual(decisions[1][1], { "linkCheck.keptOpenAt": now });
  assert.equal(decisions[2][1].status, "active");
  assert.equal(decisions[2][0].status, "expired");
  await assert.rejects(checker.decide(id, "delete"), (e) => e.status === 400);
  await assert.rejects(checker.decide("not-an-id", "close"), (e) => e.status === 400);
  Opportunity.findOneAndUpdate = () => chain(null);
  await assert.rejects(checker.decide(id, "close"), (e) => e.status === 404);

  console.log("Opportunity quick add + link check PASS: grounded extraction, rejected inventions, safe fetch, closure rules, two-day auto-close.");
})().catch((error) => { console.error(error); process.exitCode = 1; });
