const assert = require("node:assert/strict");
const { runDueSends, releaseStuckSends } = require("../services/autoApplyScheduler");

// Minimal in-memory stand-in for the ScheduledSend model.
function fakeScheduled(rows) {
  return {
    rows,
    async findOneAndUpdate(query, update) {
      const due = rows.filter((row) => row.status === query.status && row.scheduledFor <= query.scheduledFor.$lte)
        .sort((a, b) => a.scheduledFor - b.scheduledFor)[0];
      if (!due) return null;
      Object.assign(due, update.$set);
      due.attempts += update.$inc.attempts;
      return { ...due };
    },
    async updateOne(query, update) {
      const row = rows.find((item) => item._id === query._id);
      Object.assign(row, update.$set || {});
      if (update.$inc) row.attempts += update.$inc.attempts;
    },
    async updateMany(query, update) {
      let modifiedCount = 0;
      rows.forEach((row) => {
        if (row.status === query.status && row.updatedAt < query.updatedAt.$lt) { Object.assign(row, update.$set); modifiedCount += 1; }
      });
      return { modifiedCount };
    },
  };
}
const User = { findById: (id) => ({ lean: async () => (id === "missing" ? null : { _id: id }) }) };
const now = new Date("2026-12-13T06:00:00Z");
const row = (id, overrides = {}) => ({ _id: id, userId: "u1", packageId: `p${id}`, review: {}, subject: "s", body: "b",
  scheduledFor: new Date("2026-12-13T05:45:00Z"), status: "scheduled", attempts: 0, ...overrides });
const on = { AUTO_APPLY_REAL_SEND_ENABLED: "true" };

(async () => {
  // Real send off → nothing is touched.
  const idle = fakeScheduled([row("a")]);
  let calls = 0;
  const off = await runDueSends({ ScheduledSend: idle, User, now, env: {}, sendApprovedPackage: async () => { calls += 1; } });
  assert.equal(off.skipped, "real_send_disabled");
  assert.equal(calls, 0);
  assert.equal(idle.rows[0].status, "scheduled");

  // Due items are sent; future items wait.
  const queue = fakeScheduled([row("a"), row("b", { scheduledFor: new Date("2026-12-14T06:00:00Z") })]);
  const sent = [];
  const summary = await runDueSends({ ScheduledSend: queue, User, now, env: on,
    sendApprovedPackage: async (input) => { sent.push(input); return { sentAt: now }; } });
  assert.equal(summary.sent, 1);
  assert.equal(queue.rows[0].status, "sent");
  assert.equal(queue.rows[1].status, "scheduled");
  assert.equal(sent[0].fromScheduleId, "a", "scheduled send holds its own credit");
  assert.deepEqual(sent[0].draftInput, { subject: "s", body: "b" });

  // Final errors stop; transient errors retry 30 minutes later, then give up after 3 attempts.
  const errors = fakeScheduled([row("final"), row("flaky"), row("tired", { attempts: 2 })]);
  const failWith = { final: "AUTO_APPLY_NO_CREDITS", flaky: "GMAIL_TIMEOUT", tired: "GMAIL_TIMEOUT" };
  const mixed = await runDueSends({ ScheduledSend: errors, User, now, env: on,
    sendApprovedPackage: async ({ packageId }) => { throw new Error(failWith[packageId.slice(1)]); } });
  const byId = Object.fromEntries(errors.rows.map((item) => [item._id, item]));
  assert.equal(byId.final.status, "failed");
  assert.equal(byId.final.lastErrorCode, "AUTO_APPLY_NO_CREDITS");
  assert.equal(byId.flaky.status, "scheduled");
  assert.equal(byId.flaky.scheduledFor.getTime(), now.getTime() + 30 * 60 * 1000);
  assert.equal(byId.tired.status, "failed");
  assert.deepEqual({ failed: mixed.failed, retried: mixed.retried }, { failed: 2, retried: 1 });

  // Real send switched off mid-run → item goes back untouched and the run stops.
  const flip = fakeScheduled([row("x"), row("y")]);
  await runDueSends({ ScheduledSend: flip, User, now, env: on,
    sendApprovedPackage: async () => { throw new Error("AUTO_APPLY_REAL_SEND_DISABLED"); } });
  assert.equal(flip.rows[0].status, "scheduled");
  assert.equal(flip.rows[0].attempts, 0);
  assert.equal(flip.rows[1].status, "scheduled");

  // Stuck "sending" rows are released after 15 minutes only.
  const stuck = fakeScheduled([row("old", { status: "sending", updatedAt: new Date(now - 20 * 60000) }),
    row("new", { status: "sending", updatedAt: new Date(now - 5 * 60000) })]);
  assert.equal(await releaseStuckSends({ ScheduledSend: stuck, now }), 1);
  assert.equal(stuck.rows[0].status, "scheduled");
  assert.equal(stuck.rows[1].status, "sending");

  console.log("autoApplyScheduler tests passed");
})().catch((error) => { console.error(error); process.exit(1); });

// Billing stays closed unless AUTO_APPLY_PAYMENTS_ENABLED=true, and never creates an invoice then.
(async () => {
  const express = require("express");
  const { createAutoApplyBillingRouter } = require("../services/autoApplyBillingRoutes");
  let invoices = 0;
  const app = express();
  app.use("/billing", createAutoApplyBillingRouter({
    resolveAccount: async () => ({ _id: "507f1f77bcf86cd799439011" }),
    createInvoice: async () => { invoices += 1; return { id: "inv", url: "https://pay" }; },
    getInvoice: async () => ({}), callbackUrlFor: () => "", returnUrlFor: () => "",
  }));
  const server = app.listen(0);
  const port = server.address().port;
  delete process.env.AUTO_APPLY_PAYMENTS_ENABLED;
  const response = await fetch(`http://127.0.0.1:${port}/billing/checkout`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ planId: "monthly" }) });
  assert.equal(response.status, 403);
  assert.equal(invoices, 0);
  server.close();
  console.log("autoApplyBilling closed-gate test passed");
})().catch((error) => { console.error(error); process.exit(1); });
