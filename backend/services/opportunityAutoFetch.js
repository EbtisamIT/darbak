const crypto = require("crypto");
const cheerio = require("cheerio");
const mongoose = require("mongoose");
const { extractOpportunityDraft, fetchPage, htmlToText, parseUrl } = require("./opportunityQuickAdd");
const { classifyPage } = require("./opportunityLinkCheck");

// Daily automatic sourcing: search the open web for cooperative-training
// adverts from the past month, read each page with the quick-add extraction,
// and add what Darbak does not have yet.
// - new organisation + official application link + clear conditions → published
// - anything less certain → saved as a draft for a one-click admin decision
// - organisation already listed, expired deadline, closed page → skipped

const RUN_EVERY_MS = 20 * 3600000;
const LEASE_MS = 45 * 60000;
const MAX_PAGES = 60;
const MAX_CREATED = 20;
// Large employers first: when a run finds more pages than it can read, the
// earlier queries win.
const QUERIES = [
  '"تدريب تعاوني" أرامكو OR سابك OR معادن OR "السعودية للكهرباء"', '"تدريب تعاوني" stc OR موبايلي OR زين OR سدايا OR "علم"',
  '"تدريب تعاوني" "البنك الأهلي" OR الراجحي OR "بنك الرياض" OR الإنماء OR "البنك المركزي"', '"تدريب تعاوني" نيوم OR "صندوق الاستثمارات" OR القدية OR روشن OR "البحر الأحمر"',
  '"تدريب تعاوني" وزارة OR هيئة فتح باب التقديم', '"تدريب تعاوني" "الخطوط السعودية" OR "طيران الرياض" OR سار OR "المياه الوطنية" OR أكوا',
  '"تدريب تعاوني" تقديم', '"التدريب التعاوني" فتح باب التقديم', '"برنامج التدريب التعاوني" 2027', '"تعلن" "التدريب التعاوني" لطلاب وطالبات الجامعات',
  'فرصة "تدريب تعاوني" الرياض', 'فرصة "تدريب تعاوني" جدة', '"تدريب تعاوني" الدمام OR الخبر OR الجبيل OR الظهران', '"تدريب تعاوني" مكة OR المدينة OR القصيم OR أبها OR تبوك',
  '"تدريب تعاوني" طلاب الجامعات إعلان', '"تدريب تعاوني" هندسة OR حاسب OR "تقنية المعلومات"', '"تدريب تعاوني" محاسبة OR مالية OR "موارد بشرية" OR تسويق OR قانون',
  '"تدريب تعاوني" بمكافأة', '"تدريب تعاوني" عن بعد',
  '"COOP training" Saudi Arabia apply', '"co-op trainee" Saudi', '"cooperative training program" Saudi 2027', "coop trainee Riyadh", "coop program Jeddah students",
  '"co-op program" Saudi engineering OR finance OR IT students',
];
// The past month, not the past week: pages already read are never read again,
// so the wider window only adds adverts that search engines indexed late.
const FRESHNESS = "pm";
const NOT_ADVERT_HOSTS = /(?:^|\.)(?:linkedin\.com|x\.com|twitter\.com|t\.me|telegram\.me|facebook\.com|instagram\.com|tiktok\.com|youtube\.com|snapchat\.com|wikipedia\.org|darbak\.space)$/i;
const NOT_APPLY_HOSTS = /(?:^|\.)(?:x\.com|twitter\.com|t\.me|telegram\.me|facebook\.com|instagram\.com|tiktok\.com|youtube\.com|snapchat\.com|whatsapp\.com|wa\.me|pinterest\.com|google\.com|apple\.com|wikipedia\.org)$/i;
const HINT = /co-?op|cooperative training|تدريب تعاوني|التدريب التعاوني/i;
// Programmes that sit beside co-op adverts on the same sites but are not co-op:
// diplomas, courses, Tamheer, graduate programmes and jobs.
const NOT_COOP_TITLE = /دبلوم|دور[ةه]|دورات|تمهير|وظيف[ةه]|وظائف|توظيف|حديثي التخرج|معسكر|diploma|bootcamp|tamheer|graduate program|vacanc|job opening/i;
const isCoopDraft = (draft) => HINT.test(draft.title || "") || !NOT_COOP_TITLE.test(draft.title || "");

const hash = (value) => crypto.createHash("sha1").update(value).digest("hex");
const host = (value) => parseUrl(value)?.hostname.replace(/^www\./, "") || "";

// "الهيئة السعودية للمقيّمين المعتمدين (تقييم)" and "هيئة المقيمين المعتمدين" must meet,
// so names are compared by their distinctive words, not letter by letter.
// Aliases ("وقاء", "Aramco") count as names of their own.
const LEGAL_FORMS = new Set(["شركه", "مؤسسه", "company", "co", "ltd", "llc", "the", "of", "for", "and"]);
const GENERIC_WORDS = new Set(["هيئه", "مركز", "وزاره", "بنك", "مجموعه", "سعوديه", "سعودي", "عامه", "وطنيه", "وطني", "عربيه", "group", "holding", "saudi", "arabia", "ksa", "bank"]);
function organizationKey(name = "") {
  return String(name).split(/[|()«»"]|\s[-–—]\s/).map((part) => {
    const words = part.replace(/[\u064B-\u0652\u0640\u200e\u200f]/g, "").replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").toLowerCase()
      .split(/[^\p{L}\p{N}]+/u)
      .map((word) => word.replace(/^(?:وال|بال|لل|ال)(?=\p{L}{3})/u, ""))
      .filter((word) => word && !LEGAL_FORMS.has(word));
    return [...new Set(words)].sort().join(" ");
  }).filter(Boolean).join("|");
}
function sameName(a, b) {
  if (a === b) return true;
  const one = a.split(" "), two = b.split(" ");
  const [small, large] = one.length <= two.length ? [one, new Set(two)] : [two, new Set(one)];
  const shared = small.filter((word) => large.has(word)).length;
  if (small.length === 1) return shared === 1 && small[0].length >= 4 && !GENERIC_WORDS.has(small[0]);
  return shared / small.length >= 0.75;
}
function sameOrganization(a, b) {
  if (!a || !b) return false;
  return a.split("|").some((x) => b.split("|").some((y) => sameName(x, y)));
}
// Shared application systems say nothing about which organisation is hiring.
const SHARED_APPLY_HOSTS = /(?:^|\.)(?:google\.com|forms\.gle|office\.com|microsoft\.com|linkedin\.com|oraclecloud\.com|myworkdayjobs\.com|successfactors\.(?:com|eu)|greenhouse\.io|lever\.co|smartrecruiters\.com|workable\.com|ashbyhq\.com|recruitee\.com|typeform\.com|jotform\.com|bit\.ly|taleo\.net)$/i;
const applyHost = (value) => { const h = host(value); return h && !SHARED_APPLY_HOSTS.test(h) ? h : ""; };

// Outbound links only: the advert's own site menus are never an application link.
function pageLinks(html, pageUrl) {
  const $ = cheerio.load(html || ""), own = host(pageUrl), seen = new Set(), links = [];
  $("a[href]").each((_, el) => {
    const url = parseUrl((() => { try { return new URL($(el).attr("href"), pageUrl).href; } catch { return ""; } })());
    if (!url || url.protocol !== "https:") return;
    const linkHost = url.hostname.replace(/^www\./, "");
    if (linkHost === own || NOT_APPLY_HOSTS.test(linkHost) || seen.has(url.href)) return;
    seen.add(url.href);
    links.push({ text: $(el).text().replace(/\s+/g, " ").trim().slice(0, 80), href: url.href });
  });
  return links.slice(0, 40);
}

// The organisation's own icon from its application page; shared form/ATS hosts would give the wrong brand.
function pageLogo(html, pageUrl) {
  if (!applyHost(pageUrl)) return "";
  const $ = cheerio.load(html || "");
  const pick = (selector) => $(selector).map((_, el) => $(el).attr("href")).get()
    .map((href) => { try { return new URL(href, pageUrl); } catch { return null; } })
    .find((url) => url && url.protocol === "https:" && /\.(?:png|svg|webp|jpe?g)$/i.test(url.pathname))?.href || "";
  return pick("link[rel~='apple-touch-icon']") || pick("link[rel~='icon']");
}

// The manual form selects every specialty of a chosen category; learn that mapping from saved opportunities.
function specialtiesByCategory(rows = []) {
  const map = new Map();
  for (const row of rows) {
    if (row.majorCategories?.length !== 1) continue;
    const set = map.get(row.majorCategories[0]) || new Set();
    (row.specialties || []).forEach((name) => name && set.add(name));
    map.set(row.majorCategories[0], set);
  }
  return map;
}

// Same shape the admin produces by hand: categories with their specialties, audience and mode filled.
function completeDraft(draft, taxonomy = new Map()) {
  const { allMajors, ...fields } = draft;
  let specialties = allMajors ? [] : fields.specialties || [];
  const majorCategories = allMajors ? [] : fields.majorCategories || [];
  if (!allMajors && !specialties.length) specialties = [...new Set(majorCategories.flatMap((category) => [...(taxonomy.get(category) || [])]))];
  return { ...fields, majorCategories, specialties, targetAudience: fields.targetAudience || "all",
    trainingMode: fields.trainingMode || (fields.cities?.length ? "onsite" : "") };
}

function advertText(page, pageUrl) {
  const links = pageLinks(page.text, pageUrl);
  return `${htmlToText(page.text).slice(0, 9000)}${links.length ? `\n\nروابط خارجية في الصفحة:\n${links.map((l) => `- ${l.text || "رابط"}: ${l.href}`).join("\n")}` : ""}`;
}

// One advert is usually republished by several sites; keep the best copy per organisation.
function pickBest(found) {
  const groups = [];
  for (const item of found) {
    const sameApply = (other) => item.official && other.official && other.draft.applicationUrl === item.draft.applicationUrl;
    const group = groups.find((g) => sameOrganization(g.key, item.key) || g.items.some(sameApply));
    if (group) group.items.push(item); else groups.push({ key: item.key, items: [item] });
  }
  const score = (i) => (i.official ? 8 : 0) + (i.draft.deadline ? 3 : 0) + Math.min(i.draft.requirements.length, 8) / 2 + (i.draft.cities.length ? 1 : 0);
  return groups.map((g) => {
    const best = g.items.slice().sort((a, b) => score(b) - score(a))[0];
    const sources = [...new Set(g.items.map((i) => i.url))];
    return { ...best, sources, siteCount: new Set(g.items.map((i) => host(i.url))).size };
  });
}

// Same name or same application link → the same opportunity. Same careers site only → probably the
// same organisation under another name, so it is never published without a look.
function matchExisting(item, existing) {
  const link = item.official ? item.draft.applicationUrl : "", site = item.official ? applyHost(item.draft.applicationUrl) : "";
  const same = existing.filter((o) => sameOrganization(o.key, item.key) || (link && o.applicationUrl === link));
  const sameSite = site ? existing.filter((o) => applyHost(o.applicationUrl) === site) : [];
  return { knownActive: same.some((o) => o.status !== "expired"), knownAny: same.length > 0 || sameSite.length > 0 };
}

function decide(item, { knownActive, knownAny }) {
  if (knownActive) return "skip_listed";
  const confident = item.official && item.draft.requirements.length >= 2 && (item.siteCount >= 2 || Boolean(item.draft.deadline));
  return confident && !knownAny ? "publish" : "draft";
}

function createOpportunityAutoFetcher({ sanitize, onChange = () => {}, search, fetcher = fetchPage, extract = extractOpportunityDraft, log = console, useShared = false } = {}) {
  const Opportunity = require("../models/Opportunity");
  const State = require("../models/OpportunityLinkCheckState");
  const Seen = require("../models/OpportunityAutoFetchSeen");
  const owner = crypto.randomUUID();
  // Off unless explicitly enabled: every found opportunity waits for the admin.
  const autoPublish = () => process.env.OPPORTUNITY_AUTO_FETCH_PUBLISH === "on";
  search = search || require("./opportunityDiscovery/searchProviders/braveSearchProvider").searchOpportunityUrls;

  async function run({ now = new Date() } = {}) {
    await State.updateOne({ _id: "auto-fetch" }, { $setOnInsert: { lastRunAt: null } }, { upsert: true }).catch((e) => { if (e.code !== 11000) throw e; });
    const lease = await State.findOneAndUpdate({ _id: "auto-fetch", $or: [{ leaseUntil: null }, { leaseUntil: { $lt: now } }] },
      { $set: { leaseUntil: new Date(now.getTime() + LEASE_MS), leaseOwner: owner } }, { new: true });
    if (!lease) return { skipped: "BUSY" };
    if (useShared) {
      try {
        if (process.env.AUTO_APPLY_REAL_SEND_ENABLED !== "false") return { status: "failed", error: "SHADOW_GUARD_ACTIVE" };
        const summary = await require("./sharedOpportunityDiscovery").collectSharedOpportunityDiscovery({ now });
        await State.updateOne({ _id: "auto-fetch", leaseOwner: owner }, { $set: { lastRunAt: now, lastSummary: summary } });
        return summary;
      } finally {
        await State.updateOne({ _id: "auto-fetch", leaseOwner: owner }, { $set: { leaseUntil: null } });
      }
    }
    const summary = { searched: 0, pages: 0, adverts: 0, alreadyListed: 0, published: 0, drafts: 0, error: "" };
    try {
      const byUrl = new Map();
      for (const query of QUERIES) {
        try {
          for (const row of await search(query, { limit: 20, freshness: FRESHNESS })) {
            if (!byUrl.has(row.url) && !NOT_ADVERT_HOSTS.test(row.domain || "") && HINT.test(`${row.title} ${row.description}`)) byUrl.set(row.url, row);
          }
          summary.searched++;
        } catch (error) {
          summary.error = error.code || "SEARCH_FAILED";
          if (/NOT_CONFIGURED|AUTH_FAILED|RATE_LIMITED/.test(summary.error)) break;
        }
        await new Promise((resolve) => setTimeout(resolve, 1100));
      }
      const seen = new Set((await Seen.find({ _id: { $in: [...byUrl.keys()].map(hash) } }).select("_id").lean()).map((row) => row._id));
      const fresh = [...byUrl.values()].filter((row) => !seen.has(hash(row.url))).slice(0, MAX_PAGES);
      const [cityOptions, majorOptions, specialtyOptions, taxonomyRows] = await Promise.all([Opportunity.distinct("cities"), Opportunity.distinct("majorCategories"),
        Opportunity.distinct("specialties"), Opportunity.find({ majorCategories: { $size: 1 }, "specialties.0": { $exists: true } }).select("majorCategories specialties").lean()]);
      const taxonomy = specialtiesByCategory(taxonomyRows);
      const today = now.toISOString().slice(0, 10), found = [];
      for (const row of fresh) {
        summary.pages++;
        await Seen.updateOne({ _id: hash(row.url) }, { $set: { at: now } }, { upsert: true });
        try {
          const page = await fetcher(row.url);
          if (classifyPage(page, row.url).state !== "ok") continue;
          const { draft, warnings } = await extract({ text: advertText(page, row.url), url: row.url,
            cityOptions: cityOptions.filter(Boolean), majorOptions: majorOptions.filter(Boolean), specialtyOptions: specialtyOptions.filter(Boolean) }, { now });
          if (warnings.some((w) => /لا يبدو تدريبًا تعاونيًا|اسم الجهة/.test(w)) || !isCoopDraft(draft) || (draft.deadline && draft.deadline < today)) continue;
          const key = organizationKey(draft.organizationName);
          if (!key) continue;
          const official = /^https:/.test(draft.applicationUrl) && host(draft.applicationUrl) !== host(row.url);
          found.push({ url: row.url, key, draft, official });
        } catch (error) { log.warn?.("Opportunity auto fetch page skipped:", row.domain, error.message); }
      }
      summary.adverts = found.length;
      const existing = (await Opportunity.find({}).select("organizationName status applicationUrl logoUrl").sort({ createdAt: -1 }).lean())
        .map((o) => ({ key: organizationKey(o.organizationName), status: o.status, applicationUrl: o.applicationUrl, logoUrl: o.logoUrl }));
      for (const item of pickBest(found)) {
        const { knownActive, knownAny } = matchExisting(item, existing);
        const action = decide(item, { knownActive, knownAny });
        if (action === "skip_listed") { summary.alreadyListed++; continue; }
        if (summary.published + summary.drafts >= MAX_CREATED) break;
        const publish = action === "publish" && autoPublish();
        // Open the organisation's own page once: a closed or removed page is dropped, and it supplies the logo.
        let logoUrl = existing.find((o) => o.logoUrl && sameOrganization(o.key, item.key))?.logoUrl || "";
        if (item.official) {
          const page = await fetcher(item.draft.applicationUrl).catch(() => null);
          const state = classifyPage(page, item.draft.applicationUrl).state;
          if (state === "closed" || state === "gone") { summary.closed = (summary.closed || 0) + 1; continue; }
          if (!logoUrl && state === "ok") logoUrl = pageLogo(page.text, page.finalUrl || item.draft.applicationUrl);
        }
        const payload = sanitize({ ...completeDraft(item.draft, taxonomy), logoUrl,
          sourceUrl: item.url, status: publish ? "active" : "draft", sourceType: "admin" });
        await Opportunity.create({ ...payload, autoFetch: { foundAt: now, sources: item.sources.slice(0, 8), official: item.official,
          repeatOrganization: knownAny, publishedAt: publish ? now : null } });
        existing.push({ key: item.key, status: payload.status, applicationUrl: payload.applicationUrl });
        if (publish && payload.status === "active") summary.published++; else summary.drafts++;
      }
      await State.updateOne({ _id: "auto-fetch" }, { $set: { lastRunAt: now, lastSummary: summary } });
      if (summary.published) onChange();
      return summary;
    } finally {
      await State.updateOne({ _id: "auto-fetch", leaseOwner: owner }, { $set: { leaseUntil: null } });
    }
  }

  const runIfDue = async ({ now = new Date() } = {}) => {
    if (mongoose.connection.readyState !== 1) return { skipped: "DATABASE_NOT_CONNECTED" };
    const state = await State.findById("auto-fetch").lean();
    if (state?.lastRunAt && now - new Date(state.lastRunAt) < RUN_EVERY_MS) return { skipped: "NOT_DUE" };
    return run({ now });
  };
  const safe = (fn) => (...args) => fn(...args).catch((error) => { log.error("Opportunity auto fetch failed:", error.message); return { error: "AUTO_FETCH_FAILED" }; });

  // Render's free plan sleeps; the run also starts when an admin opens the list.
  function start() {
    if (useShared) return () => {};
    const first = setTimeout(safe(runIfDue), 4 * 60000); first.unref?.();
    const timer = setInterval(safe(runIfDue), 3600000); timer.unref?.();
    return () => { clearTimeout(first); clearInterval(timer); };
  }

  async function status() {
    const [state, drafts, published] = await Promise.all([
      State.findById("auto-fetch").select("lastRunAt lastSummary leaseUntil").lean(),
      Opportunity.find({ status: "draft", "autoFetch.foundAt": { $ne: null }, "autoFetch.reviewedAt": null }).sort({ "autoFetch.foundAt": -1 }).limit(40).lean(),
      Opportunity.find({ status: "active", "autoFetch.publishedAt": { $gte: new Date(Date.now() - 14 * 86400000) }, "autoFetch.reviewedAt": null })
        .select("title organizationName applicationUrl sourceUrl deadline autoFetch").sort({ "autoFetch.publishedAt": -1 }).limit(40).lean(),
    ]);
    const running = Boolean(state?.leaseUntil && new Date(state.leaseUntil) > new Date());
    const due = !useShared && (!state?.lastRunAt || Date.now() - new Date(state.lastRunAt) >= RUN_EVERY_MS);
    if (due && !running) setImmediate(safe(runIfDue));
    return { lastRunAt: state?.lastRunAt || null, lastSummary: state?.lastSummary || null, running: running || due, shared: useShared, autoPublish: !useShared && autoPublish(), drafts, published };
  }

  async function review(id, action, { now = new Date() } = {}) {
    if (!mongoose.isObjectIdOrHexString(id)) { const e = new Error("معرف غير صالح."); e.status = 400; throw e; }
    const updates = {
      publish: [{ _id: id, status: "draft" }, { $set: { status: "active", "autoFetch.reviewedAt": now } }],
      dismiss: [{ _id: id, status: "draft" }, { $set: { "autoFetch.reviewedAt": now } }],
      unpublish: [{ _id: id, status: "active" }, { $set: { status: "draft", "autoFetch.reviewedAt": now } }],
      keep: [{ _id: id, status: "active" }, { $set: { "autoFetch.reviewedAt": now } }],
    }[action];
    if (!updates) { const e = new Error("إجراء غير معروف."); e.status = 400; throw e; }
    const row = await Opportunity.findOneAndUpdate({ ...updates[0], "autoFetch.foundAt": { $ne: null } }, updates[1], { new: true }).select("title status").lean();
    if (!row) { const e = new Error("الفرصة غير موجودة أو تغيّرت حالتها. حدّثي الصفحة."); e.status = 404; throw e; }
    if (action !== "dismiss" && action !== "keep") onChange();
    return row;
  }

  return { run: safe(run), runIfDue: safe(runIfDue), start, status, review };
}

module.exports = { createOpportunityAutoFetcher, pageLogo, specialtiesByCategory, completeDraft, organizationKey, sameOrganization, matchExisting, pageLinks, advertText, pickBest, decide, isCoopDraft, QUERIES };
