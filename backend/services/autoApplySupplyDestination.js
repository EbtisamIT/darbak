const cheerio = require("cheerio");
const { normalizeCompanyComparable } = require("./companyDirectorySeeds");
const { allowedUrl } = require("./opportunityDiscovery/http");
const { htmlAdapter } = require("./opportunityDiscovery/strategies");
const { dynamicSource, publicSearchUrl } = require("./autoApplySupplyDynamicSearch");
const { recognizedAts, safeFollowup } = require("./autoApplySupplyResolution");
const { channelForUrl, extractPage } = require("./autoApplySupplyExtraction");
const { classifyByPolicy } = require("./autoApplySupplyClassificationPolicy");

const EXPLICIT = /^(?:apply\b|register\b|registration\b|submit application\b|application form\b|رابط التقديم|تقديم|التقديم|قد[ّ]?م|تقد[ّ]?م|التسجيل|سج[ّ]?ل)/iu;
const FOLLOW = /careers?|jobs?|apply|application|register|internship|co[ -]?op|training|تقديم|التسجيل|الوظائف|فرص التدريب/i;
const EXCLUDED = /privacy|policy|faq|instructions|terms|log[ -]?in|sign[ -]?in|closed|سياسة|تعليمات|تسجيل الدخول|أغلق|مغلق/i;
const ATS_PROVIDERS = [
  ["successfactors", /(?:^|\.)(?:hr\.cloud\.sap|successfactors\.(?:com|eu))$/i],
  ["workday", /(?:^|\.)myworkdayjobs\.com$/i],
  ["oracle", /(?:^|\.)oraclecloud\.com$/i],
  ["greenhouse", /(?:^|\.)greenhouse\.io$/i],
  ["lever", /(?:^|\.)lever\.co$/i],
  ["smartrecruiters", /(?:^|\.)smartrecruiters\.com$/i],
  ["teamtailor", /(?:^|\.)teamtailor\.com$/i],
];
const same = (a, b) => Boolean(a && b && normalizeCompanyComparable(a) === normalizeCompanyComparable(b));
const titleKey = (value) => String(value || "").normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const matchesTitle = (a, b) => {
  const x = titleKey(a), y = titleKey(b);
  if (!x || !y) return false;
  if (x === y) return true;
  const core = x.length <= y.length ? x : y;
  const full = x.length > y.length ? x : y;
  // Do not treat an unqualified training category as a match for a named program.
  return core.split(" ").length >= 4 && (" " + full + " ").includes(" " + core + " ");
};
function safeUrl(raw, base) {
  if (typeof raw !== "string" || !raw.trim() || raw.startsWith("#")) return "";
  try { const url = new URL(raw, base); url.hash = ""; return publicSearchUrl(url.href); }
  catch { return ""; }
}
function atsProvider(url) {
  const host = new URL(url).hostname;
  return ATS_PROVIDERS.find(([, pattern]) => pattern.test(host))?.[0] || "";
}
function specificDestination(url) {
  const target = new URL(url);
  const path = target.pathname.replace(/\/$/, "");
  if (EXCLUDED.test(path)) return false;
  const ids = ["jobId", "jobID", "job_id", "gh_jid", "reqId", "requisitionId", "jobReqId"];
  if (ids.some((key) => target.searchParams.get(key))) return true;
  if (channelForUrl(url) !== "COMPANY_PORTAL") {
    return Boolean(path && !/^(?:\/forms(?:\/u\/\d+)?|\/application-form|\/registration-form)\/?$/i.test(path));
  }
  if (/\/(?:home|careers?|jobs?|opportunities|careers-home|job-opportunities|search|search-jobs|join-us)$/i.test(path)) return false;
  if (recognizedAts(url)) {
    return /\/(?:job|jobs|posting|postings|requisition)\/[^/]+(?:\/|$)/i.test(path) ||
      /\/(?:[a-f\d-]{32,36}|\d{6,})(?:\/apply)?$/i.test(path);
  }
  return /\/(?:apply|application|register|registration)(?:\/|$)|(?:coop|internship|training|student-program)[^/]*[-_/](?:apply|registration)/i.test(path) &&
    !/^\/(?:(?:ar|en)\/)?(?:apply|application|register|registration)$/i.test(path);
}

function pageLinks(html, pageUrl, title) {
  const $ = cheerio.load(html || "");
  const found = { direct: [], structured: [], follow: [] };
  const add = (group, value, label) => {
    const url = safeUrl(value, pageUrl);
    if (url && url !== safeUrl(pageUrl) && !EXCLUDED.test(label)) found[group].push({ url, label });
  };
  for (const element of $("script[type='application/ld+json']").toArray().slice(0, 20)) {
    let root;
    try { root = JSON.parse($(element).text()); } catch { continue; }
    const visit = (node, depth) => {
      if (!node || typeof node !== "object" || depth > 6) return;
      if (Array.isArray(node)) return node.slice(0, 30).forEach((item) => visit(item, depth + 1));
      if ([node["@type"]].flat().some((type) => /(?:^|\/)JobPosting$/i.test(type || "")) &&
        matchesTitle(node.title || node.name, title)) {
        for (const value of [node.applicationUrl, node.applyUrl, node.applicationURL]) add("structured", value, "Application form (JobPosting)");
        for (const action of [node.potentialAction].flat()) {
          if (!/(?:^|\/)(?:ApplyAction|RegisterAction)$/i.test(action?.["@type"] || "")) continue;
          for (const entry of [action.target].flat()) add("structured", entry?.urlTemplate || entry?.url || entry, "Application form (JobPosting)");
        }
      }
      if (node["@graph"]) visit(node["@graph"], depth + 1);
      if (node.mainEntity) visit(node.mainEntity, depth + 1);
    };
    visit(root, 0);
  }
  const root = $("main,article,[role=main]").first();
  const content = root.length ? root : $("body");
  content.find("a[href], button[data-href], [data-apply-url], button[formaction]").each((_, element) => {
    const node = $(element);
    if (node.closest("nav,footer,header,aside").length || node.is("[disabled],[aria-disabled=true],.disabled")) return;
    const label = (node.attr("aria-label") || node.text() || node.attr("title") || "").trim();
    const value = node.attr("data-apply-url") || node.attr("href") || node.attr("data-href") || node.attr("formaction");
    if (!value || EXCLUDED.test(label)) return;
    if (EXPLICIT.test(label)) add("direct", value, label);
    else if (node.attr("data-apply-url") || node.is("[itemprop=applicationUrl]")) add("direct", value, "Application form (page metadata)");
    else if (FOLLOW.test(label + " " + value)) add("follow", value, label);
  });
  $("link[rel=canonical], meta[itemprop=applicationUrl], link[itemprop=applicationUrl]").each((_, element) => {
    const node = $(element);
    const isApplication = node.attr("itemprop") === "applicationUrl";
    add(isApplication ? "direct" : "follow", node.attr("content") || node.attr("href"),
      isApplication ? "Application form (page metadata)" : "");
  });
  return found;
}

function matchesEmployer(source, employer) {
  return [source.company, ...(source.metadata.aliases || [])].some((name) => same(name, employer));
}

function approvedAtsSource(url, employer, sources) {
  if (!recognizedAts(url)) return null;
  // Only an approved tenant/path or a structured employer on the posting
  // establishes association. A shared ATS origin is never tenant evidence.
  return sources.find((source) => source.reviewStatus === "approved" && matchesEmployer(source, employer) &&
    source.metadata.scopes.some((scope) => {
      const parsed = new URL(scope);
      return parsed.pathname !== "/" && allowedUrl(url, { metadata: { scopes: [scope] } });
    }));
}

function approvedEmployerSource(url, employer, sources) {
  const target = new URL(url);
  if (recognizedAts(url)) return null;
  const eligible = sources.filter((source) => source.reviewStatus === "approved" && source.sourceType !== "ats" &&
    matchesEmployer(source, employer) && (allowedUrl(url, source) ||
      [...(source.officialDomains || []), ...(source.careerDomains || [])].includes(target.hostname)));
  if (!eligible.length) return null;
  const exact = eligible.find((source) => allowedUrl(url, source));
  if (exact) return exact;
  // Only a domain already registered to this employer can be widened to its origin.
  return { ...eligible[0], key: eligible[0].key + ":resolver:" + target.hostname, atsProvider: "generic",
    metadata: { ...eligible[0].metadata, scopes: [target.origin + "/"] }, atsIdentifiers: undefined };
}

function queryTerms(record) {
  const quote = (value, length) => '"' + String(value || "").replace(/[^\p{L}\p{N}\s&'’.-]/gu, " ").trim().slice(0, length) + '"';
  const employer = quote(record.employerName, 100);
  const title = quote(record.opportunityTitle, 140);
  const arabic = /[\u0600-\u06ff]/.test(record.opportunityTitle || "");
  const type = ({ coop: "التدريب التعاوني", internship: "التدريب", summer: "التدريب الصيفي",
    student_program: "برنامج الطلاب", graduate: "برنامج الخريجين" })[record.trainingType] || "التدريب";
  const english = ({ coop: "cooperative training", summer: "summer training",
    student_program: "student program", graduate: "graduate training" })[record.trainingType] || "internship";
  return [...new Set([employer + " " + title + (arabic ? " التقديم" : " apply"),
    employer + " " + quote(english, 80) + " careers", employer + " " + quote(type, 80) + " التقديم"])];
}

function emptyDestinationMetrics() {
  return Object.fromEntries(["needed", "direct", "structured", "officialOutboundAts", "oneHop", "targetedSearch",
    "atsRobotsBlocked", "resolvedDespiteRobots", "secondaryDestinations", "secondaryCorroborated", "resolved", "unresolved",
    "targetedQueries"].map((field) => [field, 0]));
}

async function resolveApplicationDestination({ record, page, candidates = [], sources, read, search,
  canRead = () => true, queryLimit = 3, useFreshObservation = false, now = new Date(), onError = () => {} }) {
  const metrics = emptyDestinationMetrics();
  if (!record.employerName || record.geographyStatus === "NON_SAUDI" || !record.trainingType) return { channel: null, metrics };
  const policy = classifyByPolicy({ ...record }, null, now);
  if (["DEADLINE_PASSED", "CLOSE_SIGNAL_WITHOUT_DATE"].includes(policy.rule)) return { channel: null, metrics };
  const initial = pageLinks(page?.text, page?.url || record.sourceUrl, record.opportunityTitle);
  const secondary = record.sourceRole === "SECONDARY_DISCOVERY";
  metrics.needed = 1;
  metrics.secondaryDestinations = Number(secondary && Boolean(candidates.length || initial.direct.length || initial.structured.length));
  const attempted = new Set([page?.url].filter(Boolean));
  const discoverySourceUrl = record.discoverySourceUrl || record.sourceUrl;
  const accept = (channel, stage, { robots = false, officialOutbound = false } = {}) => {
    metrics[stage] += 1;
    metrics.resolved = 1;
    metrics.officialOutboundAts += Number(officialOutbound);
    metrics.resolvedDespiteRobots += Number(robots);
    metrics.secondaryCorroborated += Number(secondary);
    return { channel: { ...channel, publisherName: record.publisherName || null, discoverySourceUrl }, metrics };
  };
  const proof = (row) => classifyByPolicy(row, null, now).extraction.channelAssessment === "explicit_application";

  async function readPage(url, source) {
    if (!canRead() || attempted.has(url)) return null;
    attempted.add(url);
    try { return await read(source, url); }
    catch (error) {
      if (recognizedAts(url) && error.code === "ROBOTS_DISALLOWED") metrics.atsRobotsBlocked += 1;
      onError(error);
      return { error: error.code || "FETCH_FAILED" };
    }
  }

  async function checkPage(evidencePage, observation, stage, { independentAts = false } = {}) {
    const url = evidencePage.url;
    const officialEmployer = approvedEmployerSource(url, record.employerName, sources);
    if (!officialEmployer && !independentAts) return null;
    const tenant = independentAts && approvedAtsSource(url, record.employerName, sources);
    const source = officialEmployer || tenant || dynamicSource(url);
    const { jobs } = await htmlAdapter.extractJob({ url }, source, { read: async () => evidencePage });
    const exactAts = independentAts && jobs.some((job) => job.actualPosting && (same(job.companyName, record.employerName) || (!job.companyName && tenant)) &&
      matchesTitle(job.title, record.opportunityTitle));
    if (!officialEmployer && !exactAts) return null;
    const role = officialEmployer ? "OFFICIAL_EMPLOYER" : "OFFICIAL_ATS";
    const programs = [];
    const parsed = extractPage(evidencePage, source, { jobs, allowUnknown: true, quality: true, onProgram: (item) => programs.push(item) });
    const exact = parsed.filter((row) => (same(row.employerName, record.employerName) || (tenant && same(row.employerName, tenant.company))) &&
      matchesTitle(row.opportunityTitle, record.opportunityTitle));
    const anchor = observation || programs.find((row) => (same(row.employerName, record.employerName) || (tenant && same(row.employerName, tenant.company)) ||
      (officialEmployer && same(row.employerName, officialEmployer.company))) &&
      matchesTitle(row.opportunityTitle, record.opportunityTitle));
    if (!anchor || !matchesTitle(anchor.opportunityTitle, record.opportunityTitle)) return null;
    if (/applications? (?:are )?closed|no longer accepting applications|registration (?:is )?closed|انتهى التقديم|التقديم مغلق|التسجيل مغلق/i.test(anchor.evidenceText || "")) return null;
    const fields = { employerName: record.employerName, companyName: record.companyName, sourceUrl: url,
      sourceDomain: new URL(url).hostname, sourceRole: role,
      sourceType: officialEmployer ? "official_job_program_page" : "public_ats_job_page",
      officialApplicationSourceUrl: url, collectorSource: source.key };
    for (const entry of exact) {
      if (entry.channelType === "EMAIL" && proof(entry)) return accept({ ...entry, ...fields }, stage || "direct");
    }
    const links = pageLinks(evidencePage.text, url, anchor.opportunityTitle);
    const direct = jobs.length <= 1 ? links.direct : [];
    for (const [kind, entries] of [["direct", direct], ["structured", links.structured]]) {
      for (const entry of [...new Map(entries.map((item) => [item.url, item])).values()].slice(0, 8)) {
        if (!specificDestination(entry.url)) continue;
        const provider = atsProvider(entry.url);
        const sameEmployer = approvedEmployerSource(entry.url, record.employerName, sources);
        const channelType = channelForUrl(entry.url);
        if (!provider && !sameEmployer && channelType === "COMPANY_PORTAL") continue;
        // Cross-provider trust is justified only by the employer's own program page.
        if (!officialEmployer && new URL(entry.url).origin !== new URL(url).origin) continue;
        const target = await readPage(entry.url, sameEmployer || dynamicSource(entry.url));
        const robots = provider && target?.error === "ROBOTS_DISALLOWED" && Boolean(officialEmployer);
        if (!robots && (!target || target.error || !specificDestination(target.url) ||
          /applications? (?:are )?closed|no longer accepting applications|registration (?:is )?closed|انتهى التقديم|التقديم مغلق|التسجيل مغلق/i.test(
            cheerio.load(target.text || "").root().text().slice(0, 10000)))) continue;
        const channel = { ...anchor, ...fields, channelType, destinationEmail: "", emailEvidenceText: "",
          applicationUrl: entry.url, applicationEvidenceText: entry.label,
          destinationSource: officialEmployer ? "OFFICIAL_EMPLOYER_LINK" : "OFFICIAL_ATS_PAGE",
          ...(provider ? { atsProvider: provider, atsFetchStatus: robots ? "ROBOTS_BLOCKED" : "FETCHED" } : {}) };
        // Honor dates and eligibility from both observations. Discovery metadata
        // can block verification but never establishes official Saudi eligibility.
        if (record.deadline && (!channel.deadline || +new Date(record.deadline) < +new Date(channel.deadline))) channel.deadline = record.deadline;
        if (!proof(channel)) continue;
        return accept(channel, stage || kind, { robots, officialOutbound: Boolean(provider && officialEmployer) });
      }
    }
    // A fetched ATS detail with matching structured employer/title and an
    // explicit built-in Apply CTA is evidence even if the CTA has no separate URL.
    const listing = exactAts && exact.find((row) => row.applicationUrl === url && proof(row) && specificDestination(url));
    if (listing) return accept({ ...listing, ...fields, destinationSource: "OFFICIAL_ATS_PAGE",
      atsProvider: atsProvider(url), atsFetchStatus: "FETCHED" }, stage || "direct");
    return null;
  }

  try {
    if (page && (record.sourceRole === "OFFICIAL_EMPLOYER" || recognizedAts(page.url))) {
      const direct = await checkPage(page, useFreshObservation ? null : record, null, { independentAts: recognizedAts(page.url) });
      if (direct) return direct;
    }
    if (record.deadline && +new Date(record.deadline) <= +now) return { channel: null, metrics: { ...metrics, unresolved: 1 } };
    const known = candidates.map((row) => row.applicationUrl).filter(Boolean);
    const links = [...new Set([...initial.direct, ...initial.structured, ...initial.follow].map((item) => item.url).concat(known))];
    const follow = links.map((url) => {
      const official = approvedEmployerSource(url, record.employerName, sources);
      return official ? { url, source: official } : safeFollowup(url, record.sourceUrl, sources, record.employerName);
    }).filter((item) => item && (item.source || recognizedAts(item.url))).slice(0, 3);
    for (const link of follow) {
      const found = await readPage(link.url, link.source || dynamicSource(link.url));
      if (!found || found.error) continue;
      const resolved = await checkPage(found, null, "oneHop", { independentAts: recognizedAts(found.url) });
      if (resolved) return resolved;
    }
    for (const query of queryTerms(record).slice(0, Math.min(3, queryLimit))) {
      if (!search || !canRead()) break;
      const results = await search(query);
      if (!results) break;
      metrics.targetedQueries += 1;
      const qualified = results.flatMap((item) => {
        const url = safeUrl(item.url);
        if (!url || attempted.has(url)) return [];
        const official = approvedEmployerSource(url, record.employerName, sources);
        const ats = recognizedAts(url) && specificDestination(url) &&
          (approvedAtsSource(url, record.employerName, sources) || matchesTitle(item.title, record.opportunityTitle));
        return official || ats ? [{ url, official, ats }] : [];
      }).sort((a, b) => Number(Boolean(b.official)) - Number(Boolean(a.official)));
      for (const { url, official, ats } of qualified.slice(0, 2)) {
        const found = await readPage(url, official || dynamicSource(url));
        if (!found || found.error) continue;
        const resolved = await checkPage(found, null, "targetedSearch", { independentAts: ats });
        if (resolved) return resolved;
      }
    }
  } catch (error) { onError(error); }
  metrics.unresolved = 1;
  return { channel: null, metrics };
}

module.exports = { resolveApplicationDestination, emptyDestinationMetrics, approvedEmployerSource };
