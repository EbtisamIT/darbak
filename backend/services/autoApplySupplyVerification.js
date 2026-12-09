const Supply = require("../models/AutoApplySupply");
const { eligibleSupplyFilter, recordSupplyRecheck, refreshSupplyEvidence } = require("./autoApplySupply");
const { mongoRuns } = require("./autoApplySupplyCollector");
const { classifySupplyBatch, emptyAiMetrics } = require("./autoApplySupplyClassifier");
const { classifyByPolicy } = require("./autoApplySupplyClassificationPolicy");
const { approvedEmployerSource, resolveApplicationDestination } = require("./autoApplySupplyDestination");
const { dynamicSource, publicSearchUrl } = require("./autoApplySupplyDynamicSearch");
const { extractPage } = require("./autoApplySupplyExtraction");
const { normalizeCompanyComparable } = require("./companyDirectorySeeds");
const { createReader, pinnedRequest } = require("./opportunityDiscovery/http");
const { registrySources } = require("./opportunityDiscovery/management");
const { configuredSearchProvider, searchOpportunityUrls } = require("./opportunityDiscovery/search");

const UNRESOLVED = ["LIKELY", "NEEDS_REVIEW"];
const EXPIRY_FIELDS = ["deadline", "expiresAt", "classification.effectiveDeadline"];
const DAY = 86400000;

const bounded = (value, max) => {
  const number = Number(value);
  return value != null && Number.isSafeInteger(number) && number >= 0 ? Math.min(max, number) : max;
};

function verificationBackoff(previousAttempts, now) {
  const attempts = Math.max(0, previousAttempts || 0) + 1;
  const delay = attempts === 1 ? 1 : attempts === 2 ? 3 : 7;
  return { verificationAttempts: attempts, lastVerificationAttemptAt: now,
    nextVerificationAttemptAt: new Date(+now + delay * DAY), lastCheckedAt: now };
}

function expiredFilter(now) {
  return { isActive: true, verificationStatus: { $in: ["VERIFIED", ...UNRESOLVED] },
    $or: EXPIRY_FIELDS.map((field) => ({ [field]: { $lte: now } })) };
}

function verificationDueFilter(now, exclude = []) {
  return { isActive: true, verificationStatus: { $in: UNRESOLVED }, sourceOpportunityId: null, _id: { $nin: exclude },
    $or: [{ nextVerificationAttemptAt: null }, { nextVerificationAttemptAt: { $lte: now } }] };
}

function verificationStore(model = Supply) {
  return {
    async list(now, limit) {
      if (!limit) return [];
      const expired = await model.find(expiredFilter(now)).sort({ _id: 1 }).limit(limit).lean();
      if (expired.length === limit) return expired;
      const due = await model.find(verificationDueFilter(now, expired.map((row) => row._id)))
        .sort({ nextVerificationAttemptAt: 1, lastVerificationAttemptAt: 1, _id: 1 }).limit(limit - expired.length).lean();
      return [...expired, ...due];
    },
    expire: (record, now) => recordSupplyRecheck(record, { model, now }),
    refresh: (record, input, now, terminalDecision) => refreshSupplyEvidence(record, input,
      { model, now, terminalDecision }),
    schedule: async (record, now) => {
      const result = await model.updateOne({
        _id: record._id, __v: record.__v, contentHash: record.contentHash, verificationStatus: { $in: UNRESOLVED },
      }, { $set: verificationBackoff(record.verificationAttempts, now), $inc: { __v: 1 } });
      return result.modifiedCount === 1;
    },
    statuses: (ids) => model.find({ _id: { $in: ids } }).select("verificationStatus").lean(),
    countEligible: (now) => model.countDocuments(eligibleSupplyFilter(now)),
  };
}

function hasPassedDeadline(record, now) {
  return [record.deadline, record.expiresAt, record.classification?.effectiveDeadline]
    .some((value) => value && +new Date(value) <= +now);
}

function terminalObservation(record, page, source, now) {
  if (!source) return null;
  const same = (a, b) => Boolean(a && b && normalizeCompanyComparable(a) === normalizeCompanyComparable(b));
  const program = [];
  const channels = extractPage(page, source, { allowUnknown: true, quality: true, onProgram: (entry) => program.push(entry) });
  const exact = (row) => same(row.opportunityTitle, record.opportunityTitle) &&
    (same(row.employerName, record.employerName) || same(row.employerName, source.company));
  const fresh = channels.find((row) => exact(row) && row.channelType === record.channelType &&
    (row.destinationEmail || "") === (record.destinationEmail || "") && (row.applicationUrl || "") === (record.applicationUrl || "")) ||
    program.find(exact);
  if (!fresh) return null;
  const observation = { ...record, ...fresh, emailEvidenceText: fresh.emailEvidenceText || "",
    applicationEvidenceText: fresh.applicationEvidenceText || "", lastCheckedAt: now };
  const decision = classifyByPolicy(observation, null, now);
  return ["REJECTED", "EXPIRED"].includes(decision.status) ? { observation, decision } : null;
}

async function runAutoApplySupplyVerificationSweep({
  env = process.env, clock = () => new Date(), runs = mongoRuns(), store = verificationStore(),
  registry = () => registrySources({ activeOnly: true }), provider, makeReader = createReader,
  resolver = resolveApplicationDestination, classify = classifySupplyBatch,
} = {}) {
  const startedAt = clock(), end = +startedAt + 240000;
  const lookupEnds = end - 65000;
  const recordLimit = bounded(env.MAX_VERIFICATION_RECHECKS_PER_RUN, 20);
  const queryLimit = bounded(env.MAX_VERIFICATION_SEARCH_QUERIES_PER_RECORD, 2);
  const aiLimit = bounded(env.MAX_AI_RECLASSIFICATIONS_PER_SWEEP, 5);
  const run = await runs.acquire("verification", startedAt);
  if (!run) return { status: "already_running" };
  const metrics = { recordsConsidered: 0, rechecked: 0, promoted: 0, unresolved: 0, rejected: 0, expired: 0,
    updated: 0, conflicts: 0, queries: 0, pages: 0, pagesFetched: 0, fetchFailures: 0, errors: 0, ai: emptyAiMetrics() };
  const attempted = [], classificationIds = [];
  let status = "completed";
  const checkLease = async () => {
    if (+clock() >= end || !await runs.current(run, clock())) throw new Error("VERIFICATION_LEASE_OR_BUDGET");
  };
  try {
    if (provider === undefined) provider = configuredSearchProvider();
    let searchAvailable = Boolean(provider);
    const [records, sources] = await Promise.all([store.list(startedAt, recordLimit), registry()]);
    metrics.recordsConsidered = records.length;
    for (const record of records.slice(0, recordLimit)) {
      if (+clock() >= lookupEnds) break;
      await checkLease();
      try {
        const now = clock();
        if (hasPassedDeadline(record, now)) {
          metrics.rechecked += 1;
          const result = await store.expire(record, now);
          if (result.action === "expired") attempted.push(record._id);
          else metrics.conflicts += 1;
          continue;
        }
        if (!UNRESOLVED.includes(record.verificationStatus)) continue;
        metrics.rechecked += 1;
        const readers = new Map();
        const recordLimitAt = Math.min(lookupEnds, +now + 16000);
        let pages = 0, queries = 0;
        const canRead = () => +clock() < recordLimitAt && pages < 5;
        const read = async (source, url) => {
          if (!canRead()) throw new Error("VERIFICATION_READ_LIMIT");
          const safe = publicSearchUrl(url);
          if (!safe) throw new Error("UNSAFE_VERIFICATION_URL");
          if (!readers.has(source.key)) readers.set(source.key, makeReader(source, {
            deadline: recordLimitAt, transport: (target) => pinnedRequest(target, { timeout: 3000 }),
          }));
          pages += 1;
          metrics.pages += 1;
          try {
            const page = await readers.get(source.key).read(safe);
            metrics.pagesFetched += 1;
            return page;
          } catch (error) {
            metrics.fetchFailures += 1;
            throw error;
          }
        };
        const url = publicSearchUrl(record.sourceUrl);
        const official = url && approvedEmployerSource(url, record.employerName, sources);
        let page;
        if (url) {
          try { page = await read(official || dynamicSource(url), url); }
          catch { /* Search can still find fresh official evidence. */ }
        }
        const fresh = page && terminalObservation(record, page, official, now);
        const resolution = fresh ? null : await resolver({
          record: official ? { ...record, sourceRole: "OFFICIAL_EMPLOYER" } : record, page,
          candidates: [record], sources, read, canRead, queryLimit, now, useFreshObservation: true,
          search: async (query) => {
            if (!searchAvailable || queries >= queryLimit || !canRead()) return null;
            queries += 1;
            metrics.queries += 1;
            try { return (await searchOpportunityUrls(query, { provider, limit: 5, timeout: 3500, freshness: "py" })).results; }
            catch (error) {
              metrics.errors += 1;
              if (["SEARCH_AUTH_FAILED", "SEARCH_RATE_LIMITED"].includes(error.code)) searchAvailable = false;
              return [];
            }
          },
        });
        const input = fresh?.observation || (resolution?.channel && { companyId: record.companyId,
          ...resolution.channel, lastCheckedAt: clock() });
        await checkLease();
        const update = input ? await store.refresh(record, input, clock(), fresh?.decision) : null;
        if (update && !update.record) { metrics.conflicts += 1; continue; }
        const current = update?.record || record;
        attempted.push(current._id);
        if (update?.action === "updated") metrics.updated += 1;
        if (!UNRESOLVED.includes(current.verificationStatus)) continue;
        if (!await store.schedule(current, clock())) { metrics.conflicts += 1; continue; }
        // Never reclassify a successful unchanged observation. The classifier
        // handles hashes, cooldowns and deterministic policy before writing.
        if (current.verificationStatus === "NEEDS_REVIEW" && !current.classificationHash) classificationIds.push(current._id);
      } catch (error) {
        if (error.message === "VERIFICATION_LEASE_OR_BUDGET") throw error;
        metrics.errors += 1;
        await checkLease();
        try {
          if (await store.schedule(record, clock())) attempted.push(record._id);
          else metrics.conflicts += 1;
        } catch { metrics.errors += 1; }
      }
    }
    if (aiLimit && classificationIds.length && +clock() < end) {
      try {
        await classify({ env: { ...env, AUTO_APPLY_SUPPLY_AI_ENABLED: "true", AUTO_APPLY_SUPPLY_MAX_AI_CLASSIFICATIONS_PER_RUN: String(aiLimit) },
          clock, metrics: metrics.ai, candidateIds: classificationIds.slice(0, aiLimit),
          canContinue: () => +clock() < end, remainingMs: () => end - +clock(), beforeWrite: checkLease });
      } catch { metrics.errors += 1; }
    }
    for (const row of await store.statuses(attempted)) {
      if (row.verificationStatus === "VERIFIED") metrics.promoted += 1;
      else if (row.verificationStatus === "REJECTED") metrics.rejected += 1;
      else if (row.verificationStatus === "EXPIRED") metrics.expired += 1;
      else if (UNRESOLVED.includes(row.verificationStatus)) metrics.unresolved += 1;
    }
    metrics.verifiedEligibleSupplyCount = await store.countEligible(clock());
    if (metrics.errors || metrics.fetchFailures || metrics.ai.failedClassifications) status = "partial";
  } catch {
    metrics.errors += 1;
    status = "failed";
  } finally {
    await runs.finish(run, status, metrics, clock());
  }
  return { status, startedAt, finishedAt: clock(), ...metrics };
}

module.exports = { runAutoApplySupplyVerificationSweep, verificationStore, verificationBackoff, verificationDueFilter, expiredFilter };
