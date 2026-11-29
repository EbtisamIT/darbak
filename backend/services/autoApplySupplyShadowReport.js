const Run = require("../models/AutoApplySupplyRun");
const Supply = require("../models/AutoApplySupply");
const { eligibleSupplyFilter } = require("./autoApplySupply");

const RIYADH_OFFSET = 3 * 3600000;
const DAY = 24 * 3600000;
function summarizeShadowRuns(today, recentDiscovery, recentShadow, now) {
  const started = new Date(Math.floor((+now + RIYADH_OFFSET) / DAY) * DAY - RIYADH_OFFSET);
  const daily = { date: new Date(+started + RIYADH_OFFSET).toISOString().slice(0, 10),
    created: 0, updated: 0, duplicates: 0, classified: 0, newVerified: 0, newLikely: 0, newNeedsReview: 0,
    rejected: 0, expired: 0, rechecked: 0, promoted: 0, unresolved: 0, collectorFailures: 0, aiFailures: 0, fetchFailures: 0 };
  for (const run of today) {
    const metrics = run.metrics || {};
    daily.classified += metrics.ai?.successfulClassifications || 0;
    daily.aiFailures += metrics.ai?.failedClassifications || 0;
    daily.fetchFailures += metrics.fetchFailures || 0;
    daily.collectorFailures += run.trigger === "scheduler" && ["failed", "interrupted"].includes(run.status) ? 1 : 0;
    if (run.trigger === "scheduler") {
      daily.created += metrics.created || 0;
      daily.updated += metrics.updated || 0;
      daily.duplicates += metrics.duplicates || 0;
      daily.newVerified += metrics.statuses?.VERIFIED || 0;
      daily.newLikely += metrics.statuses?.LIKELY || 0;
      daily.newNeedsReview += metrics.statuses?.NEEDS_REVIEW || 0;
      daily.rejected += metrics.statuses?.REJECTED || 0;
      daily.expired += metrics.statuses?.EXPIRED || 0;
    } else {
      daily.rechecked += metrics.rechecked || 0;
      daily.promoted += metrics.promoted || 0;
      daily.unresolved += metrics.unresolved || 0;
      daily.rejected += metrics.rejected || 0;
      daily.expired += metrics.expired || 0;
    }
  }
  const discovery = recentDiscovery.slice(0, 3);
  const ai = recentShadow.filter((run) => (run.metrics?.ai?.aiCalls || 0) > 0).slice(0, 3);
  const warnings = [];
  if (discovery.length === 3 && discovery.every((run) => ["failed", "interrupted"].includes(run.status))) warnings.push("DISCOVERY_FAILED_REPEATEDLY");
  if (discovery.length === 3 && discovery.every((run) => !run.metrics?.pagesFetched)) warnings.push("NO_PAGES_FETCHED_REPEATEDLY");
  if (ai.length === 3 && ai.every((run) => run.metrics.ai.failedClassifications > 0 && !run.metrics.ai.successfulClassifications)) {
    warnings.push("CLASSIFICATION_FAILED_REPEATEDLY");
  }
  return { daily, warnings };
}

async function shadowSupplyReport(now = new Date(), runModel = Run, supplyModel = Supply) {
  const start = new Date(Math.floor((+now + RIYADH_OFFSET) / DAY) * DAY - RIYADH_OFFSET);
  const closed = { finishedAt: { $ne: null }, trigger: { $in: ["scheduler", "verification"] } };
  const fields = "trigger status startedAt finishedAt metrics";
  const [today, recentDiscovery, recentShadow, verifiedEligibleSupplyCount] = await Promise.all([
    runModel.find({ ...closed, finishedAt: { $gte: start, $lte: now } }).sort({ startedAt: -1 }).select(fields).limit(50).lean(),
    runModel.find({ ...closed, trigger: "scheduler" }).sort({ startedAt: -1 }).select(fields).limit(3).lean(),
    runModel.find(closed).sort({ startedAt: -1 }).select(fields).limit(20).lean(),
    supplyModel.countDocuments(eligibleSupplyFilter(now)),
  ]);
  const { daily, warnings } = summarizeShadowRuns(today, recentDiscovery, recentShadow, now);
  return { daily, warnings, verifiedEligibleSupplyCount,
    latestDiscovery: recentDiscovery[0] || null, latestVerification: recentShadow.find((run) => run.trigger === "verification") || null };
}

module.exports = { shadowSupplyReport, summarizeShadowRuns };
