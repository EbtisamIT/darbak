const express = require("express");
const mongoose = require("mongoose");
const AutoApplyEarlyAccess = require("../models/AutoApplyEarlyAccess");
const { STATUSES, submitEarlyAccess, earlyAccessStats, pilotApprovalReport } = require("./autoApplyEarlyAccess");
const { MAX_PILOT_USERS, pilotUserIds, isPilotUser } = require("./autoApplyPilot");

const safePilotIds = () => {
  try { return pilotUserIds(process.env); } catch { return []; }
};

// Public: anyone can register interest. If the student is signed in we attach
// the account, but a bad or missing login never blocks the request.
function createPublicEarlyAccessRouter({ resolveAccount }) {
  const router = express.Router();
  router.post("/", express.json({ limit: "8kb" }), async (req, res) => {
    try {
      let account = null;
      try { account = await resolveAccount(req); } catch { account = null; }
      const result = await submitEarlyAccess({ Model: AutoApplyEarlyAccess, input: req.body || {}, account });
      res.status(result.duplicate ? 200 : 201).json({ ok: true, duplicate: result.duplicate });
    } catch (error) {
      if (error.status === 400) return res.status(400).json({ error: error.message });
      console.error("auto-apply early access failed", error.message);
      res.status(500).json({ error: "تعذر تسجيل اهتمامك حاليًا. حاول مرة ثانية." });
    }
  });
  return router;
}

const serialize = (row) => ({
  id: String(row._id),
  userId: row.userId ? String(row.userId) : "",
  name: row.name || "",
  email: row.email,
  major: row.major || "",
  city: row.city || "",
  preferredMode: row.preferredMode,
  sourcePlacement: row.sourcePlacement,
  status: row.status,
  createdAt: row.createdAt,
});

// Admin (behind requireAdmin): list, filter, update status, approve for pilot.
function createAdminEarlyAccessRouter() {
  const router = express.Router();
  router.use(express.json({ limit: "4kb" }));

  router.get("/", async (req, res, next) => {
    try {
      const status = STATUSES.includes(req.query.status) ? req.query.status : "";
      const all = await AutoApplyEarlyAccess.find({}).sort({ createdAt: -1 }).limit(2000).lean();
      const rows = status ? all.filter((row) => row.status === status) : all;
      res.json({
        items: rows.map(serialize),
        stats: earlyAccessStats(all),
        statuses: STATUSES,
        pilot: { allowlistCount: safePilotIds().length, maxPilotUsers: MAX_PILOT_USERS },
      });
    } catch (error) { next(error); }
  });

  router.patch("/:id", async (req, res, next) => {
    try {
      if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error: "الطلب غير موجود." });
      if (!STATUSES.includes(req.body?.status)) return res.status(400).json({ error: "حالة غير معروفة." });
      const row = await AutoApplyEarlyAccess.findByIdAndUpdate(req.params.id,
        { $set: { status: req.body.status } }, { new: true }).lean();
      if (!row) return res.status(404).json({ error: "الطلب غير موجود." });
      res.json({ item: serialize(row) });
    } catch (error) { next(error); }
  });

  router.post("/:id/approve-pilot", async (req, res, next) => {
    try {
      if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error: "الطلب غير موجود." });
      const row = await AutoApplyEarlyAccess.findByIdAndUpdate(req.params.id,
        { $set: { status: "PILOT_APPROVED", pilotApprovedAt: new Date() } }, { new: true }).lean();
      if (!row) return res.status(404).json({ error: "الطلب غير موجود." });
      const ids = safePilotIds();
      res.json({
        item: serialize(row),
        report: pilotApprovalReport({
          request: row,
          isPilotUser: (userId) => { try { return isPilotUser(userId, process.env); } catch { return false; } },
          allowlistCount: ids.length,
          maxPilotUsers: MAX_PILOT_USERS,
        }),
      });
    } catch (error) { next(error); }
  });

  return router;
}

module.exports = { createPublicEarlyAccessRouter, createAdminEarlyAccessRouter };
