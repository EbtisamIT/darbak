// Read-only, capped comparison. Search results are shared so providers see eight
// requests total. The two existing extraction paths inspect independently.
const fs = require("node:fs");
const mongoose = require("mongoose");
const { parse } = require("dotenv");
const { search } = require("../services/opportunityDiscovery/searchProviders/braveSearchProvider");
const { extractOpportunityDraft, fetchPage } = require("../services/opportunityQuickAdd");
const { classifyPage } = require("../services/opportunityLinkCheck");
const { advertText, isCoopDraft, organizationKey, pickBest, matchExisting, QUERIES } = require("../services/opportunityAutoFetch");
const { runAutoApplySupplyDiscovery } = require("../services/autoApplySupplyCollector");
const { relevantSearchResult, publicSearchUrl } = require("../services/autoApplySupplyDynamicSearch");
const { geographyClass } = require("../services/autoApplySupplyResolution");
const { normalize, matchOpportunity } = require("../services/opportunityCandidateData");

const queries = [QUERIES[0], QUERIES[1], QUERIES[4], QUERIES[7], QUERIES[10], QUERIES[19],
  '"internship" Saudi Arabia students', '"summer training" Saudi Arabia'];
const options = { freshness: "pm", limit: 8 };
const maxPages = 12;
const officialRole = (row) => ["OFFICIAL_EMPLOYER", "OFFICIAL_ATS"].includes(row.sourceRole);
const label = (row) => [normalize(row.companyName), normalize(row.opportunityTitle), row.trainingType].join("|");

async function run() {
  const disk = process.argv[2] ? parse(fs.readFileSync(process.argv[2])) : {};
  for (const key of ["BRAVE_SEARCH_API_KEY", "OPENAI_API_KEY", "OPENAI_OPPORTUNITY_MODEL", "OPENAI_EXPERIENCE_REWARD_MODEL"]) {
    if (!process.env[key] && disk[key]) process.env[key] = disk[key];
  }
  if (!process.env.BRAVE_SEARCH_API_KEY) throw new Error("SEARCH_PROVIDER_NOT_CONFIGURED");
  const now = new Date();
  const floor = +now - 31 * 86400000;
  const cache = new Map();
  let searchFailures = 0;
  for (const query of queries) {
    try { cache.set(query, await search(query, options)); }
    catch (err) {
      searchFailures += 1;
      console.error("SEARCH", /^(SEARCH_[A-Z0-9_]+)$/.test(err.code) ? err.code : "READ_FAILED");
      if (/AUTH_FAILED|RATE_LIMITED/.test(err.code)) break;
    }
    await new Promise((resolve) => setTimeout(resolve, 1100));
  }
  const raw = [...cache.values()].flat();
  const staleHint = (row) => row.publishedAt && +new Date(row.publishedAt) < floor;
  const scoped = raw.filter((row) => relevantSearchResult(row) && publicSearchUrl(row.url) && !staleHint(row));
  const unique = [...new Map(scoped.map((row) => [row.url, row])).values()];
  let published, inbox;
  if (disk.MONGO_URI) {
    try {
      await mongoose.connect(disk.MONGO_URI, { autoCreate: false, autoIndex: false, serverSelectionTimeoutMS: 6500 });
      [published, inbox] = await Promise.all([
        require("../models/Opportunity").find().select("organizationName title status cities city deadline applicationUrl sourceUrl keywords").lean(),
        require("../models/OpportunityCandidate").find({ isDemo: { $ne: true } }).select("company title cities deadline applicationUrl sourceUrl programType status").lean(),
      ]);
    } catch { console.error("INVENTORY_READ_UNAVAILABLE"); }
    finally { await mongoose.disconnect(); }
  }
  const legacy = async () => {
    const found = [];
    let fetchFailures = 0, extractionFailures = 0, stale = 0;
    const readable = unique.filter((row) => /co-?op|cooperative training|تدريب تعاوني|التدريب التعاوني/i.test(row.title + " " + row.description) &&
      !/(?:^|\.)(?:linkedin\.com|x\.com|twitter\.com|t\.me|telegram\.me|facebook\.com|instagram\.com|tiktok\.com|youtube\.com|snapchat\.com|wikipedia\.org|darbak\.space)$/i.test(row.domain));
    for (const row of readable.slice(0, maxPages)) {
      let page;
      try {
        page = await fetchPage(row.url);
        const state = classifyPage(page, row.url).state;
        if (state === "closed" || state === "gone") { stale += 1; continue; }
        if (state !== "ok") { fetchFailures += 1; continue; }
      } catch { fetchFailures += 1; continue; }
      try {
        const evidence = advertText(page, row.url);
        const { draft, warnings } = await extractOpportunityDraft({ text: evidence, url: row.url }, { now });
        if (warnings.some((warning) => /لا يبدو تدريبًا تعاونيًا|اسم الجهة/.test(warning)) || !isCoopDraft(draft) ||
          geographyClass({ title: draft.title, evidence }) === "NON_SAUDI") continue;
        if (draft.deadline && draft.deadline < now.toISOString().slice(0, 10)) { stale += 1; continue; }
        const key = organizationKey(draft.organizationName);
        if (!key) continue;
        const destination = publicSearchUrl(draft.applicationUrl);
        found.push({ url: row.url, key, draft, official: Boolean(destination &&
          new URL(destination).hostname.replace(/^www\./, "") !== row.domain.replace(/^www\./, "")) });
      } catch { extractionFailures += 1; }
    }
    const picked = pickBest(found);
    const known = published?.map((row) => ({ ...row, key: organizationKey(row.organizationName) }));
    const duplicates = known ? picked.filter((row) => matchExisting(row, known).knownActive).length : null;
    return { raw: raw.length, relevant: readable.length, currentPrograms: picked.length, newUnique: known ? picked.length - duplicates : null,
      official: picked.filter((row) => row.official).length, channels: picked.filter((row) => row.draft.applicationUrl).length,
      inRunDuplicates: found.length - picked.length, inventoryDuplicates: duplicates, stale: raw.filter(staleHint).length + stale,
      fetchFailures, extractionFailures, searchFailures };
  };
  const supply = async () => {
    const observations = [];
    const run = await runAutoApplySupplyDiscovery({ preview: true, comparison: true, searchQueries: queries, onObservation: (row) => observations.push(row),
      env: { AUTO_APPLY_SUPPLY_MAX_QUERIES_PER_RUN: "8", AUTO_APPLY_SUPPLY_MAX_PAGES_PER_RUN: String(maxPages),
        AUTO_APPLY_SUPPLY_SEARCH_FRESHNESS: options.freshness, AUTO_APPLY_SUPPLY_DYNAMIC_DISCOVERY: "true",
        AUTO_APPLY_SUPPLY_SEARCH_QUERIES: queries.join("\n"), AUTO_APPLY_SUPPLY_AI_ENABLED: "false" },
      searchProvider: { search: async (query) => (cache.get(query) || []).filter((row) => !staleHint(row)) } });
    const stale = observations.filter((row) => row.deadline && +new Date(row.deadline) < +now);
    const valid = observations.filter((row) => row.companyName !== "unknown" && row.geographyStatus !== "NON_SAUDI" && !stale.includes(row));
    const uniquePrograms = [...new Map(valid.map((row) => [label(row), row])).values()];
    const duplicate = (row) => [...(published || []), ...(inbox || [])].some((item) => matchOpportunity({
      company: row.companyName, title: row.opportunityTitle, cities: row.cities || [], sourceUrl: row.sourceUrl,
      applicationUrl: row.applicationUrl, deadline: row.deadline, programType: row.trainingType,
    }, item) >= 80);
    const inventoryDuplicates = published ? uniquePrograms.filter(duplicate).length : null;
    return { raw: raw.length, relevant: run.stages.relevanceQualified, currentPrograms: uniquePrograms.length,
      newUnique: published ? uniquePrograms.length - inventoryDuplicates : null, official: uniquePrograms.filter(officialRole).length,
      channels: valid.length, inRunDuplicates: run.duplicates + valid.length - uniquePrograms.length, inventoryDuplicates,
      stale: raw.filter(staleHint).length + new Set(stale.map(label)).size, fetchFailures: run.fetchFailures,
      otherFailures: Math.max(0, run.errors - run.fetchFailures), searchFailures, errorCodes: run.errorCodes };
  };
  const [opportunities, autoApply] = await Promise.all([legacy(), supply()]);
  console.log(JSON.stringify({ executedQueries: cache.size, freshness: options.freshness, maxPages, inventoryRead: Boolean(published),
    opportunities, autoApply }));
}
run().catch(() => { console.error("COMPARISON_FAILED"); process.exitCode = 1; });
