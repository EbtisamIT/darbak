// Sends scheduled «سلّمها لدربك» applications when their slot arrives.
// Does nothing at all unless AUTO_APPLY_REAL_SEND_ENABLED=true.

const RETRYABLE_DELAY_MS = 30 * 60 * 1000;
const MAX_ATTEMPTS = 3;

// Errors that will not fix themselves by waiting: stop and tell the student.
const FINAL_ERRORS = new Set([
  "NOT_FOUND", "AUTO_APPLY_PILOT_NOT_ALLOWED", "AUTO_APPLY_REVIEW_NOT_APPROVED",
  "AUTO_APPLY_FIRST_SEND_CONFIRMATION_REQUIRED", "AUTO_APPLY_CHANNEL_NOT_VERIFIED",
  "AUTO_APPLY_REQUIRED_DOCUMENT_MISSING", "AUTO_APPLY_NO_CREDITS", "AUTO_APPLY_ALREADY_SENT",
  "AUTO_APPLY_GMAIL_NOT_CONNECTED", "GMAIL_NOT_CONNECTED", "AUTO_APPLY_PACKAGE_CHANGED",
]);

const realSendEnabled = (env = process.env) => env.AUTO_APPLY_REAL_SEND_ENABLED === "true";

async function runDueSends({ ScheduledSend, User, sendApprovedPackage, now = new Date(), batch = 10, env = process.env }) {
  if (!realSendEnabled(env)) return { skipped: "real_send_disabled", sent: 0, failed: 0, retried: 0 };
  const summary = { sent: 0, failed: 0, retried: 0 };

  for (let index = 0; index < batch; index += 1) {
    // Claim one due item atomically so two workers never send the same one.
    const row = await ScheduledSend.findOneAndUpdate(
      { status: "scheduled", scheduledFor: { $lte: now } },
      { $set: { status: "sending" }, $inc: { attempts: 1 } },
      { sort: { scheduledFor: 1 }, new: true },
    );
    if (!row) break;

    try {
      const user = await User.findById(row.userId).lean();
      if (!user) throw Object.assign(new Error("NOT_FOUND"), { status: 404 });
      const result = await sendApprovedPackage({ user, packageId: String(row.packageId),
        review: row.review || {}, draftInput: { subject: row.subject, body: row.body }, fromScheduleId: row._id });
      await ScheduledSend.updateOne({ _id: row._id }, { $set: { status: "sent", sentAt: result.sentAt || now, lastErrorCode: "" } });
      summary.sent += 1;
    } catch (error) {
      const code = String(error.message || "SEND_FAILED").slice(0, 100);
      const final = FINAL_ERRORS.has(code) || row.attempts >= MAX_ATTEMPTS;
      // Real send switched off mid-run: put it back untouched.
      if (code === "AUTO_APPLY_REAL_SEND_DISABLED") {
        await ScheduledSend.updateOne({ _id: row._id }, { $set: { status: "scheduled" }, $inc: { attempts: -1 } });
        break;
      }
      await ScheduledSend.updateOne({ _id: row._id }, final
        ? { $set: { status: "failed", lastErrorCode: code } }
        : { $set: { status: "scheduled", lastErrorCode: code, scheduledFor: new Date(now.getTime() + RETRYABLE_DELAY_MS) } });
      if (final) summary.failed += 1; else summary.retried += 1;
    }
  }
  return summary;
}

// Items left in "sending" by a crash go back to the queue after 15 minutes.
// The send itself is idempotent per package (AutoApplySend unique index).
async function releaseStuckSends({ ScheduledSend, now = new Date() }) {
  const cutoff = new Date(now.getTime() - 15 * 60 * 1000);
  const result = await ScheduledSend.updateMany({ status: "sending", updatedAt: { $lt: cutoff } }, { $set: { status: "scheduled" } });
  return result.modifiedCount || 0;
}

function startAutoApplyScheduler({ ScheduledSend, User, sendApprovedPackage, intervalMs = 5 * 60 * 1000, logger = console }) {
  let running = false;
  const tick = async () => {
    if (running || !realSendEnabled()) return;
    running = true;
    try {
      await releaseStuckSends({ ScheduledSend });
      const summary = await runDueSends({ ScheduledSend, User, sendApprovedPackage });
      if (summary.sent || summary.failed || summary.retried) logger.log("Auto Apply scheduler:", summary);
    } catch (error) {
      logger.error("Auto Apply scheduler failed:", error.message);
    } finally { running = false; }
  };
  const timer = setInterval(tick, intervalMs);
  if (timer.unref) timer.unref();
  return { tick, stop: () => clearInterval(timer) };
}

module.exports = { runDueSends, releaseStuckSends, startAutoApplyScheduler, FINAL_ERRORS };
