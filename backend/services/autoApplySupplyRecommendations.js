const mongoose = require("mongoose");
const Supply = require("../models/AutoApplySupply");
const Tracker = require("../models/ApplicationTracker");
const CompanyApplication = require("../models/CompanyApplication");
const Opportunity = require("../models/Opportunity");
const Campaign = require("../models/CompanyApplicationCampaign");
const Send = require("../models/AutoApplySend");
const Package = require("../models/AutoApplyPackage");
const { findEligibleSupply, eligibleSupplyFilter } = require("./autoApplySupply");
const { normalizeCompanyComparable } = require("./companyDirectorySeeds");
const { normalizeEmail } = require("./autoApplyEmailNetwork");
const { evaluatePreferences } = require("./autoApplyV1");
const { currentEditorialSupply } = require("./autoApplyEditorialSource");
const { manualFields } = require("./applicationTracker");

const stringId = (value) => value ? String(value) : "";
const objectId = (value) => mongoose.isValidObjectId(value) ? value : null;
const normalizeTitle = (value) => String(value || "").normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
const channelPriority = { DARBAK_APPLICATION: 0, EMAIL: 1, EXTERNAL_FORM: 2, COMPANY_PORTAL: 3 };
const unknownReasons = new Set(["التخصصات المقبولة غير محددة", "مدينة التدريب غير محددة", "مجال التدريب التفصيلي غير محدد"]);
const reasonsForExtras = new Set(["مدينة التدريب لا تطابق اختياراتك", "مجال التدريب لا يطابق المجالات التي اخترتها"]);
const isDarbak = (url) => ["darbak.space", "www.darbak.space"].includes(url?.hostname);
const campaignSlug = (url) => isDarbak(url)
  ? url.pathname.match(/^\/apply\/([a-z0-9_-]+)\/?$/i)?.[1] || "" : "";

const nativeOpportunityId = (url) => isDarbak(url)
  ? url.pathname.match(/^\/where-to-train\/opportunity\/(?:[^/]+\/)?([a-f0-9]{24})\/?$/i)?.[1] || "" : "";

function cleanUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password && !url.port ? url : null;
  } catch {
    return null;
  }
}

function supplyTarget(row, now = new Date()) {
  if (row?.verificationStatus !== "VERIFIED" || row.isActive !== true || !Object.hasOwn(channelPriority, row.channelType) ||
    [row.expiresAt, row.deadline, row.classification?.effectiveDeadline].some((date) => date && !(new Date(date) > now))) return null;
  const company = row.employerName || row.companyName;
  const companyNameKey = normalizeCompanyComparable(company);
  if (!companyNameKey || ["unknown", "غير معروف"].includes(companyNameKey)) return null;

  const classification = row.classification?.contentHash === row.contentHash ? row.classification : null;
  const evidence = classification?.extraction;
  const supported = (field) => row[field]?.length ? row[field] : evidence?.[field] || [];
  const emailVerified = row.emailTrainingConfirmed === true || classification?.emailExplicitlySupported === true;
  const email = row.channelType === "EMAIL" && emailVerified ? normalizeEmail(row.destinationEmail) : "";
  const url = row.channelType === "EMAIL" ? null : cleanUrl(row.applicationUrl);
  const slug = campaignSlug(url);
  const nativeId = nativeOpportunityId(url);
  const nativeRoute = slug || nativeId;
  if ((!email && !url) || (row.channelType === "DARBAK_APPLICATION" && !nativeRoute) ||
    (row.channelType !== "DARBAK_APPLICATION" && nativeRoute)) return null;

  const opportunityId = objectId(nativeId || row.opportunityId);
  const titleKey = normalizeTitle(row.opportunityTitle);
  const opportunityKey = `supply:${companyNameKey}:${titleKey || (opportunityId ? String(opportunityId) : slug || email || url?.href)}`;
  const deadline = row.deadline || evidence?.deadline || null;
  const channel = {
    company, companyNormalized: companyNameKey, companyId: row.companyId, email,
    verificationStatus: "verified", acceptsTrainingApplications: true,
    channelType: titleKey ? "active_opportunity" : "evergreen_training",
    majors: supported("majors"), allMajors: row.allMajors === true, cities: supported("cities"), allSaudi: row.allSaudi === true,
    remote: (row.remote === true && row.geographyStatus === "REMOTE_SAUDI_ELIGIBLE") || evidence?.remote === true,
    preferredFields: supported("fields"), expiresAt: row.expiresAt,
    requiredDocuments: {
      resume: "required",
      academicTranscript: supported("requiredDocuments").includes("academic_transcript") ? "required" : "unknown",
      trainingLetter: supported("requiredDocuments").includes("training_letter") ? "required" : "unknown",
    },
  };
  return { channel, opportunityKey, opportunityId, slug, nativeId, deadline, requiredDocuments: supported("requiredDocuments"),
    url: slug ? `/apply/${slug}` : nativeId ? url.pathname : url?.href,
    opportunity: { _id: opportunityId, title: row.opportunityTitle, educationLevels: supported("educationLevels"),
      trainingTypes: [row.trainingType || evidence?.trainingType].filter(Boolean), deadline } };
}

function matchSupply(row, profile, now = new Date()) {
  const target = supplyTarget(row, now);
  if (!target) return null;
  const { channel, opportunity } = target;
  const preferredFields = [...(profile.preferredFields || []).filter((field) => field !== "أخرى"), profile.customField].filter(Boolean);
  const result = evaluatePreferences({ ...profile, preferredFields }, channel,
    opportunity, false, now);
  if (!result) return null;
  if (result.eligibility === "not_eligible" &&
    (!result.reasons.length || !result.blockers.filter((reason) => !unknownReasons.has(reason)).every((reason) => reasonsForExtras.has(reason)))) return null;
  return { targetKey: target.opportunityKey, companyKey: String(channel.companyId || channel.companyNormalized),
    supplyId: String(row._id), companyId: channel.companyId || null, opportunityId: target.opportunityId,
    company: channel.company, title: opportunity.title || "تقديم تدريب عام", cities: channel.cities || [], remote: channel.remote,
    channelType: row.channelType, deadline: target.deadline, ...result };
}

async function eligibleRecord(id, contentHash, classificationHash) {
  if (!objectId(id)) return null;
  const row = await Supply.findOne({ ...eligibleSupplyFilter(), _id: id, ...(contentHash ? { contentHash } : {}),
    ...(classificationHash !== undefined ? { classificationHash: classificationHash || null } : {}),
  }).lean();
  return row ? (await currentEditorialSupply([row], new Date()))[0] || null : null;
}

async function discoverSupply(user, profile, audit) {
  const now = new Date();
  const userId = user._id;
  const normalizedEmail = normalizeEmail(user.email || user.contact || user.normalizedContact);
  const applicant = normalizedEmail ? { $or: [{ studentId: userId }, { normalizedEmail }] } : { studentId: userId };
  const [tracked, applications, sends] = await Promise.all([
    Tracker.find({ studentId: userId, isTest: { $ne: true } }).select("opportunityId autoApplySupplyKey companyName roleTitle").lean(),
    CompanyApplication.find({ ...applicant, isDemo: { $ne: true } }).select("opportunityId organizationName opportunityTitle campaignId").lean(),
    Send.find({ userId, isTest: false, status: "accepted" }).select("opportunityId channelId packageId").lean(),
  ]);
  const inactivePackages = await Package.find({ userId, $or: [{ status: "skipped" }, { _id: { $in: sends.map((item) => item.packageId) } }] }).select("targetKey").lean();
  return previewSupplyForProfile(profile, { tracked, applications, sends, inactivePackages, audit }, now);
}

async function previewSupplyForProfile(profile, { tracked = [], applications = [], sends = [], inactivePackages = [], audit } = {}, now = new Date()) {
  const seenIds = new Set([...tracked, ...applications, ...sends].map((item) => stringId(item.opportunityId)).filter(Boolean));
  const seenSupplyIds = new Set(sends.map((item) => stringId(item.channelId)));
  const sentPackageIds = new Set(sends.map((item) => stringId(item.packageId)).filter(Boolean));
  const appliedKeys = new Set([
    ...tracked.map((item) => item.autoApplySupplyKey || `supply:${normalizeCompanyComparable(item.companyName)}:${normalizeTitle(item.roleTitle)}`),
    ...applications.map((item) => `supply:${normalizeCompanyComparable(item.organizationName)}:${normalizeTitle(item.opportunityTitle)}`),
    ...inactivePackages.filter((item) => sentPackageIds.has(stringId(item._id))).map((item) => item.targetKey),
  ]);
  const skippedKeys = new Set(inactivePackages.map((item) => item.targetKey));
  const appliedCampaigns = new Set(applications.map((item) => stringId(item.campaignId)));
  const matches = [];
  let afterId;
  while (true) {
    const page = await findEligibleSupply({ now, limit: 100, afterId });
    if (!page.length) break;
    afterId = page[page.length - 1]._id;
    const current = await currentEditorialSupply(page, now);
    if (audit) audit.eligibleSupply += current.length;
    const nativeTargets = current.filter((row) => row.channelType === "DARBAK_APPLICATION")
      .map((row) => supplyTarget(row, now)).filter(Boolean);
    const slugs = nativeTargets.map((target) => target.slug).filter(Boolean);
    const nativeIds = nativeTargets.map((target) => target.nativeId).filter(Boolean);
    const nativeOpportunities = nativeIds.length ? await Opportunity.find({ _id: { $in: nativeIds },
      isDarbakApplication: true, status: "active", $or: [{ deadline: null }, { deadline: { $gt: now } }],
    }).select("companyApplicationCampaignId").lean() : [];
    const opportunityCampaigns = new Map(nativeOpportunities.map((item) => [String(item._id), item.companyApplicationCampaignId]));
    const ids = [...opportunityCampaigns.values()].filter((id) => objectId(id));
    const campaigns = slugs.length || ids.length ? await Campaign.find({
      $or: [{ slug: { $in: slugs } }, { _id: { $in: ids } }], status: "open",
      $and: [{ $or: [{ applicationDeadline: null }, { applicationDeadline: { $gt: now } }] }],
    }).select("slug companyId organizationName").lean() : [];
    const bySlug = new Map(campaigns.map((item) => [item.slug, item]));
    const byId = new Map(campaigns.map((item) => [String(item._id), item]));
    for (const row of current) {
      const match = matchSupply(row, profile, now);
      if (!match) continue;
      if (appliedKeys.has(match.targetKey) || seenIds.has(stringId(match.opportunityId)) || seenSupplyIds.has(match.supplyId)) {
        if (audit) audit.alreadyApplied += 1;
        continue;
      }
      if (skippedKeys.has(match.targetKey)) continue;
      if (row.channelType === "DARBAK_APPLICATION") {
        const { slug, nativeId } = supplyTarget(row, now);
        const campaign = slug ? bySlug.get(slug) : byId.get(String(opportunityCampaigns.get(nativeId)));
        if (!campaign ||
          (row.companyId && campaign.companyId ? String(row.companyId) !== String(campaign.companyId) :
            normalizeCompanyComparable(match.company) !== normalizeCompanyComparable(campaign.organizationName))) continue;
        if (appliedCampaigns.has(String(campaign._id))) {
          if (audit) audit.alreadyApplied += 1;
          continue;
        }
      }
      matches.push(match);
    }
    if (page.length < 100) break;
  }
  const uniqueMatches = dedupeMatches(matches);
  if (audit) audit.hiddenDuplicates = matches.length - uniqueMatches.length;
  return uniqueMatches;
}

function dedupeMatches(matches) {
  const tier = { eligible: 0, needs_review: 1, not_eligible: 2 };
  const sorted = [...matches].sort((a, b) => tier[a.eligibility] - tier[b.eligibility] ||
    channelPriority[a.channelType] - channelPriority[b.channelType] || a.company.localeCompare(b.company, "ar"));
  const keys = new Set(), ids = new Set();
  return sorted.filter((item) => {
    const opportunityId = stringId(item.opportunityId);
    if (keys.has(item.targetKey) || (opportunityId && ids.has(opportunityId))) return false;
    keys.add(item.targetKey);
    if (opportunityId) ids.add(opportunityId);
    return true;
  });
}

async function recordExternalApplication(user, target) {
  const studentId = user._id;
  const fields = manualFields({ companyName: target.channel.company.slice(0, 180),
    roleTitle: target.opportunity.title?.slice(0, 180), city: target.channel.cities?.join("، ").slice(0, 120) });
  const filter = target.opportunityId ? { studentId, opportunityId: target.opportunityId }
    : { studentId, autoApplySupplyKey: target.opportunityKey };
  try {
    return await Tracker.findOneAndUpdate(filter, { $setOnInsert: { ...fields, ...filter,
      autoApplySupplyKey: target.opportunityKey, opportunityUrl: target.url,
      normalizedEmail: normalizeEmail(user.email || user.contact || user.normalizedContact) || "",
      sourceType: "external_link", applicationMethod: "external_link",
    } }, { new: true, upsert: true, runValidators: true }).lean();
  } catch (error) {
    if (error.code !== 11000) throw error;
    const record = await Tracker.findOne(filter).lean();
    if (!record) throw error;
    return record;
  }
}

function recommendationMetric(event, count = 1) {
  console.info(JSON.stringify({ event: `auto_apply_supply_${event}`, count }));
}

module.exports = { previewSupplyForProfile, matchSupply, dedupeMatches, discoverSupply, eligibleRecord, supplyTarget,
  recordExternalApplication, recommendationMetric };
