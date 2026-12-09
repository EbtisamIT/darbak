const { createHash } = require("node:crypto");
const Candidate = require("../models/OpportunityCandidate");
const { normalize, matchOpportunity } = require("./opportunityCandidateData");
const { createOpportunityCandidate } = require("./opportunityCandidates");
const { runAutoApplySupplyDiscovery } = require("./autoApplySupplyCollector");
const { registrySources } = require("./opportunityDiscovery/management");
const { trainingEmailEvidence } = require("./autoApplySupplyClassificationPolicy");
const { publicSearchUrl } = require("./autoApplySupplyDynamicSearch");
const { urlIdentity } = require("./autoApplySupply");
const { QUERIES } = require("./opportunityAutoFetch");

const day = 86400000;
const hash = (value) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const companyOf = (item) => item.employerName || item.companyName;
const official = (item) => ["OFFICIAL_EMPLOYER", "OFFICIAL_ATS"].includes(item.sourceRole);
const emailProof = (item) => trainingEmailEvidence(item, item.opportunityTitle);
const exactChannel = (item) => item.destinationEmail || (item.applicationUrl ? urlIdentity(item.applicationUrl) : "");
const freshProgram = (item, now) => Boolean(item.opportunityTitle && normalize(companyOf(item)) &&
  !["unknown", "غير معروف"].includes(normalize(companyOf(item))) && item.geographyStatus !== "NON_SAUDI" &&
  !((item.deadline && +new Date(item.deadline) < +now) ||
    (item.evidencePublishedAt && (+new Date(item.evidencePublishedAt) < +now - 31 * day || +new Date(item.evidencePublishedAt) > +now + day))));
const identity = (item) => [normalize(companyOf(item)), normalize(item.opportunityTitle), item.trainingType || "",
  item.deadline ? new Date(item.deadline).toISOString().slice(0, 10) : "",
  (item.cities || []).map(normalize).sort().join(","),
  !item.deadline && !item.cities?.length ? (item.discoverySourceUrl || item.sourceUrl) : ""].join("|");

function candidateInput(program, observed) {
  const channels = [...new Map([...observed].sort((a, b) => Number(official(b)) - Number(official(a)))
    .map((item) => [item.channelType + ":" + exactChannel(item), item]).reverse()).values()].reverse();
  const channel = channels.find((item) => item.applicationUrl && official(item)) ||
    channels.find((item) => item.destinationEmail && official(item) && emailProof(item)) ||
    channels.find((item) => item.applicationUrl && !/linkedin\.com|t\.me/i.test(new URL(item.applicationUrl).hostname));
  const source = channel && official(channel) ? channel : program;
  const cities = [...new Set(source.cities || [])];
  const majors = [...new Set(source.majors || [])];
  const destination = channel?.applicationUrl || (channel?.destinationEmail && `mailto:${channel.destinationEmail}`) || "";
  return {
    programType: program.trainingType || "unknown", postedAt: source.evidencePublishedAt || null,
    sourceType: source.sourceRole === "OFFICIAL_ATS" ? "ats" : official(source) ? "company" : "other",
    opportunityDraft: { organizationName: companyOf(source), title: source.opportunityTitle, cities, specialties: majors,
      trainingMode: source.geographyStatus === "REMOTE_SAUDI_ELIGIBLE" ? "remote" : "",
      applicationMethod: channel?.destinationEmail ? "email" : destination ? "website" : "",
      applicationUrl: destination, sourceUrl: source.sourceUrl, deadline: source.deadline || null, status: "draft", sourceType: "admin" },
    evidenceLinks: channels.map((item) => item.sourceUrl).filter(Boolean).slice(0, 30),
    rawContent: source.evidenceText || "", realJobPosting: true,
    discoveredEmails: channels.filter((item) => item.destinationEmail).slice(0, 30).map((item) => ({
      email: item.destinationEmail, type: emailProof(item) ? "training" : "general", sourceUrl: item.sourceUrl,
    })),
    verification: { officialSource: official(source), companyVerified: official(source), urlWorks: null, appearsOpen: null },
  };
}

async function writeInbox(program, channels, now) {
  const discoveryKey = hash(identity(program));
  const discoveryHash = hash([
    [program.sourceUrl, program.sourceRole, program.evidenceText, program.evidencePublishedAt],
    channels.map((item) => [item.channelType, item.sourceRole, exactChannel(item), item.evidenceText,
      item.emailEvidenceText, item.applicationEvidenceText]).sort(),
  ]);
  const input = candidateInput(program, channels);
  let same = await Candidate.findOne({ discoveryKey }).select("+discoveryChannels").lean();
  if (!same) {
    const comparable = { company: companyOf(program), title: program.opportunityTitle, programType: program.trainingType, cities: program.cities || [],
      sourceUrl: program.sourceUrl, deadline: program.deadline, applicationUrl: input.opportunityDraft.applicationUrl };
    const matches = await Candidate.find({ companyNormalized: normalize(comparable.company), isDemo: { $ne: true } })
      .select("+discoveryChannels").limit(100).lean();
    same = matches.find((row) => matchOpportunity(comparable, row) ||
      (normalize(row.title) === normalize(comparable.title) && row.sourceUrl === comparable.sourceUrl &&
        row.programType === comparable.programType && String(row.deadline || "") === String(comparable.deadline || "")));
  }
  if (same) {
    if (same.discoveryHash === discoveryHash) {
      await Candidate.updateOne({ _id: same._id }, { $max: { discoveryLastSeenAt: now } }, { timestamps: false });
      return "duplicates";
    }
    const retained = [...(same.discoveryChannels || []), ...channels];
    const evidence = [...new Map(retained.map((item) => [hash([item.sourceUrl, item.channelType, exactChannel(item),
      item.sourceRole, item.emailEvidenceText, item.applicationEvidenceText]), item])).values()]
      .sort((a, b) => Number(official(b)) - Number(official(a))).slice(0, 30);
    await Candidate.updateOne({ _id: same._id }, {
      $set: { discoveryKey: same.discoveryKey || discoveryKey, discoveryHash, discoveryChannels: evidence, discoveryLastSeenAt: now },
      $addToSet: { evidenceLinks: { $each: input.evidenceLinks } }, $inc: { __v: 1 },
    });
    const publishedId = same.publishedOpportunityId || same.existingOpportunityId;
    if (publishedId) {
      await require("./autoApplySupplyEditorial").bridgePublishedOpportunity(publishedId, {
        ...same, discoveryChannels: evidence,
      }, { evidenceOnly: true, now });
    }
    return "updated";
  }
  const record = await createOpportunityCandidate(input, { audit: {
    importedVia: "official_discovery", importSource: "shared_discovery", importedAt: now,
    discoveryKey, discoveryHash, discoveryChannels: channels, skipDuplicates: true,
  } });
  if (record.isNew && record.status === "duplicate" && record.existingOpportunityId) {
    await require("./autoApplySupplyEditorial").bridgePublishedOpportunity(record.existingOpportunityId, {
      ...record.toObject(), discoveryChannels: channels,
    }, { evidenceOnly: true, now });
  }
  return record.isNew && record.status === "duplicate" ? "duplicates" : "drafts";
}

async function collectSharedOpportunityDiscovery({ now = new Date(), preview = false,
  collect = runAutoApplySupplyDiscovery, write = writeInbox, env = process.env, sources = () => registrySources({ activeOnly: true }) } = {}) {
  const programs = new Map(), observations = new Map();
  const counters = { drafts: 0, updated: 0, duplicates: 0, stale: 0, failures: 0, published: 0 };
  function observe(item, channel = false) {
    if (!freshProgram(item, now)) { if (channel) counters.stale += 1; return; }
    const key = identity(item);
    const previous = programs.get(key);
    if (!previous || (official(item) && !official(previous))) programs.set(key, item);
    if (channel && (item.destinationEmail || publicSearchUrl(item.applicationUrl))) {
      const accepted = observations.get(key) || [];
      const { lastCheckedAt, ...evidence } = item;
      accepted.push(evidence);
      observations.set(key, accepted);
    }
  }
  const cadence = Math.floor(+now / day) % QUERIES.length;
  const config = { ...env, AUTO_APPLY_SUPPLY_DYNAMIC_DISCOVERY: "true", AUTO_APPLY_SUPPLY_AI_ENABLED: "false",
    AUTO_APPLY_SUPPLY_SEARCH_FRESHNESS: "pm", AUTO_APPLY_SUPPLY_MAX_QUERIES_PER_RUN: "8",
    AUTO_APPLY_SUPPLY_MAX_PAGES_PER_RUN: "20" };
  const queries = [QUERIES[cadence], QUERIES[(cadence + 5) % QUERIES.length],
    QUERIES[(cadence + 11) % QUERIES.length], '"تدريب تعاوني" السعودية تقديم',
    '"internship" Saudi Arabia students', '"تدريب صيفي" السعودية', '"university student program" Saudi Arabia training',
    '"graduate training program" Saudi Arabia students'];
  const report = await collect({ preview: true, comparison: true, env: config,
    ...(preview ? {} : { registry: sources }), searchQueries: queries,
    onProgram: (item) => observe(item), onObservation: (item) => observe(item, true) });
  if (!preview && report.status !== "failed") {
    for (const [key, program] of [...programs].sort((a, b) => Number(official(b[1])) - Number(official(a[1]))).slice(0, 20)) {
      try {
        const channels = (observations.get(key) || []).filter((row) => row.geographyStatus !== "NON_SAUDI").slice(0, 30);
        counters[await write(program, channels, now)] += 1;
      } catch (error) { if (error.code === 11000) counters.duplicates += 1; else counters.failures += 1; }
    }
  }
  const channels = new Set();
  const officialSources = new Set();
  for (const [key, program] of programs) {
    if (official(program)) officialSources.add(program.sourceUrl);
    for (const observation of observations.get(key) || []) {
      channels.add(key + "|" + observation.channelType + "|" + exactChannel(observation));
      if (official(observation)) officialSources.add(observation.officialApplicationSourceUrl || observation.sourceUrl);
    }
  }
  return { status: counters.failures ? "partial" : report.status, finishedAt: report.finishedAt, searched: report.queries, pages: report.pages,
    rawResults: report.resultsFound, relevantResults: report.stages?.relevanceQualified,
    pagesFetched: report.pagesFetched, applicationChannels: channels.size, officialSources: officialSources.size,
    repeatedDiscoveries: report.duplicates || 0, collectorFailures: report.errors || 0,
    adverts: programs.size, stalePages: report.stages?.stalePages || 0, alreadyListed: counters.duplicates, ...counters, fetchFailures: report.fetchFailures,
    error: report.errorCodes?.[0]?.code || "", ...(preview ? { preview: true } : {}) };
}

module.exports = { collectSharedOpportunityDiscovery, freshProgram, candidateInput };
