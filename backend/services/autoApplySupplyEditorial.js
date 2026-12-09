const { createHash } = require("node:crypto");
const mongoose = require("mongoose");
const Supply = require("../models/AutoApplySupply");
const Opportunity = require("../models/Opportunity");
const Candidate = require("../models/OpportunityCandidate");
const Channel = require("../models/AutoApplyEmailChannel");
const { programType } = require("./autoApplySupplyExtraction");
const { normalizeCompanyComparable: comparable } = require("./companyDirectorySeeds");
const { blockedInbox } = require("./autoApplyEmailNetwork");
const { trainingEmailEvidence, classifyByPolicy } = require("./autoApplySupplyClassificationPolicy");
const { ingestSupply, supplyDedupeKey, urlIdentity, eligibleSupplyFilter } = require("./autoApplySupply");
const { supplyBootstrapInventory } = require("./autoApplySupplyBootstrap");
const { sourceUrl, sourceFields, closingTime, activeSource, publishedDestination, openCampaign,
  loadCampaigns, currentEditorialSupply } = require("./autoApplyEditorialSource");

const types = new Set(["coop", "internship", "summer"]);
const ids = (value) => value ? String(value) : "";
const text = (value, n) => String(value || "").trim().slice(0, n);

function editorialReview(row, evidence, candidate) {
  const type = programType(row.title || "", [row.title, evidence].join("\n"));
  return { type: type || candidate?.programType || "unknown",
    reviewed: candidate?.status === "published" ||
      (row.sourceType === "admin" && !row.automationKey && !row.automationCheck?.autoPublished &&
        (!row.autoFetch?.foundAt || Boolean(row.autoFetch.reviewedAt))) };
}

function reviewedEmail(channel, row, now) {
  return channel && channel.verificationStatus === "verified" && channel.acceptsTrainingApplications === true &&
    channel.verifiedAt && new Date(channel.verifiedAt) <= now && channel.evidenceDate &&
    new Date(channel.evidenceDate) <= now && channel.evidenceTextSummary &&
    (channel.evidenceUrl || (channel.evidenceType === "official_company_reply" && channel.verificationRespondedAt)) &&
    ["active_opportunity", "evergreen_training"].includes(channel.channelType) &&
    (!channel.expiresAt || new Date(channel.expiresAt) > now) &&
    (channel.channelType === "evergreen_training" ? +now - +new Date(channel.evidenceDate) <= 366 * 86400000 :
      ids(channel.activeOpportunityId) === ids(row._id) &&
      (channel.expiresAt || +now - +new Date(channel.evidenceDate) <= 90 * 86400000)) &&
    ((channel.companyId && row.companyId && ids(channel.companyId) === ids(row.companyId)) ||
      comparable(channel.company) === comparable(row.organizationName));
}

function publishedObservation(row, { candidate, campaign, channel, now = new Date() } = {}) {
  const evidence = [row.note, ...(row.requirements || [])].filter(Boolean).join("\n");
  const { type, reviewed } = editorialReview(row, evidence, candidate);
  if (!activeSource(row, now) || !types.has(type) || !reviewed || /(?:full.time (?:job|employment)|volunteer role|دوام كامل|فرصة تطوعية)/i.test(row.title)) return null;
  const destination = publishedDestination(row);
  if (!destination || (destination.channelType === "DARBAK_APPLICATION" && !openCampaign(campaign, now))) return null;
  const opportunityId = ids(row._id);
  const proof = destination.channelType === "EMAIL" &&
    trainingEmailEvidence({ evidenceText: evidence, destinationEmail: destination.destinationEmail }, row.title);
  const adminProof = destination.channelType === "EMAIL" && !blockedInbox(destination.destinationEmail) && channel?.email === destination.destinationEmail && reviewedEmail(channel, row, now);
  const verified = destination.channelType !== "EMAIL" || Boolean(proof || adminProof);
  const deadlines = [closingTime(row.deadline), destination.channelType === "DARBAK_APPLICATION" ? closingTime(campaign.applicationDeadline) : null].filter(Boolean);
  const deadline = deadlines.length ? new Date(Math.min(...deadlines.map(Number))) : null;
  return {
    companyName: text(row.organizationName, 300), companyId: row.companyId, opportunityTitle: text(row.title, 300),
    opportunityId, sourceOpportunityId: opportunityId, trainingType: type, sourceUrl: sourceUrl(opportunityId),
    ...(destination.channelType === "DARBAK_APPLICATION" ? { sourceCampaignId: ids(campaign._id) } : {}),
    ...destination, sharedApplicationUrl: true, sourceType: "darbak_editorial_opportunity", collectorSource: "darbak-editorial",
    verificationProvenance: "DARBAK_EDITORIAL",
    verificationSource: verified ? (proof ? "DARBAK_EDITORIAL_STORED_EMAIL_EVIDENCE" : adminProof
      ? "DARBAK_ADMIN_EMAIL_CHANNEL" : "DARBAK_EDITORIAL_PUBLISHED_DESTINATION") : "",
    verificationStatus: verified ? "VERIFIED" : "NEEDS_REVIEW",
    verificationReason: verified ? (destination.channelType === "EMAIL"
      ? "DARBAK_EDITORIAL + documented training application email" : "DARBAK_EDITORIAL + published application destination")
      : "Published inbox requires explicit confirmation that it accepts training applications.",
    emailTrainingConfirmed: destination.channelType === "EMAIL" && verified ? true : null,
    evidenceText: text([row.title, evidence, adminProof && channel.evidenceTextSummary].filter(Boolean).join("\n"), 4000),
    emailEvidenceText: proof?.quote,
    cities: row.cities?.length ? row.cities : row.city ? [row.city] : [],
    majors: (row.specialties || []).filter((item) => !/^(?:all\b|جميع|كل |عام$|__)/i.test(item)),
    fields: [],
    remote: row.trainingMode === "remote" ? true : null,
    deadline, expiresAt: adminProof ? channel.expiresAt : null, isActive: true, lastCheckedAt: now,
  };
}

function equivalent(row, observation) {
  if (row.channelType !== observation.channelType) return false;
  if (row.sourceOpportunityId) return ids(row.sourceOpportunityId) === observation.sourceOpportunityId;
  if (row.opportunityId && ids(row.opportunityId) === observation.opportunityId) return true;
  if (comparable(row.employerName || row.companyName) !== comparable(observation.companyName)) return false;
  const titleMatch = comparable(row.opportunityTitle) === comparable(observation.opportunityTitle);
  if (row.channelType === "EMAIL") return row.destinationEmail === observation.destinationEmail && titleMatch;
  if (!row.applicationUrl || !observation.applicationUrl) return false;
  if (urlIdentity(row.applicationUrl) !== urlIdentity(observation.applicationUrl)) return false;
  return titleMatch || !/^\/(?:[a-z]{2}\/)?(?:careers?|jobs?|apply|opportunities)\/?$/i.test(new URL(row.applicationUrl).pathname);
}

function explicitConfirmation(input, row, now = new Date()) {
  if (!input || !["COMPANY_ADVERTISING", "COMPANY_APPLICATION_CAMPAIGN", "ADMIN_COMPANY_COMMUNICATION"].includes(input.source) ||
    input.destinationEmail !== row.destinationEmail || !input.confirmedAt || !(new Date(input.confirmedAt) <= now) ||
    !input.evidence || blockedInbox(row.destinationEmail) ||
    (input.source === "COMPANY_ADVERTISING" && !mongoose.isValidObjectId(input.orderId)) ||
    (input.source === "COMPANY_APPLICATION_CAMPAIGN" && !mongoose.isValidObjectId(input.campaignId)) ||
    (input.source === "ADMIN_COMPANY_COMMUNICATION" && (!input.companyId || ids(input.companyId) !== ids(row.companyId)))) return null;
  return { ...row, verificationProvenance: "COMPANY_CONFIRMED", verificationSource: input.source,
    companyConfirmation: { source: input.source, confirmedAt: new Date(input.confirmedAt),
      companyId: ids(input.companyId), campaignId: ids(input.campaignId), orderId: ids(input.orderId) },
    emailEvidenceText: text(input.evidence, 1500), emailTrainingConfirmed: true, verificationStatus: "VERIFIED",
    verificationReason: "Company supplied and confirmed this email for training applications." };
}

async function prepareEditorial(now = new Date()) {
  const max = 1000;
  const [opportunities, canonical, candidateRows] = await Promise.all([
    Opportunity.find({ status: { $in: ["active", "expired"] } }).select(sourceFields).sort({ _id: 1 }).limit(max + 1).lean(),
    Supply.find().limit(max + 1).lean(),
    Candidate.find({ status: "published", publishedOpportunityId: { $ne: null } }).select("publishedOpportunityId status programType").limit(max + 1).lean(),
  ]);
  if ([opportunities, canonical, candidateRows].some((rows) => rows.length > max)) throw new Error("EDITORIAL_BATCH_LIMIT");
  const byOpportunity = new Map(candidateRows.map((row) => [ids(row.publishedOpportunityId), row]));
  const campaigns = await loadCampaigns(opportunities);
  const potentialEmails = opportunities.map(publishedDestination).filter((item) => item?.channelType === "EMAIL").map((item) => item.destinationEmail);
  const channels = potentialEmails.length ? await Channel.find({ email: { $in: potentialEmails }, verificationStatus: "verified" }).lean() : [];
  const counts = { published: opportunities.length, openTraining: 0, expiredClosed: 0, external: 0,
    native: 0, email: 0, applicationUrl: 0, unsafeOrUnsupportedDestination: 0,
    byTrainingType: {}, byApplicationMethod: {} };
  const planned = [];
  for (const row of opportunities) {
    const candidate = byOpportunity.get(ids(row._id));
    const { type } = editorialReview(row, row.note || "", candidate);
    const increment = (target, key) => { target[key] = (target[key] || 0) + 1; };
    increment(counts.byTrainingType, type);
    increment(counts.byApplicationMethod, row.applicationMethod || "unknown");
    if (/^https?:\/\//i.test(row.applicationUrl || "")) counts.applicationUrl += 1;
    const campaign = campaigns.get(row.companyApplicationCampaignId);
    const destination = publishedDestination(row);
    if (!activeSource(row, now) || (row.isDarbakApplication && !openCampaign(campaign, now))) {
      counts.expiredClosed += 1;
      continue;
    }
    if (!types.has(type)) continue;
    counts.openTraining += 1;
    if (destination?.channelType === "EMAIL") counts.email += 1;
    else if (destination?.channelType === "DARBAK_APPLICATION") counts.native += 1;
    else if (destination) counts.external += 1;
    else counts.unsafeOrUnsupportedDestination += 1;
    const channel = channels.find((item) => item.email === destination?.destinationEmail && reviewedEmail(item, row, now));
    const observation = publishedObservation(row, { candidate, campaign, channel, now });
    if (observation) planned.push(observation);
  }
  const token = createHash("sha256").update(JSON.stringify([counts, planned.map(({ lastCheckedAt, ...row }) => row),
    canonical.map((row) => [ids(row._id), row.__v, row.contentHash]).sort()])).digest("hex");
  return { counts, planned, canonical, token };
}

async function importEditorial(plan, { now = new Date(), current = async () => true, ingest = ingestSupply } = {}) {
  const counts = { created: 0, updated: 0, merged: 0, duplicates: 0, skippedConflicts: 0,
    verifiedExternal: 0, verifiedDarbak: 0, verifiedEmail: 0, emailNeedsReview: 0 };
  for (const entry of plan.planned) {
    if (!(await current())) throw new Error("EDITORIAL_BOOTSTRAP_LOCK_LOST");
    const matches = plan.canonical.filter((row) => equivalent(row, entry));
    const exact = matches.find((row) => row.dedupeKey === supplyDedupeKey(entry)) ||
      matches.find((row) => ids(row.sourceOpportunityId) === entry.sourceOpportunityId);
    if (!exact && matches.length > 1) { counts.skippedConflicts += 1; continue; }
    const previous = exact || matches[0];
    const protectedEmail = previous?.channelType === "EMAIL" && previous.verificationStatus === "VERIFIED" &&
      previous.destinationEmail === entry.destinationEmail && (previous.emailTrainingConfirmed === true ||
        (previous.classification?.contentHash === previous.contentHash && previous.classification?.emailExplicitlySupported === true)) &&
      (!previous.expiresAt || previous.expiresAt > now);
    const keepProof = protectedEmail && (entry.verificationStatus !== "VERIFIED" ||
      previous.verificationSource === "DARBAK_EDITORIAL_MANUAL" || previous.verificationProvenance === "COMPANY_CONFIRMED");
    const observation = keepProof ? { ...entry, ...Object.fromEntries(
      ["verificationSource", "verificationReason", "verificationStatus",
        "companyConfirmation", "verifiedBy", "verifiedAt", "emailEvidenceText"].map((key) => [key, previous[key]])),
      verificationProvenance: previous.verificationProvenance || "OFFICIAL_EVIDENCE", emailTrainingConfirmed: true,
      expiresAt: previous.expiresAt || previous.classification?.effectiveDeadline || entry.expiresAt,
    } : entry;
    const result = await ingest(observation, { now, existingDedupeKey: previous?.dedupeKey });
    if (!result.record) throw new Error("EDITORIAL_BOOTSTRAP_CONFLICT");
    if (result.isNew) counts.created += 1;
    else if (result.action === "duplicate") counts.duplicates += 1;
    else if (previous && !previous.sourceOpportunityId) counts.merged += 1;
    else counts.updated += 1;
    if (previous) plan.canonical[plan.canonical.indexOf(previous)] = result.record.toObject?.() || result.record;
    else plan.canonical.push(result.record.toObject?.() || result.record);
    if (result.record.verificationStatus === "VERIFIED") {
      if (entry.channelType === "EMAIL") counts.verifiedEmail += 1;
      else if (entry.channelType === "DARBAK_APPLICATION") counts.verifiedDarbak += 1;
      else counts.verifiedExternal += 1;
    } else if (entry.channelType === "EMAIL" && result.record.verificationStatus === "NEEDS_REVIEW") counts.emailNeedsReview += 1;
  }
  return counts;
}

async function editorialReport(now = new Date()) {
  const [inventory, candidates, queue] = await Promise.all([
    supplyBootstrapInventory(now),
    Supply.find(eligibleSupplyFilter(now)).lean(),
    Supply.find({ sourceOpportunityId: { $ne: null }, channelType: "EMAIL", verificationStatus: "NEEDS_REVIEW" })
      .select("companyName opportunityTitle sourceOpportunityId channelType sourceUrl verificationProvenance verificationStatus destinationEmail evidenceText contentHash")
      .sort({ _id: 1 }).limit(100).lean(),
  ]);
  const [eligible, currentQueue] = await Promise.all([
    currentEditorialSupply(candidates, now), currentEditorialSupply(queue, now),
  ]);
  const byChannel = Object.fromEntries(Supply.channelTypes.map((type) => [type, eligible.filter((row) => row.channelType === type).length]));
  return { inventory: { ...inventory, eligible: eligible.length, byEligibleChannel: byChannel }, queue: currentQueue.map((row) => ({ ...row, canApprove: !blockedInbox(row.destinationEmail) })) };
}

async function approveEditorialEmail(id, body, now = new Date()) {
  if (!mongoose.isValidObjectId(id) || body.confirmed !== true) return null;
  const existing = await Supply.findOne({ _id: id, channelType: "EMAIL", verificationStatus: "NEEDS_REVIEW",
    verificationProvenance: "DARBAK_EDITORIAL", contentHash: body.contentHash }).lean();
  if (!existing?.sourceOpportunityId || blockedInbox(existing.destinationEmail)) return null;
  const [current] = await currentEditorialSupply([existing], now);
  if (!current) return null;
  const result = await ingestSupply({ ...existing, isActive: true, verificationStatus: "VERIFIED", emailTrainingConfirmed: true,
    verificationSource: "DARBAK_EDITORIAL_MANUAL", verifiedBy: "darbak-admin", verifiedAt: now, lastCheckedAt: now,
    verificationReason: "Darbak admin explicitly confirmed this inbox is a training application destination." },
  { now, existingDedupeKey: existing.dedupeKey, expectedContentHash: body.contentHash });
  return result.record;
}

async function bridgePublishedOpportunity(opportunityId, candidate, { evidenceOnly = false, now = new Date() } = {}) {
  const row = await Opportunity.findById(opportunityId).select(sourceFields).lean();
  if (!activeSource(row, now)) return null;
  const destination = publishedDestination(row);
  if (!destination) return null;
  const campaigns = await loadCampaigns([row]);
  const channel = destination.destinationEmail && await Channel.find({
    email: destination.destinationEmail, verificationStatus: "verified",
  }).lean().then((rows) => rows.find((item) => reviewedEmail(item, row, now)));
  let observation = publishedObservation(row, { candidate, campaign: campaigns.get(row.companyApplicationCampaignId), channel, now });
  if (!observation) return null;
  const exactEmails = destination.channelType === "EMAIL" ? (candidate.discoveryChannels || []).filter((item) =>
    item.channelType === "EMAIL" && item.destinationEmail === destination.destinationEmail &&
    comparable(item.employerName || item.companyName) === comparable(row.organizationName) &&
    comparable(item.opportunityTitle) === comparable(row.title) &&
    ["OFFICIAL_EMPLOYER", "OFFICIAL_ATS"].includes(item.sourceRole)) : [];
  for (const item of exactEmails) {
    const proof = classifyByPolicy(item, { isTrainingRelevant: true, evidenceQuotes: [] }, now);
    if (proof.status !== "VERIFIED" || !proof.emailExplicitlySupported) continue;
    observation = { ...observation, emailTrainingConfirmed: true, verificationStatus: "VERIFIED",
      verificationSource: "OFFICIAL_DISCOVERY_APPLICATION_EVIDENCE",
      verificationReason: proof.reason, emailEvidenceText: trainingEmailEvidence(item, item.opportunityTitle).quote,
      officialApplicationSourceUrl: item.officialApplicationSourceUrl || item.sourceUrl,
      ...(proof.effectiveDeadline ? { expiresAt: proof.effectiveDeadline } : {}),
    };
    break;
  }
  if (evidenceOnly && observation.verificationSource !== "OFFICIAL_DISCOVERY_APPLICATION_EVIDENCE") return null;
  const identities = [{ dedupeKey: supplyDedupeKey(observation) }, { sourceOpportunityId: row._id }];
  if (observation.applicationUrl) identities.push({ applicationUrl: observation.applicationUrl });
  if (observation.destinationEmail) identities.push({ destinationEmail: observation.destinationEmail });
  const canonical = await Supply.find({ channelType: observation.channelType, $or: identities }).limit(100).lean();
  return importEditorial({ canonical, planned: [observation] }, { now });
}

module.exports = { publishedObservation, equivalent, explicitConfirmation, prepareEditorial, importEditorial, editorialReport, approveEditorialEmail, bridgePublishedOpportunity };
