const { createHash } = require("node:crypto");
const Channel = require("../models/AutoApplyEmailChannel");
const Opportunity = require("../models/Opportunity");
const Supply = require("../models/AutoApplySupply");
const { legacyEmailObservation } = require("./legacyAutoApplySupply");
const { blockedInbox, normalizeEmail } = require("./autoApplyEmailNetwork");
const { normalizeCompanyComparable } = require("./companyDirectorySeeds");
const { programType, secureUrl } = require("./autoApplySupplyExtraction");
const { geographyClass } = require("./autoApplySupplyResolution");
const { approvedEmployerSource } = require("./autoApplySupplyDestination");
const { SOURCES } = require("./opportunityDiscovery/sources");
const { classifyByPolicy } = require("./autoApplySupplyClassificationPolicy");
const { ingestSupply, recordStoredPolicyReview, eligibleSupplyFilter, supplyDedupeKey, urlIdentity } = require("./autoApplySupply");
const { previewSupplyForProfile, supplyTarget } = require("./autoApplySupplyRecommendations");

const officialTypes = {
  official_training_page: "official_job_program_page",
  official_careers_page: "official_careers_page",
  official_training_announcement: "official_announcement",
  repeated_official_training_announcements: "official_announcement",
};
const legacyTypes = ["active_opportunity", "evergreen_training"];
const batchLimit = 250;
const day = 86400000;
const previewProfile = {
  major: "نظم المعلومات", preferredFields: ["تحليل الأعمال", "تحليل البيانات", "إدارة المشاريع", "تقنية المعلومات العامة"],
  preferredCities: ["الرياض"], allowRemote: true,
};

function storedPolicy(record, now, evidenceTitle = "") {
  const title = record.opportunityTitle || record.pageTitle || evidenceTitle;
  const evidence = [record.evidenceText, record.emailEvidenceText, record.applicationEvidenceText].filter(Boolean).join("\n");
  const type = programType(title, [title, evidence].filter(Boolean).join("\n"));
  const knownExpiry = [record.expiresAt, record.classification?.effectiveDeadline].filter(Boolean).sort((a, b) => +a - +b)[0];
  return classifyByPolicy({ ...record, expiresAt: knownExpiry, pageTitle: record.pageTitle || evidenceTitle },
    { isTrainingRelevant: Boolean(type), evidenceQuotes: [] }, now);
}

function revalidateLegacy(channel, opportunity, now) {
  const adapted = legacyEmailObservation(channel, opportunity);
  const evidence = adapted.evidenceText || "";
  const email = normalizeEmail(channel.email);
  const sourceUrl = secureUrl(adapted.sourceUrl);
  const sourceHost = sourceUrl ? new URL(sourceUrl).hostname : "";
  const emailHost = email.split("@")[1] || "";
  const publicMailbox = /^(?:gmail\.com|outlook\.com|hotmail\.com|yahoo\.com|icloud\.com)$/i.test(emailHost);
  const sameEmployer = sourceHost && ((!publicMailbox && emailHost &&
    (sourceHost === emailHost || sourceHost.endsWith("." + emailHost))) || approvedEmployerSource(sourceUrl, channel.company, SOURCES));
  const officialType = Object.hasOwn(officialTypes, channel.evidenceType) && sameEmployer ? officialTypes[channel.evidenceType] : "";
  const evergreen = channel.channelType === "evergreen_training";
  const clauses = evidence.split(/[\n!?؟؛]|[.](?=\s|$)/u);
  const policyTitle = !adapted.opportunityTitle
    ? clauses.find((line) => programType(line, evidence))?.trim() || ""
    : "";
  const trainingType = programType(adapted.opportunityTitle || policyTitle, evidence);
  const geographyStatus = geographyClass({ title: adapted.opportunityTitle, evidence, remote: adapted.remote === true });
  const cited = (values, cue) => (values || []).filter((item) => clauses.some((line) =>
    cue.test(line) && !/headquarters|head office|المقر الرئيسي|غير مؤهل|لا يقبل|excluding|not eligible/i.test(line) &&
    line.toLowerCase().includes(item.toLowerCase())));
  const validityDates = [adapted.expiresAt, adapted.deadline,
    evergreen && channel.evidenceDate ? new Date(+channel.evidenceDate + 366 * day) : null,
  ].filter(Boolean);
  const expiry = validityDates.length ? new Date(Math.min(...validityDates.map(Number))) : null;
  const record = {
    ...adapted, sourceUrl: sourceUrl || "", sourceType: officialType || adapted.sourceType,
    sourceRole: officialType ? "OFFICIAL_EMPLOYER" : "OTHER",
    sourceDomain: sourceHost, geographyStatus, collectorSource: "legacy-verified-import",
    trainingType: trainingType || "",
    majors: cited(adapted.majors, /\b(?:majors?|speciali[sz]ations?|degree in|students? in)\b|تخصص/i),
    fields: cited(adapted.fields, /\b(?:fields?|tracks?|departments?)\b|مجال|مسار|قسم/i),
    cities: geographyStatus === "SAUDI" ? cited(adapted.cities,
      /\b(?:location|training in|internship in|program in|on.site in)\b|(?:موقع|مكان|مدينة)\s*(?:التدريب|البرنامج)|(?:التدريب|البرنامج)\s*في/i) : [],
    allMajors: adapted.allMajors && /جميع التخصصات|كل التخصصات|all majors|all special/i.test(evidence) ? true : null,
    allSaudi: adapted.allSaudi && /جميع مناطق|كل مناطق|جميع المدن|كل المدن|all saudi|nationwide/i.test(evidence) &&
      geographyStatus === "SAUDI" ? true : null,
    expiresAt: expiry, emailTrainingConfirmed: null, lastCheckedAt: now,
  };
  if (blockedInbox(email) || !/^[^\s@]+@[a-z\d.-]+\.[a-z]{2,}$/i.test(email) || channel.rejectionReason) {
    return { status: "REJECTED", rule: "CONTACT_ONLY_OR_INVALID" };
  }
  if (expiry && expiry <= now) return { status: "EXPIRED", rule: "DEADLINE_PASSED" };
  if (channel.activeOpportunityId && (!opportunity || opportunity.status !== "active")) {
    return { status: "REJECTED", rule: "LINKED_OPPORTUNITY_NOT_ACTIVE" };
  }
  const result = storedPolicy(record, now, policyTitle);
  const genuine = adapted.verificationStatus === "VERIFIED" && channel.verifiedAt <= now &&
    channel.evidenceDate <= now && (evergreen || expiry || (+now - +channel.evidenceDate <= 90 * day));
  const qualified = result.status === "VERIFIED" && genuine && Boolean(officialType) &&
    ["SAUDI", "REMOTE_SAUDI_ELIGIBLE"].includes(geographyStatus);
  const status = result.status === "VERIFIED" && !qualified ? "NEEDS_REVIEW" : result.status;
  const rule = status !== result.status ? "LEGACY_EVIDENCE_NOT_SUFFICIENT" : result.rule;
  if (["REJECTED", "EXPIRED"].includes(status)) return { status, rule };
  return { status, rule, observation: { ...record, verificationStatus: status, isActive: true,
    emailTrainingConfirmed: qualified ? true : null,
    expiresAt: result.effectiveDeadline || expiry,
    verificationReason: status !== result.status ? "Stored legacy evidence needs current verification." : result.reason,
  }, provenance: {
    sourceId: String(channel._id), kind: "LEGACY_VERIFIED_IMPORT", verifiedAt: channel.verifiedAt,
    evidenceDate: channel.evidenceDate, expiresAt: channel.expiresAt ?? null, firstSeenAt: channel.createdAt ?? null,
    sourceUrl: adapted.sourceUrl, evidenceType: channel.evidenceType, evidenceText: evidence,
    previousStatus: channel.verificationStatus, policyRule: rule,
  } };
}

function canonicalLegacyMatch(existing, incoming) {
  if (existing.dedupeKey === supplyDedupeKey(incoming)) return true;
  const company = (row) => normalizeCompanyComparable(row.employerName || row.companyName);
  if (existing.channelType !== incoming.channelType || company(existing) !== company(incoming) ||
    normalizeEmail(existing.destinationEmail) !== normalizeEmail(incoming.destinationEmail)) return false;
  if (existing.opportunityId && incoming.opportunityId) return String(existing.opportunityId) === String(incoming.opportunityId);
  const title = (row) => normalizeCompanyComparable(row.opportunityTitle);
  if (title(existing) && title(incoming)) return title(existing) === title(incoming);
  if (!existing.opportunityId && !incoming.opportunityId && !title(existing) && !title(incoming)) return true;
  return Boolean(existing.sourceUrl && incoming.sourceUrl && urlIdentity(existing.sourceUrl) === urlIdentity(incoming.sourceUrl));
}

function alreadyImported(entry, canonical) {
  return entry.provenance && canonical.some((row) => row.legacyImports?.some((item) =>
    item.sourceId === entry.provenance.sourceId && +item.verifiedAt === +entry.provenance.verifiedAt &&
    item.policyRule === entry.provenance.policyRule && item.sourceUrl === entry.provenance.sourceUrl &&
    item.evidenceText === entry.provenance.evidenceText));
}

async function prepareSupplyBootstrap(now = new Date()) {
  const query = { verificationStatus: "verified", acceptsTrainingApplications: true, channelType: { $in: legacyTypes } };
  const [channels, legacyTotal, canonical] = await Promise.all([
    Channel.find(query).sort({ _id: 1 }).limit(batchLimit + 1).lean(),
    Channel.countDocuments(),
    Supply.find().sort({ _id: 1 }).limit(batchLimit + 1).lean(),
  ]);
  if (channels.length > batchLimit || canonical.length > batchLimit) throw new Error("BOOTSTRAP_BATCH_LIMIT");
  const linked = await Opportunity.find({ _id: { $in: channels.map((row) => row.activeOpportunityId).filter(Boolean) } })
    .select("title deadline status").lean();
  const byId = new Map(linked.map((row) => [String(row._id), row]));
  const planned = channels.map((channel) => ({ channel, ...revalidateLegacy(channel, byId.get(String(channel.activeOpportunityId)), now) }));
  const rechecks = canonical.filter((row) => row.isActive && ["LIKELY", "NEEDS_REVIEW"].includes(row.verificationStatus) &&
    !row.sourceOpportunityId && row.collectorSource !== "legacy-verified-import" && row.bootstrapReview?.contentHash !== row.contentHash)
    .map((row) => ({ row, decision: storedPolicy(row, now) }));
  const targeted = channels.filter((row) => (row.allMajors || row.majors?.length) &&
    (row.allSaudi || row.cities?.length || row.remote)).length;
  const decisions = Object.fromEntries(["VERIFIED", "LIKELY", "NEEDS_REVIEW", "REJECTED", "EXPIRED"].map((status) =>
    [status, planned.filter((entry) => entry.status === status).length]));
  const token = createHash("sha256").update(JSON.stringify([
    planned.map((entry) => [entry.channel._id, entry.channel.updatedAt, entry.status, entry.rule]),
    canonical.map((row) => [row._id, row.__v, row.contentHash, row.verificationStatus]),
    rechecks.map(({ decision }) => decision.status),
  ])).digest("hex");
  return { token, canonical, planned, rechecks, report: {
    legacy: { targeted, general: channels.length - targeted, other: legacyTotal - channels.length },
    decisions, awaitingRecheck: rechecks.length, pendingImports: planned.filter((entry) => entry.observation && !alreadyImported(entry, canonical)).length,
  } };
}

async function writeSupplyBootstrap(plan, now, { ingest = ingestSupply, recheck = recordStoredPolicyReview,
  loadCanonical = () => Supply.find().sort({ _id: 1 }).limit(batchLimit + 1).lean(), current = async () => true } = {}) {
  const review = { rechecked: 0, promoted: 0, unresolved: 0, terminal: 0 };
  for (const { row, decision } of plan.rechecks) {
    if (!(await current())) throw new Error("BOOTSTRAP_LOCK_LOST");
    const result = await recheck(row, decision, { now });
    if (result.action !== "rechecked") throw new Error("BOOTSTRAP_RECHECK_CONFLICT");
    review.rechecked += 1;
    if (result.record.verificationStatus === "VERIFIED") review.promoted += 1;
    else if (["LIKELY", "NEEDS_REVIEW"].includes(result.record.verificationStatus)) review.unresolved += 1;
    else review.terminal += 1;
  }

  const canonical = await loadCanonical();
  if (canonical.length > batchLimit) throw new Error("BOOTSTRAP_BATCH_LIMIT");
  const changes = { created: 0, updated: 0, merged: 0, duplicates: 0 };
  for (const entry of plan.planned.filter((candidate) => candidate.observation && !alreadyImported(candidate, canonical))) {
    if (!(await current())) throw new Error("BOOTSTRAP_LOCK_LOST");
    const matching = canonical.filter((record) => canonicalLegacyMatch(record, entry.observation));
    const exact = matching.find((record) => record.dedupeKey === supplyDedupeKey(entry.observation));
    if (!exact && matching.length > 1) throw new Error("BOOTSTRAP_AMBIGUOUS_DUPLICATE");
    const existing = exact || matching[0];
    const preserveExisting = Boolean(existing && (entry.status !== "VERIFIED" ||
      ["VERIFIED", "EXPIRED", "REJECTED"].includes(existing.verificationStatus) ||
      existing.destinationSource || (existing.evidencePublishedAt && existing.evidencePublishedAt > entry.provenance.evidenceDate)));
    const result = await ingest(entry.observation, { now, preserveExisting, legacyImport: entry.provenance,
      existingDedupeKey: existing?.dedupeKey });
    if (result.isNew) changes.created += 1;
    else if (result.action === "merged") changes.merged += 1;
    else if (result.action === "duplicate") changes.duplicates += 1;
    else changes.updated += 1;
    if (!result.record) throw new Error("BOOTSTRAP_IMPORT_CONFLICT");
    if (existing) canonical[canonical.indexOf(existing)] = result.record;
    else canonical.push(result.record);
  }
  return { ...plan.report, changes, review };
}

function supplyProvenance(canonical) {
  return canonical.map((row) => ({
    company: row.companyName, title: row.opportunityTitle, channelType: row.channelType,
    verificationStatus: row.verificationStatus, source: row.sourceUrl,
    evidence: row.evidenceText?.slice(0, 350), lastCheckedAt: row.lastCheckedAt,
    sourceOpportunityId: row.sourceOpportunityId,
    verificationProvenance: row.verificationProvenance || (row.legacyImports?.length || row.collectorSource === "legacy-verified-import"
      ? "LEGACY_IMPORT" : row.verificationStatus === "VERIFIED" &&
        ["OFFICIAL_EMPLOYER", "OFFICIAL_ATS"].includes(row.sourceRole) ? "OFFICIAL_EVIDENCE" : "AUTOMATED_DISCOVERY"),
    imported: row.collectorSource === "legacy-verified-import" || row.legacyImports?.length > 0,
    discovery: !row.sourceOpportunityId && row.collectorSource !== "legacy-verified-import",
  }));
}

async function supplyBootstrapInventory(now = new Date()) {
  const [total, verified, eligible] = await Promise.all([
    Supply.countDocuments(),
    Supply.find({ verificationStatus: "VERIFIED" }).select("isActive channelType").lean(),
    Supply.find(eligibleSupplyFilter(now)).lean(),
  ]);
  const by = (values) => values.reduce((counts, value) => {
    if (value) counts[value] = (Object.hasOwn(counts, value) ? counts[value] : 0) + 1;
    return counts;
  }, Object.create(null));
  const targets = eligible.map((row) => supplyTarget(row, now)).filter(Boolean);
  const matches = await previewSupplyForProfile(previewProfile, {}, now);
  return {
    total, verified: verified.length, activeVerified: verified.filter((row) => row.isActive).length, eligible: eligible.length,
    byChannel: by(verified.map((row) => row.channelType)),
    byCity: by(targets.flatMap((row) => row.channel.cities || [])),
    byField: by(targets.flatMap((row) => row.channel.preferredFields || [])),
    preview: { profile: previewProfile, total: matches.length,
      samples: matches.slice(0, 10).map(({ company, title, channelType, cities, eligibility, reasons, blockers }) =>
        ({ company, title, channelType, cities, eligibility, reasons, blockers })) },
  };
}

module.exports = { revalidateLegacy, storedPolicy, canonicalLegacyMatch, prepareSupplyBootstrap,
  writeSupplyBootstrap, supplyBootstrapInventory, supplyProvenance };
