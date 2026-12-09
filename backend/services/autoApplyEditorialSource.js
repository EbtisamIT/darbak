const mongoose = require("mongoose");
const Opportunity = require("../models/Opportunity");
const Campaign = require("../models/CompanyApplicationCampaign");
const { publicSearchUrl } = require("./autoApplySupplyDynamicSearch");
const { normalizeEmail } = require("./autoApplyEmailNetwork");
const { channelForUrl } = require("./autoApplySupplyExtraction");

const sourceUrl = (id) => `https://darbak.space/where-to-train/opportunity/${id}`;
const idOf = (value) => value ? String(value) : "";
const sourceFields = "organizationName companyId title city cities specialties keywords note requirements trainingMode targetAudience status deadline applicationMethod applicationUrl applicationEmail isDarbakApplication companyApplicationCampaignId sourceType automationKey automationCheck autoFetch linkCheck createdAt updatedAt sourceUrl";
const emailPattern = /^[^\s@<>,;:"/\\]+@(?:[a-z\d-]+\.)+[a-z]{2,}$/i;

function closingTime(value) {
  if (!value) return null;
  const date = new Date(value);
  if (!Number.isFinite(+date)) return null;
  date.setHours(23, 59, 59, 999);
  return date;
}

function activeSource(row, now) {
  return row?.status === "active" && (!row.deadline || closingTime(row.deadline) > now) &&
    !(["closed", "gone"].includes(row.linkCheck?.state) &&
      (!row.linkCheck.url || row.linkCheck.url === row.applicationUrl) &&
      !(row.linkCheck.keptOpenAt && row.linkCheck.keptOpenAt >= row.linkCheck.checkedAt));
}

function publishedDestination(row) {
  if (row.isDarbakApplication && row.applicationMethod === "darbak") {
    return { channelType: "DARBAK_APPLICATION", applicationUrl: sourceUrl(row._id) };
  }
  const raw = String(row.applicationUrl || "").trim();
  const candidateEmail = normalizeEmail(row.applicationEmail || raw);
  if ((row.applicationMethod === "email" || /^mailto:/i.test(raw) || row.applicationEmail || emailPattern.test(raw)) &&
    emailPattern.test(candidateEmail)) return { channelType: "EMAIL", destinationEmail: candidateEmail };
  const applicationUrl = publicSearchUrl(raw);
  if (!applicationUrl || ["manual", "darbak", "email"].includes(row.applicationMethod)) return null;
  const { hostname, pathname, search } = new URL(applicationUrl);
  if (/(?:^|\.)darbak\.space$/i.test(hostname) || (/^\/(?:(?:en|ar)\/?)?$/i.test(pathname) && !search)) return null;
  return { channelType: channelForUrl(applicationUrl), applicationUrl };
}

function openCampaign(row, now) {
  return row?.status === "open" && Boolean(row.slug) && (!row.applicationDeadline || closingTime(row.applicationDeadline) > now);
}

async function loadCampaigns(opportunities, CampaignModel = Campaign) {
  const ids = [...new Set(opportunities.map((opportunity) => opportunity.companyApplicationCampaignId).filter((id) => mongoose.isValidObjectId(id)))];
  const rows = ids.length ? await CampaignModel.find({ _id: { $in: ids } })
    .select("status slug applicationDeadline").lean() : [];
  return new Map(rows.map((row) => [idOf(row._id), row]));
}

async function currentEditorialSupply(rows, now, { OpportunityModel = Opportunity, CampaignModel = Campaign } = {}) {
  const ids = [...new Set(rows.map((row) => idOf(row.sourceOpportunityId)).filter((id) => mongoose.isValidObjectId(id)))];
  if (!ids.length) return rows.filter((row) => !row.sourceOpportunityId);
  const sources = await OpportunityModel.find({ _id: { $in: ids } }).select(sourceFields).lean();
  const campaigns = await loadCampaigns(sources, CampaignModel);
  const byId = new Map(sources.map((row) => [idOf(row._id), row]));
  return rows.filter((row) => {
    if (!row.sourceOpportunityId) return true;
    const source = byId.get(idOf(row.sourceOpportunityId));
    if (!activeSource(source, now)) return false;
    const destination = publishedDestination(source);
    if (!destination || destination.channelType !== row.channelType) return false;
    if (row.channelType === "EMAIL") return destination.destinationEmail === row.destinationEmail;
    if (row.channelType === "DARBAK_APPLICATION" &&
      (!openCampaign(campaigns.get(source.companyApplicationCampaignId), now) ||
        source.companyApplicationCampaignId !== row.sourceCampaignId)) return false;
    return destination.applicationUrl === row.applicationUrl;
  });
}

module.exports = { sourceUrl, sourceFields, closingTime, activeSource, publishedDestination, openCampaign, loadCampaigns, currentEditorialSupply };
