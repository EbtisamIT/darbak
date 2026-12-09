const crypto = require("node:crypto");
const mongoose = require("mongoose");
const Supply = require("../models/AutoApplySupply");
const { runAutoApplySupplyDiscovery, mongoRuns } = require("./autoApplySupplyCollector");
const { canaryEnvironment, canaryReadiness, canaryAudit, priorCanaryIds, repairCanaryIdentities } = require("./autoApplySupplyCanary");
const { eligibleSupplyFilter } = require("./autoApplySupply");
const { pilotUserIds } = require("./autoApplyPilot");
const { shadowSupplyReport } = require("./autoApplySupplyShadowReport");
const { prepareSupplyBootstrap, writeSupplyBootstrap, supplyBootstrapInventory, supplyProvenance } = require("./autoApplySupplyBootstrap");
const { prepareEditorial, importEditorial, editorialReport, approveEditorialEmail } = require("./autoApplySupplyEditorial");
const { runAutoApplySupplyVerificationSweep } = require("./autoApplySupplyVerification");
const { classifySupplyBatch, classifierSettings } = require("./autoApplySupplyClassifier");

function validSchedulerToken(header, secret) {
  const token = /^Bearer ([^\s]+)$/i.exec(header || "")?.[1];
  if (!token || !secret || secret.length < 32) return false;
  const digest = (value) => crypto.createHash("sha256").update(value).digest();
  return crypto.timingSafeEqual(digest(secret), digest(token));
}

function mountAutoApplySupplyCollectorRoutes(app, requireAdmin, {
  env = process.env, isConnected = () => mongoose.connection.readyState === 1,
  run = runAutoApplySupplyDiscovery, unified = false, sweep = runAutoApplySupplyVerificationSweep, reports = mongoRuns(), shadowReport = shadowSupplyReport,
  countSupply = async () => {
    const [byStatus, eligible] = await Promise.all([
      Supply.aggregate([{ $group: { _id: "$verificationStatus", count: { $sum: 1 } } }]),
      Supply.countDocuments(eligibleSupplyFilter()),
    ]);
    return { total: byStatus.reduce((sum, row) => sum + row.count, 0), eligible,
      statuses: Object.fromEntries(byStatus.map((row) => [row._id, row.count])) };
  },
  auditCanary = canaryAudit, probeClassifier = classifySupplyBatch, repairIdentities = repairCanaryIdentities,
  getClassification = (id) => Supply.findById(id).select("companyName opportunityTitle sourceType sourceUrl evidenceText emailEvidenceText applicationEvidenceText pageTitle verificationStatus verificationReason classifiedAt classifierVersion classificationHash classification").lean(),
} = {}) {
  const enabled = (req, res, next) => {
    res.set("Cache-Control", "no-store");
    if (env.AUTO_APPLY_SUPPLY_COLLECTOR_ENABLED !== "true") return res.sendStatus(404);
    next();
  };
  const ready = (req, res, next) => {
    if (!isConnected()) return res.status(503).json({ error: "DATABASE_UNAVAILABLE" });
    next();
  };
  let lastAuthWarningAt = 0;
  const authenticateScheduler = (req, res, next) => {
    if (!validSchedulerToken(req.get("Authorization"), env.AUTO_APPLY_SUPPLY_COLLECTOR_TOKEN)) {
      if (Date.now() - lastAuthWarningAt >= 60000) {
        lastAuthWarningAt = Date.now();
        console.warn(JSON.stringify({ event: "auto_apply_supply_scheduler_auth_failed", route: req.path }));
      }
      return res.status(401).json({ error: "UNAUTHORIZED" });
    }
    next();
  };
  const shadowOnly = (_req, res, next) => {
    if (env.AUTO_APPLY_REAL_SEND_ENABLED !== "false") return res.status(409).json({ error: "SHADOW_GUARD_ACTIVE" });
    next();
  };
  let activeWarnings = new Set();
  const launch = (trigger, execute = run) => async (_req, res) => {
    try {
      const result = await execute({ trigger, env });
      const status = result.status === "already_running" || result.skipped === "BUSY" ? 409 :
        result.status === "failed" || result.error === "AUTO_FETCH_FAILED" ? 502 : 200;
      res.status(status).json(result);
      if (trigger !== "admin" && result.finishedAt) {
        void shadowReport().then(({ warnings }) => {
          for (const warning of warnings) {
            if (!activeWarnings.has(warning)) console.warn(JSON.stringify({ event: "auto_apply_supply_shadow_warning", warning }));
          }
          activeWarnings = new Set(warnings);
        }).catch(() => {});
      }
    } catch {
      res.status(503).json({ error: "SUPPLY_COLLECTOR_UNAVAILABLE" });
    }
  };
  app.post("/api/internal/auto-apply-supply/run", enabled, authenticateScheduler, shadowOnly, ready, launch("scheduler"));
  app.post("/api/internal/auto-apply-supply/verification/run", enabled, authenticateScheduler, shadowOnly, ready,
    launch("verification", sweep));
  app.post("/api/admin/auto-apply-supply/run", requireAdmin, shadowOnly, ready, launch("admin"));
  const canaryEnabled = (_req, res, next) => {
    res.set("Cache-Control", "no-store");
    if (env.AUTO_APPLY_SUPPLY_CANARY_ENABLED !== "true") return res.sendStatus(404);
    next();
  };
  let diagnostic;
  const editorialPath = "/api/admin/auto-apply-supply/editorial";
  app.get(editorialPath, requireAdmin, ready, async (_req, res) => {
    res.set("Cache-Control", "no-store");
    try {
      const [plan, report] = await Promise.all([prepareEditorial(), editorialReport()]);
      res.json({ counts: plan.counts, token: plan.token, planned: plan.planned.length,
        provenance: supplyProvenance(plan.canonical.filter((row) => row.sourceOpportunityId)), ...report });
    } catch (error) {
      console.warn(JSON.stringify({ event: "auto_apply_editorial_preview_failed",
        code: /^EDITORIAL_[A-Z_]+$/.test(error.message) ? error.message : "INTERNAL" }));
      res.status(503).json({ error: "EDITORIAL_PREVIEW_UNAVAILABLE" });
    }
  });
  const runEditorial = (apply) => async (req, res) => {
    res.set("Cache-Control", "no-store");
    let lock;
    try {
      if (pilotUserIds(env).length) return res.status(409).json({ error: "BOOTSTRAP_REQUIRES_EMPTY_PILOT" });
      const now = new Date();
      lock = await reports.acquire("bootstrap", now);
      if (!lock) return res.status(409).json({ error: "SUPPLY_RUN_ACTIVE" });
      const payload = await apply(req, now, () => reports.current(lock, new Date()));
      await reports.finish(lock, payload ? "completed" : "interrupted", payload?.changes || {}, new Date());
      if (!payload) return res.status(409).json({ error: "EDITORIAL_PREVIEW_STALE" });
      res.json(payload);
    } catch (error) {
      if (lock) await reports.finish(lock, "failed", {}, new Date()).catch(() => {});
      console.warn(JSON.stringify({ event: "auto_apply_editorial_import_failed",
        code: /^EDITORIAL_[A-Z_]+$/.test(error.message) ? error.message : "INTERNAL" }));
      res.status(503).json({ error: "EDITORIAL_IMPORT_FAILED" });
    }
  };
  app.post(editorialPath, requireAdmin, shadowOnly, ready, runEditorial(async (req, now, current) => {
    const plan = await prepareEditorial(now);
    if (plan.token !== req.body?.token) return null;
    const changes = await importEditorial(plan, { now, current });
    return { changes, counts: plan.counts, ...await editorialReport() };
  }));
  app.post(editorialPath + "/:id/approve-email", requireAdmin, shadowOnly, ready, runEditorial(async (req, now, current) => {
    if (!(await current())) return null;
    return (await approveEditorialEmail(req.params.id, req.body || {}, now)) ? { approved: true } : null;
  }));

  const bootstrapPath = "/api/admin/auto-apply-supply/bootstrap";
  app.get(bootstrapPath, requireAdmin, ready, async (_req, res) => {
    res.set("Cache-Control", "no-store");
    try {
      const [plan, inventory] = await Promise.all([prepareSupplyBootstrap(), supplyBootstrapInventory()]);
      res.json({ ...plan.report, token: plan.token, inventory, provenance: supplyProvenance(plan.canonical) });
    } catch {
      res.status(503).json({ error: "SUPPLY_BOOTSTRAP_PREVIEW_UNAVAILABLE" });
    }
  });
  app.post(bootstrapPath, requireAdmin, shadowOnly, ready, async (req, res) => {
    res.set("Cache-Control", "no-store");
    let lock;
    try {
      if (pilotUserIds(env).length !== 0) return res.status(409).json({ error: "BOOTSTRAP_REQUIRES_EMPTY_PILOT" });
      const now = new Date();
      lock = await reports.acquire("bootstrap", now);
      if (!lock) return res.status(409).json({ error: "SUPPLY_RUN_ACTIVE" });
      const plan = await prepareSupplyBootstrap(now);
      if (req.body?.token !== plan.token) {
        await reports.finish(lock, "interrupted", {}, new Date());
        return res.status(409).json({ error: "BOOTSTRAP_PREVIEW_STALE" });
      }
      const report = await writeSupplyBootstrap(plan, now, { current: () => reports.current(lock, new Date()) });
      const inventory = await supplyBootstrapInventory();
      await reports.finish(lock, "completed", report, new Date());
      res.json({ ...report, inventory });
    } catch (error) {
      if (lock) await reports.finish(lock, "failed", { error: "SUPPLY_BOOTSTRAP_FAILED" }, new Date()).catch(() => {});
      console.warn(JSON.stringify({ event: "auto_apply_supply_bootstrap_failed",
        code: /^BOOTSTRAP_[A-Z_]+$/.test(error.message) ? error.message : "INTERNAL" }));
      res.status(503).json({ error: "SUPPLY_BOOTSTRAP_FAILED" });
    }
  });
  app.post("/api/admin/auto-apply-supply/canary/diagnostic", canaryEnabled, requireAdmin, ready, async (_req, res) => {
    const config = classifierSettings(env);
    if (!config.apiKey || env.AUTO_APPLY_REAL_SEND_ENABLED !== "false" || env.AUTO_APPLY_SUPPLY_COLLECTOR_ENABLED === "true") {
      return res.status(409).json({ error: "CANARY_PREREQUISITES_NOT_MET" });
    }
    try {
      if (canaryReadiness(env, await reports.canaries()).nextSlot !== 3) {
        return res.status(409).json({ error: "CANARY_SLOT_UNAVAILABLE" });
      }
      diagnostic ||= probeClassifier({ env: canaryEnvironment(env, 3), previewRecords: [{
        _id: "supply-classifier-diagnostic", contentHash: "supply-classifier-diagnostic",
        verificationStatus: "NEEDS_REVIEW", isActive: true, channelType: "EMAIL",
        companyName: "Example Training", destinationEmail: "coop@example.org",
        sourceUrl: "https://example.org/coop", sourceType: "official_careers_page", collectorSource: "synthetic",
        opportunityTitle: "Cooperative Training",
        evidenceText: "Cooperative training for university students in Saudi Arabia. Send your COOP application and CV to coop@example.org.",
        emailEvidenceText: "Send your COOP application and CV to coop@example.org.",
      }] });
      res.json({ model: config.model, ...(await diagnostic) });
    } catch {
      res.status(503).json({ error: "CLASSIFIER_DIAGNOSTIC_UNAVAILABLE" });
    }
  });
  app.get("/api/admin/auto-apply-supply/canary", canaryEnabled, requireAdmin, ready, async (_req, res) => {
    try {
      const [rows, supply] = await Promise.all([reports.canaries(), countSupply()]);
      res.json({ readiness: canaryReadiness(env, rows), supply, pilotAllowlisted: pilotUserIds(env).length,
        runs: await Promise.all(rows.map(auditCanary)) });
    } catch {
      res.status(503).json({ error: "CANARY_REPORT_UNAVAILABLE" });
    }
  });
  app.post("/api/admin/auto-apply-supply/canary", canaryEnabled, requireAdmin, ready, async (_req, res) => {
    try {
      const records = await reports.canaries();
      const state = canaryReadiness(env, records);
      if (!state.realSendingOff || !state.standardCollectorOff || !state.searchConfigured || !state.openAiConfigured) {
        return res.status(409).json({ error: "CANARY_PREREQUISITES_NOT_MET" });
      }
      if (unified || !state.nextSlot) return res.status(409).json({ error: "CANARY_SLOT_UNAVAILABLE" });
      const retryCandidateIds = state.nextSlot === 5 ? priorCanaryIds(records.find((item) => item.canarySlot === 4)) :
        state.nextSlot === 4 ? priorCanaryIds(records.find((item) => item.canarySlot === 3)) :
        state.nextSlot === 3 ? (records.find((item) => item.canarySlot === 1)?.metrics?.candidateIds || []).slice(0, 1) : [];
      const result = await run({ trigger: "canary", canarySlot: state.nextSlot, env: canaryEnvironment(env, state.nextSlot), retryCandidateIds });
      const status = result.status === "already_running" ? 409 : result.status === "failed" ? 502 : 200;
      res.status(status).json(result);
    } catch {
      res.status(503).json({ error: "SUPPLY_CANARY_UNAVAILABLE" });
    }
  });
  app.post("/api/admin/auto-apply-supply/canary/repair-identities", canaryEnabled, requireAdmin, ready, async (_req, res) => {
    if (env.AUTO_APPLY_REAL_SEND_ENABLED !== "false" || env.AUTO_APPLY_SUPPLY_COLLECTOR_ENABLED === "true") {
      return res.status(409).json({ error: "CANARY_PREREQUISITES_NOT_MET" });
    }
    try {
      const qualityRun = (await reports.canaries()).find((item) => item.canarySlot === 4 && item.finishedAt);
      if (!qualityRun) return res.status(409).json({ error: "CANARY_NOT_FINISHED" });
      res.json({ repaired: await repairIdentities(qualityRun) });
    } catch {
      res.status(503).json({ error: "CANARY_REPAIR_UNAVAILABLE" });
    }
  });
  app.get("/api/admin/auto-apply-supply/summary", enabled, requireAdmin, ready, async (_req, res) => {
    try { res.json({ run: await reports.latest() }); }
    catch { res.status(503).json({ error: "SUPPLY_COLLECTOR_UNAVAILABLE" }); }
  });
  app.get("/api/admin/auto-apply-supply/shadow-summary", enabled, requireAdmin, ready, async (_req, res) => {
    try { res.json(await shadowReport()); }
    catch { res.status(503).json({ error: "SUPPLY_SUMMARY_UNAVAILABLE" }); }
  });
  app.get("/api/admin/auto-apply-supply/:id/classification", enabled, requireAdmin, ready, async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id)) return res.sendStatus(404);
    try {
      const record = await getClassification(req.params.id);
      if (!record) return res.sendStatus(404);
      res.json({ record });
    } catch {
      res.status(503).json({ error: "SUPPLY_CLASSIFICATION_UNAVAILABLE" });
    }
  });
}

module.exports = { mountAutoApplySupplyCollectorRoutes, validSchedulerToken };
