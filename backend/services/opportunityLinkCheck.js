const crypto = require("crypto");
const mongoose = require("mongoose");
const { fetchPage, htmlToText, parseUrl, LOGIN_WALL_HOSTS } = require("./opportunityQuickAdd");

// Daily check of every active opportunity's application link.
// - removed page (404/410) on two separate days → closed automatically (undo available)
// - page says applications are closed → listed for one-click admin decision
// - blocked, login walls, errors → ignored (never closes anything)

const RUN_EVERY_MS = 20 * 3600000;
const SAME_DAY_GAP_MS = 12 * 3600000; // "gone" must repeat on a later check, not a retry
const LEASE_MS = 30 * 60000;
const CONCURRENCY = 4;

const CLOSED_PHRASES = [
  /انتهى\s+(?:التقديم|التسجيل)/, /انتهت\s+فترة\s+(?:التقديم|التسجيل)/, /(?:تم\s+)?إغلاق\s+(?:التقديم|التسجيل|باب\s+التقديم)/,
  /(?:التقديم|التسجيل)\s+(?:مغلق|متوقف)/, /أغلق\s+(?:التقديم|باب\s+التقديم)/, /لم\s+يعد\s+(?:التقديم\s+)?متاح/,
  /no\s+longer\s+(?:accepting|available|open)/i, /(?:applications?|job|position|posting|vacancy|role)\s+(?:is\s+|are\s+|has\s+been\s+)?(?:now\s+)?closed/i,
  /position\s+has\s+been\s+filled/i, /(?:job|posting|vacancy)\s+(?:has\s+)?expired/i, /job\s+(?:not\s+found|is\s+no\s+longer)/i,
  /this\s+(?:job|position|requisition)\s+(?:is\s+)?(?:not\s+available|unavailable)/i,
];

function classifyPage(page, originalUrl) {
  if (!page || page.error) return { state: "unreachable", evidence: page?.error || "" };
  if ([404, 410].includes(page.status)) return { state: "gone", evidence: `HTTP ${page.status}` };
  if (page.status !== 200) return { state: "unreachable", evidence: `HTTP ${page.status}` };
  try {
    const before = new URL(originalUrl), after = new URL(page.finalUrl);
    if (before.pathname.length > 1 && after.pathname.replace(/\/$/, "") === "" && before.origin === after.origin) {
      return { state: "closed", evidence: "الرابط يحوّل إلى الصفحة الرئيسية للموقع" };
    }
  } catch { /* keep classifying by content */ }
  const text = htmlToText(page.text).slice(0, 20000);
  for (const phrase of CLOSED_PHRASES) {
    const match = text.match(phrase);
    if (match) {
      const at = Math.max(0, match.index - 60);
      return { state: "closed", evidence: text.slice(at, match.index + match[0].length + 60).replace(/\s+/g, " ").trim() };
    }
  }
  return { state: "ok", evidence: "" };
}

function linkFor(opportunity) {
  for (const value of [opportunity.applicationUrl, opportunity.sourceUrl]) {
    const url = parseUrl(value);
    if (url && !LOGIN_WALL_HOSTS.test(url.hostname)) return url.href;
  }
  return "";
}

function nextLinkState(previous = {}, result, now = new Date()) {
  const last = previous.lastGoneAt ? new Date(previous.lastGoneAt) : null;
  if (result.state !== "gone") return { goneDays: result.state === "ok" ? 0 : previous.goneDays || 0, lastGoneAt: previous.lastGoneAt || null, autoClose: false };
  const newDay = !last || now - last >= SAME_DAY_GAP_MS;
  const goneDays = newDay ? (previous.goneDays || 0) + 1 : previous.goneDays || 1;
  return { goneDays, lastGoneAt: newDay ? now : last, autoClose: goneDays >= 2 };
}

async function pool(items, size, worker) {
  let index = 0;
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    while (index < items.length) { const item = items[index++]; await worker(item); }
  }));
}

function createOpportunityLinkChecker({ onChange = () => {}, fetcher = fetchPage, log = console } = {}) {
  const Opportunity = require("../models/Opportunity");
  const State = require("../models/OpportunityLinkCheckState");
  const owner = crypto.randomUUID();

  async function run({ now = new Date() } = {}) {
    await State.updateOne({ _id: "link-check" }, { $setOnInsert: { lastRunAt: null } }, { upsert: true }).catch((e) => { if (e.code !== 11000) throw e; });
    const lease = await State.findOneAndUpdate({ _id: "link-check", $or: [{ leaseUntil: null }, { leaseUntil: { $lt: now } }] },
      { $set: { leaseUntil: new Date(now.getTime() + LEASE_MS), leaseOwner: owner } }, { new: true });
    if (!lease) return { skipped: "BUSY" };
    const summary = { checked: 0, ok: 0, closedSuggested: 0, autoClosed: 0, unreachable: 0, skipped: 0 };
    try {
      const rows = await Opportunity.find({ status: "active", isDarbakApplication: { $ne: true } })
        .select("applicationUrl sourceUrl linkCheck").lean();
      await pool(rows, CONCURRENCY, async (row) => {
        const url = linkFor(row);
        if (!url) { summary.skipped++; return; }
        let result;
        try { result = classifyPage(await fetcher(url), url); } catch (error) { result = { state: "unreachable", evidence: String(error.code || error.message || "").slice(0, 80) }; }
        summary.checked++;
        const previous = row.linkCheck || {};
        const next = nextLinkState(previous, result, now);
        const set = { "linkCheck.checkedAt": now, "linkCheck.url": url, "linkCheck.state": result.state, "linkCheck.evidence": String(result.evidence || "").slice(0, 300),
          "linkCheck.goneDays": next.goneDays, "linkCheck.lastGoneAt": next.lastGoneAt };
        if (next.autoClose) {
          await Opportunity.updateOne({ _id: row._id, status: "active" }, { $set: { ...set, status: "expired", "linkCheck.autoClosedAt": now } });
          summary.autoClosed++;
          return;
        }
        if (result.state === "closed") summary.closedSuggested++;
        else if (result.state === "ok") summary.ok++;
        else summary.unreachable++;
        // A dismissed "still open" decision stays until the page content changes state.
        if (result.state !== "closed") set["linkCheck.keptOpenAt"] = null;
        await Opportunity.updateOne({ _id: row._id }, { $set: set }, { timestamps: false });
      });
      await State.updateOne({ _id: "link-check" }, { $set: { lastRunAt: now, lastSummary: summary } });
      if (summary.autoClosed) onChange();
      return summary;
    } finally {
      await State.updateOne({ _id: "link-check", leaseOwner: owner }, { $set: { leaseUntil: null } });
    }
  }

  const runIfDue = async ({ now = new Date() } = {}) => {
    if (mongoose.connection.readyState !== 1) return { skipped: "DATABASE_NOT_CONNECTED" };
    const state = await State.findById("link-check").lean();
    if (state?.lastRunAt && now - new Date(state.lastRunAt) < RUN_EVERY_MS) return { skipped: "NOT_DUE" };
    return run({ now });
  };
  const safe = (fn) => (...args) => fn(...args).catch((error) => { log.error("Opportunity link check failed:", error.message); return { error: "LINK_CHECK_FAILED" }; });

  // Render's free plan sleeps; the check also runs when an admin opens the list.
  function start() {
    const first = setTimeout(safe(runIfDue), 2 * 60000); first.unref?.();
    const timer = setInterval(safe(runIfDue), 3600000); timer.unref?.();
    return () => { clearTimeout(first); clearInterval(timer); };
  }

  async function status() {
    const [state, attention, autoClosed] = await Promise.all([
      State.findById("link-check").select("lastRunAt lastSummary leaseUntil").lean(),
      Opportunity.find({ status: "active", "linkCheck.state": "closed", "linkCheck.keptOpenAt": null })
        .select("title organizationName linkCheck deadline").sort({ "linkCheck.checkedAt": -1 }).limit(50).lean(),
      Opportunity.find({ status: "expired", "linkCheck.autoClosedAt": { $gte: new Date(Date.now() - 14 * 86400000) } })
        .select("title organizationName linkCheck").sort({ "linkCheck.autoClosedAt": -1 }).limit(50).lean(),
    ]);
    const running = Boolean(state?.leaseUntil && new Date(state.leaseUntil) > new Date());
    const due = !state?.lastRunAt || Date.now() - new Date(state.lastRunAt) >= RUN_EVERY_MS;
    if (due && !running) setImmediate(safe(runIfDue));
    return { lastRunAt: state?.lastRunAt || null, lastSummary: state?.lastSummary || null, running: running || due, attention, autoClosed };
  }

  async function decide(id, action, { now = new Date() } = {}) {
    if (!mongoose.isObjectIdOrHexString(id)) { const e = new Error("معرف غير صالح."); e.status = 400; throw e; }
    const updates = {
      close: [{ _id: id, status: "active" }, { $set: { status: "expired" } }],
      keep: [{ _id: id }, { $set: { "linkCheck.keptOpenAt": now } }],
      reopen: [{ _id: id, status: "expired", "linkCheck.autoClosedAt": { $ne: null } },
        { $set: { status: "active", "linkCheck.autoClosedAt": null, "linkCheck.goneDays": 0, "linkCheck.keptOpenAt": now } }],
    }[action];
    if (!updates) { const e = new Error("إجراء غير معروف."); e.status = 400; throw e; }
    const row = await Opportunity.findOneAndUpdate(...updates, { new: true }).select("title status linkCheck").lean();
    if (!row) { const e = new Error("الفرصة غير موجودة أو تغيّرت حالتها. حدّثي الصفحة."); e.status = 404; throw e; }
    onChange();
    return row;
  }

  return { start, status, decide, run: safe(run), runIfDue: safe(runIfDue) };
}

module.exports = { createOpportunityLinkChecker, classifyPage, nextLinkState, linkFor, CLOSED_PHRASES };
