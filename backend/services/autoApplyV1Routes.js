const crypto = require("node:crypto");
const express = require("express");
const mongoose = require("mongoose");
const Profile = require("../models/AutoApplyProfile");
const Resume = require("../models/AutoApplyResume");
const Package = require("../models/AutoApplyPackage");
const Channel = require("../models/AutoApplyEmailChannel");
const Opportunity = require("../models/Opportunity");
const { discoverSupply, eligibleRecord, supplyTarget, matchSupply,
  recordExternalApplication, recommendationMetric } = require("./autoApplySupplyRecommendations");
const Tracker = require("../models/ApplicationTracker");
const Reward = require("../models/ExperienceResumeReward");
const RewardSnapshot = require("../models/ExperienceResumeSnapshot");
const ConnectedEmailAccount = require("../models/ConnectedEmailAccount");
const AutoApplySend = require("../models/AutoApplySend");
const AutoApplyDocument = require("../models/AutoApplyDocument");
const AutoApplyMatchFeedback = require("../models/AutoApplyMatchFeedback");
const AutoApplyPilotQuota = require("../models/AutoApplyPilotQuota");
const { FIELD_OPTIONS, COMMON_FIELDS, validateProfile, applicationMessage } = require("./autoApplyV1");
const { safeAccount } = require("./autoApplyGmailOAuth");
const { sendRealApplicationMessage } = require("./autoApplyGmailSend");
const { applicationDraft, selectedResumeAttachment } = require("./autoApplyPackageTestSend");
const { upsertAcceptedTracker, acceptProviderAndTrack } = require("./autoApplyPostSendTracking");
const { assertRealSendEnabled, pilotLimits } = require("./autoApplyPilot");
const { documentsSatisfied, assertReviewApproved, reserveSendSlot,
  releaseSendSlot } = require("./autoApplyPilotSend");
const ScheduledSend = require("../models/AutoApplyScheduledSend");
const Purchase = require("../models/AutoApplyPurchase");
const { scheduleConfig, nextSendSlot, companyAlreadyApplied, riyadhWeekKey, formatRiyadh } = require("./autoApplySchedule");
const { creditBalance, publicPlans } = require("./autoApplyPlans");

const router = express.Router();
const dryRun = () => process.env.AUTO_APPLY_DRY_RUN !== "false";
const safeError = (res, error) => res.status(error.status || 500).json({ error: error.status ? error.message : "تعذر إكمال الطلب حاليًا." });
const validId = (value) => mongoose.isValidObjectId(value);
async function packageTarget(item) {
  if (item.supplyContentHash) {
    return supplyTarget(await eligibleRecord(item.channelId, item.supplyContentHash, item.supplyClassificationHash || null));
  }
  const [channel, opportunity] = await Promise.all([
    Channel.findById(item.channelId).lean(),
    item.opportunityId ? Opportunity.findById(item.opportunityId).lean() : null,
  ]);
  return { channel, opportunity };
}

function isCurrentReview(item, body) {
  return !item.supplyContentHash || (body?.supplyContentHash === item.supplyContentHash &&
    (body?.supplyClassificationHash || null) === (item.supplyClassificationHash || null) &&
    body?.supplyChannelId === String(item.channelId) && body?.reviewResumeId === String(item.resumeSnapshotId));
}

const validPdf = (bytes) => Buffer.isBuffer(bytes) && bytes.length > 8 && bytes.length <= 5 * 1024 * 1024 &&
  bytes.subarray(0, 5).toString() === "%PDF-" && bytes.includes(Buffer.from("%%EOF"));

router.get("/me", async (req, res) => {
  try {
    const [profile, packages, emailAccount] = await Promise.all([
      Profile.findOne({ userId: req.autoApplyUser._id }).lean(),
      Package.find({ userId: req.autoApplyUser._id }).sort({ createdAt: -1 }).lean(),
      ConnectedEmailAccount.findOne({ userId: req.autoApplyUser._id, provider: "gmail" }).lean(),
    ]);
    const [targets, resumes] = await Promise.all([
      Promise.all(packages.map((item) => item.supplyContentHash || ["sent", "skipped"].includes(item.status)
        ? packageTarget(item) : null)),
      Resume.find({ _id: { $in: packages.map((item) => item.resumeSnapshotId) }, userId: req.autoApplyUser._id }).select("filename sha256").lean(),
    ]);
    const resumeById = new Map(resumes.map((item) => [String(item._id), item]));
    const safePackages = packages.flatMap((item, index) => {
      const target = targets[index];
      if (!target?.channel && !["sent", "skipped"].includes(item.status)) return [];
      return [{ ...item, company: target?.channel?.company || item.supplyCompany || "جهة تدريب",
        opportunityTitle: target?.opportunity?.title || item.supplyTitle,
        originalTargetEmail: target?.channel?.email || "",
        requiredDocuments: target?.requiredDocuments || [],
        resumeFilename: resumeById.get(String(item.resumeSnapshotId))?.filename || "resume.pdf" }];
    });
    const counts = Object.fromEntries(["ready_for_review", "approved", "sent", "needs_action", "skipped"].map((status) =>
      [status, safePackages.filter((item) => item.status === status).length]));
    const testMode = { enabled: false, recipient: "" };
    const limits = pilotLimits();
    const [credits, schedules, foundersSold] = await Promise.all([
      studentBalance(req.autoApplyUser._id),
      ScheduledSend.find({ userId: req.autoApplyUser._id, status: { $in: ["scheduled", "sending", "failed"] } })
        .sort({ scheduledFor: 1 }).lean(),
      Purchase.countDocuments({ planId: "founders", status: "paid" }),
    ]);
    res.json({ profile, packages: safePackages, counts, dryRun: dryRun(), fields: FIELD_OPTIONS,
      otherFields: COMMON_FIELDS, emailIdentity: safeAccount(emailAccount), testMode,
      pilot: { enabled: true, realSendEnabled: process.env.AUTO_APPLY_REAL_SEND_ENABLED === "true",
        firstSendConfirmed: Boolean(profile?.realSendConsentAt), limits },
      credits, schedules: schedules.map(serializeSchedule), billing: publicPlans({ foundersSold }) });
  } catch (error) { safeError(res, error); }
});

router.put("/profile", async (req, res) => {
  try {
    const fields = validateProfile(req.body);
    const existing = await Profile.findOne({ userId: req.autoApplyUser._id });
    if (req.body.resumeSnapshotId || req.body.resumeSource) {
      if (!validId(req.body.resumeSnapshotId)) return res.status(400).json({ error: "اختاري سيرة صالحة." });
      const asset = await Resume.findOne({ _id: req.body.resumeSnapshotId, userId: req.autoApplyUser._id }).select("source").lean();
      if (!asset || asset.source !== req.body.resumeSource) return res.status(403).json({ error: "السيرة غير متاحة لهذا الحساب." });
      fields.resumeSnapshotId = asset._id;
      fields.resumeSource = asset.source;
    } else if (existing?.resumeSnapshotId) {
      fields.resumeSnapshotId = existing.resumeSnapshotId;
      fields.resumeSource = existing.resumeSource;
    }
    const profile = await Profile.findOneAndUpdate({ userId: req.autoApplyUser._id }, { $set: fields }, { upsert: true, new: true, runValidators: true });
    res.json({ profile, dryRun: dryRun() });
  } catch (error) { safeError(res, error); }
});

router.get("/existing-resume", async (req, res) => {
  try {
    const reward = await Reward.findOne({ userId: req.autoApplyUser._id, status: "redeemed", resumeSnapshotId: { $ne: null } }).select("resumeSnapshotId").lean();
    const available = reward && await RewardSnapshot.exists({ _id: reward.resumeSnapshotId, userId: req.autoApplyUser._id, rewardId: reward._id });
    res.json({ rewardResumeAvailable: Boolean(available) });
  } catch (error) { safeError(res, error); }
});

router.post("/resume/from-reward", async (req, res) => {
  try {
    const reward = await Reward.findOne({ userId: req.autoApplyUser._id, status: "redeemed", resumeSnapshotId: { $ne: null } }).select("resumeSnapshotId").lean();
    if (!reward) return res.status(404).json({ error: "لا توجد سيرة مكافأة نهائية لهذا الحساب." });
    const snapshot = await RewardSnapshot.findOne({ _id: reward.resumeSnapshotId, rewardId: reward._id, userId: req.autoApplyUser._id }).select("pdf").lean();
    if (!validPdf(snapshot?.pdf)) return res.status(400).json({ error: "السيرة المحفوظة غير صالحة للاستخدام." });
    const asset = await Resume.create({ userId: req.autoApplyUser._id, source: "darbak_reward", filename: "darbak-resume.pdf",
      sha256: crypto.createHash("sha256").update(snapshot.pdf).digest("hex"), pdf: snapshot.pdf });
    res.status(201).json({ resumeSnapshotId: asset._id, resumeSource: asset.source });
  } catch (error) { safeError(res, error); }
});

router.post("/resume/upload", express.raw({ type: "application/pdf", limit: "5mb" }), async (req, res) => {
  try {
    if (!validPdf(req.body)) return res.status(400).json({ error: "ارفعي ملف PDF صالحًا بحجم لا يتجاوز 5MB." });
    // A paid Darbak resume is rendered in the existing client and copied here as
    // immutable bytes. This endpoint never writes to ResumeProfile.
    const source = req.get("x-auto-apply-resume-source") === "darbak_resume" ? "darbak_resume" : "uploaded";
    const asset = await Resume.create({ userId: req.autoApplyUser._id, source, filename: "resume.pdf",
      sha256: crypto.createHash("sha256").update(req.body).digest("hex"), pdf: req.body });
    res.status(201).json({ resumeSnapshotId: asset._id, resumeSource: asset.source });
  } catch (error) { safeError(res, error); }
});

router.get("/resume/:id/pdf", async (req, res) => {
  try {
    if (!validId(req.params.id)) return res.sendStatus(404);
    const asset = await Resume.findOne({ _id: req.params.id, userId: req.autoApplyUser._id }).select("pdf sha256").lean();
    if (!asset || !validPdf(asset.pdf) || crypto.createHash("sha256").update(asset.pdf).digest("hex") !== asset.sha256) return res.sendStatus(404);
    res.set({ "Content-Type": "application/pdf", "Content-Disposition": "attachment; filename=auto-apply-resume.pdf", "Cache-Control": "private, no-store" });
    res.send(asset.pdf);
  } catch (error) { safeError(res, error); }
});

router.get("/matches", async (req, res) => {
  try {
    const profile = await Profile.findOne({ userId: req.autoApplyUser._id }).lean();
    if (!profile) return res.json({ matches: [], dryRun: dryRun() });
    const matches = await discoverSupply(req.autoApplyUser, profile);
    recommendationMetric("recommendations_generated", matches.length);
    res.json({ matches, dryRun: dryRun() });
  } catch (error) { safeError(res, error); }
});

router.post("/packages/sync", async (req, res) => {
  try {
    const profile = await Profile.findOne({ userId: req.autoApplyUser._id }).lean();
    if (!profile?.resumeSnapshotId) return res.status(400).json({ error: "اختاري سيرتك الأساسية أولًا." });
    const [asset, documents] = await Promise.all([
      Resume.findOne({ _id: profile.resumeSnapshotId, userId: req.autoApplyUser._id }).select("_id").lean(),
      AutoApplyDocument.find({ userId: req.autoApplyUser._id }).lean(),
    ]);
    if (!asset) return res.status(400).json({ error: "السيرة المختارة غير متاحة." });
    const matches = await discoverSupply(req.autoApplyUser, profile);
    const match = matches.find((item) => item.supplyId === req.body?.supplyId && item.channelType === "EMAIL");
    if (!match) return res.status(404).json({ error: "هذه الفرصة غير متاحة حاليًا." });
    const row = await eligibleRecord(match.supplyId);
    const target = supplyTarget(row);
    const currentMatch = matchSupply(row, profile);
    if (!target?.channel.email || !currentMatch || currentMatch.targetKey !== match.targetKey) return res.sendStatus(404);
    const { channel, opportunity } = target;
    const message = applicationMessage({ profile, channel, opportunity, studentName: req.autoApplyUser.firstName });
    const documentState = documentsSatisfied({ channel, resume: asset, documents });
    const unsupportedDocuments = target.requiredDocuments.some((item) => item !== "resume");
    const fields = { companyKey: match.companyKey, companyId: match.companyId,
      channelId: row._id, opportunityId: match.opportunityId, resumeSnapshotId: profile.resumeSnapshotId,
      supplyContentHash: row.contentHash, supplyClassificationHash: row.classificationHash || null, supplyCompany: match.company, supplyTitle: match.title,
      subject: message.subject, body: message.body, matchedFields: currentMatch.matchedFields,
      matchReasons: currentMatch.reasons, blockers: currentMatch.blockers, eligibility: currentMatch.eligibility,
      matchConfidence: currentMatch.matchConfidence,
      status: currentMatch.eligibility === "eligible" && documentState.ok && !unsupportedDocuments ? "ready_for_review" : "needs_action" };
    const filter = { userId: req.autoApplyUser._id, targetKey: match.targetKey };
    let record = await Package.findOneAndUpdate({ ...filter, status: { $nin: ["sent", "skipped"] },
      $or: [{ supplyContentHash: { $ne: row.contentHash } }, { supplyClassificationHash: { $ne: row.classificationHash || null } },
        { channelId: { $ne: row._id } }, { resumeSnapshotId: { $ne: profile.resumeSnapshotId } }] },
    { $set: fields }, { new: true, runValidators: true });
    if (!record) record = await Package.findOneAndUpdate(filter, { $setOnInsert: { ...filter, ...fields } },
      { upsert: true, new: true, runValidators: true });
    if (record.status === "skipped" || record.status === "sent") return res.sendStatus(409);
    recommendationMetric("recommendation_opened");
    recommendationMetric("review_started");
    res.json({ package: { ...record.toObject(), company: channel.company, originalTargetEmail: channel.email,
      requiredDocuments: target.requiredDocuments }, dryRun: dryRun(), sent: 0 });
  } catch (error) { safeError(res, error); }
});

router.post("/matches/:id/action", async (req, res) => {
  try {
    const user = req.autoApplyUser;
    const action = req.body?.action;
    if (!["open", "track"].includes(action)) return res.sendStatus(400);
    const profile = await Profile.findOne({ userId: user._id }).lean();
    const match = profile && (await discoverSupply(user, profile)).find((item) => item.supplyId === req.params.id);
    const row = match && await eligibleRecord(match.supplyId);
    const target = supplyTarget(row);
    if (!target?.url || match.targetKey !== target.opportunityKey || match.channelType !== row.channelType) return res.sendStatus(404);
    if (action === "track") {
      if (!["EXTERNAL_FORM", "COMPANY_PORTAL"].includes(row.channelType)) return res.sendStatus(400);
      await recordExternalApplication(user, target);
      return res.json({ ok: true });
    }
    recommendationMetric("recommendation_opened");
    recommendationMetric("review_started");
    if (row.channelType !== "DARBAK_APPLICATION") recommendationMetric("external_apply_clicked");
    res.json({ url: target.url });
  } catch (error) { safeError(res, error); }
});

router.patch("/packages/:id", async (req, res) => {
  try {
    if (!validId(req.params.id)) return res.sendStatus(404);
    const action = req.body?.action;
    if (!["approve", "skip", "exclude", "edit"].includes(action)) return res.status(400).json({ error: "إجراء غير صالح." });
    const item = await Package.findOne({ _id: req.params.id, userId: req.autoApplyUser._id });
    if (!item) return res.sendStatus(404);
    if (["sent", "skipped"].includes(item.status)) return res.status(409).json({ error: "لا يمكن تعديل هذه الحالة." });
    if (item.supplyContentHash && ["edit", "approve"].includes(action) && !isCurrentReview(item, req.body)) {
      return res.status(409).json({ error: "تغيرت تفاصيل التقديم. افتحي المراجعة مرة أخرى." });
    }
    if (item.supplyContentHash && action === "edit" && !(await packageTarget(item))?.channel) return res.sendStatus(404);
    if (action === "approve" && item.eligibility !== "eligible") return res.status(400).json({ error: "راجعي شروط الأهلية أولًا." });
    if (action === "approve") {
      const [target, resume, documents] = await Promise.all([
        packageTarget(item),
        Resume.findOne({ _id: item.resumeSnapshotId, userId: req.autoApplyUser._id }).select("_id").lean(),
        AutoApplyDocument.find({ userId: req.autoApplyUser._id }).lean(),
      ]);
      const channel = target?.channel;
      if (!channel) return res.sendStatus(404);
      if (item.supplyContentHash && target.requiredDocuments.some((document) => document !== "resume")) {
        return res.status(409).json({ error: "راجعي المستندات المطلوبة قبل التقديم." });
      }
      const documentState = documentsSatisfied({ channel, resume, documents });
      if (!documentState.ok) return res.status(409).json({
        error: "أضيفي المستند المطلوب قبل اعتماد التقديم.",
        missingDocuments: documentState.missing,
      });
    }
    if (action === "approve") item.status = "approved";
    if (action === "skip" || action === "exclude") item.status = "skipped";
    if (action === "edit" || (action === "approve" && req.body?.subject && req.body?.body)) {
      const subject = String(req.body?.subject || "").trim(), body = String(req.body?.body || "").trim();
      if (!subject || !body || subject.length > 300 || body.length > 5000) return res.status(400).json({ error: "الرسالة غير صالحة." });
      item.subject = subject; item.body = body;
    }
    await item.save();
    if (item.supplyContentHash && action === "approve") recommendationMetric("email_review_approved");
    if (item.supplyContentHash && ["skip", "exclude"].includes(action)) recommendationMetric("skipped");
    if (action === "exclude") {
      const companyKey = item.companyKey;
      if (companyKey) await Profile.updateOne({ userId: req.autoApplyUser._id }, { $addToSet: { excludedCompanyIds: companyKey } });
    }
    res.json({ package: item, dryRun: dryRun(), sent: 0 });
  } catch (error) { safeError(res, error); }
});

router.post("/pilot/confirm-real-send", async (req, res) => {
  try {
    if (req.body?.confirm !== "REVIEWED_REAL_COMPANY_SEND") {
      return res.status(400).json({ error: "راجعي التنبيه وأكدي قبل أول إرسال." });
    }
    assertRealSendEnabled({ userId: req.autoApplyUser._id });
    const profile = await Profile.findOneAndUpdate(
      { userId: req.autoApplyUser._id },
      { $set: { realSendConsentAt: new Date(), mode: "review_first" } },
      { new: true },
    );
    if (!profile) return res.status(409).json({ error: "أكملي ملف التقديم أولًا." });
    res.json({ firstSendConfirmed: true, confirmedAt: profile.realSendConsentAt });
  } catch (error) { safeError(res, error); }
});

const SEND_ERROR_MESSAGES = {
  AUTO_APPLY_REAL_SEND_DISABLED: "التقديم الحقيقي متوقف حاليًا.",
  AUTO_APPLY_PILOT_NOT_ALLOWED: "هذه التجربة متاحة للمجموعة التجريبية فقط.",
  AUTO_APPLY_REVIEW_NOT_APPROVED: "اعتمدي الرسالة أولًا قبل الإرسال.",
  AUTO_APPLY_FIRST_SEND_CONFIRMATION_REQUIRED: "أكدي تنبيه الإرسال الحقيقي أولًا.",
  AUTO_APPLY_CHANNEL_NOT_VERIFIED: "قناة التقديم غير مؤهلة للإرسال.",
  AUTO_APPLY_REQUIRED_DOCUMENT_MISSING: "أضيفي المستند المطلوب قبل الإرسال.",
  AUTO_APPLY_PILOT_SEND_LIMIT_REACHED: "وصلتِ للحد التجريبي المسموح.",
  AUTO_APPLY_NO_CREDITS: "انتهى رصيد التقديمات. اختاري باقة لمواصلة الإرسال.",
  AUTO_APPLY_COMPANY_ALREADY_APPLIED: "قدّمتِ لهذه الجهة هذا الموسم.",
  AUTO_APPLY_NO_SEND_SLOT: "ما لقينا وقت إرسال مناسب خلال الأسابيع الجاية.",
  AUTO_APPLY_ALREADY_SENT: "تم إرسال هذا التقديم مسبقًا.",
  AUTO_APPLY_GMAIL_NOT_CONNECTED: "اربط Gmail أولًا.",
  AUTO_APPLY_PACKAGE_CHANGED: "تغيّرت تفاصيل الفرصة بعد مراجعتك. راجعيها مرة ثانية.",
  GMAIL_NOT_CONNECTED: "اربط Gmail أولًا.",
};
const sendError = (code, status = 409) => Object.assign(new Error(code), { status });

// Real sends (accepted or in flight) and scheduled holds for one student.
async function studentUsage(userId, { excludePackageId = null } = {}) {
  const exclude = excludePackageId ? String(excludePackageId) : "";
  const [sends, holds] = await Promise.all([
    AutoApplySend.find({ userId, isTest: false, status: { $in: ["accepted", "pending"] } })
      .select("packageId acceptedAt createdAt").lean(),
    ScheduledSend.find({ userId, status: { $in: ["scheduled", "sending"] } }).select("packageId scheduledFor").lean(),
  ]);
  return [
    ...sends.filter((row) => String(row.packageId) !== exclude)
      .map((row) => ({ at: row.acceptedAt || row.createdAt, state: "sent" })),
    ...holds.filter((row) => String(row.packageId) !== exclude)
      .map((row) => ({ at: row.scheduledFor, state: "held" })),
  ];
}

async function studentBalance(userId, options = {}) {
  const [purchases, usage] = await Promise.all([
    Purchase.find({ userId, status: "paid" }).lean(),
    studentUsage(userId, options),
  ]);
  return creditBalance({ purchases, usage });
}

// Every check before an application may leave the student's Gmail.
// Shared by "send now" and the scheduler; it never sends.
async function prepareApprovedSend({ user, packageId, review }) {
  if (!validId(packageId)) throw sendError("NOT_FOUND", 404);
  const limits = assertRealSendEnabled({ userId: user._id });
  const item = await Package.findOne({ _id: packageId, userId: user._id });
  if (!item) throw sendError("NOT_FOUND", 404);
  if (!isCurrentReview(item, review)) throw sendError("AUTO_APPLY_PACKAGE_CHANGED");
  const [target, asset, account, profile, documents] = await Promise.all([
    packageTarget(item),
    Resume.findOne({ _id: item.resumeSnapshotId, userId: user._id }).select("filename sha256 pdf").lean(),
    ConnectedEmailAccount.findOne({ userId: user._id, provider: "gmail" }).select("+encryptedRefreshToken"),
    Profile.findOne({ userId: user._id }).lean(),
    AutoApplyDocument.find({ userId: user._id }).lean(),
  ]);
  if (!target?.channel) throw sendError("NOT_FOUND", 404);
  const { channel, opportunity } = target;
  if (item.supplyContentHash) {
    const row = await eligibleRecord(item.channelId, item.supplyContentHash, item.supplyClassificationHash || null);
    if (!row || target.requiredDocuments.some((document) => document !== "resume") ||
      !profile || matchSupply(row, profile)?.eligibility !== "eligible") throw sendError("AUTO_APPLY_PACKAGE_CHANGED");
    const matches = await discoverSupply(user, profile);
    if (!matches.some((match) => match.supplyId === String(item.channelId))) throw sendError("AUTO_APPLY_PACKAGE_CHANGED");
  }
  const documentState = documentsSatisfied({ channel, resume: asset, documents });
  assertReviewApproved({ item, channel, documentState, profile });
  if (!account || account.status !== "connected") throw sendError("AUTO_APPLY_GMAIL_NOT_CONNECTED");
  const accepted = await AutoApplySend.findOne({ userId: user._id, packageId: item._id, status: "accepted" }).lean();
  if (accepted) throw sendError("AUTO_APPLY_ALREADY_SENT");
  return { limits, item, channel, opportunity, asset, account };
}

async function sendApprovedPackage({ user, packageId, review, draftInput, fromScheduleId = null }) {
  let reservation = null;
  let quotaReservation = null;
  try {
    const { limits, item, channel, opportunity, asset, account } = await prepareApprovedSend({ user, packageId, review });
    // A scheduled item already holds its own credit; don't count it twice.
    const balance = await studentBalance(user._id, { excludePackageId: fromScheduleId ? item._id : null });
    if (balance.remaining <= 0) throw sendError("AUTO_APPLY_NO_CREDITS", 402);
    const draft = applicationDraft(draftInput);
    const attachment = selectedResumeAttachment(asset);
    const hashes = {
      resumeSha256: attachment.sha256,
      subjectSha256: crypto.createHash("sha256").update(draft.subject).digest("hex"),
      bodySha256: crypto.createHash("sha256").update(draft.body).digest("hex"),
    };
    reservation = await AutoApplySend.findOneAndUpdate(
      { userId: user._id, packageId: item._id, status: "failed" },
      { $set: { status: "pending", lastErrorCode: "", actualRecipient: channel.email,
        originalTargetEmail: channel.email, senderEmail: account.emailAddress,
        resumeSnapshotId: item.resumeSnapshotId, filename: attachment.filename, ...hashes },
      $inc: { attemptCount: 1 } },
      { new: true },
    );
    if (!reservation) {
      reservation = await AutoApplySend.create({ userId: user._id, packageId: item._id,
        companyId: item.companyId, opportunityId: item.opportunityId, channelId: item.channelId,
        resumeSnapshotId: item.resumeSnapshotId, originalTargetEmail: channel.email,
        actualRecipient: channel.email, senderEmail: account.emailAddress,
        filename: attachment.filename, ...hashes, status: "pending", isTest: false });
    }
    quotaReservation = await reserveSendSlot({ QuotaModel: AutoApplyPilotQuota, userId: user._id, limits });
    const result = await acceptProviderAndTrack({
      sendProvider: () => sendRealApplicationMessage({ account, recipient: channel.email,
        subject: draft.subject, body: draft.body, attachment,
        authorization: "pilot-review-approved" }),
      markAccepted: async ({ providerMessageId, acceptedAt }) => {
        reservation = await AutoApplySend.findByIdAndUpdate(reservation._id,
          { $set: { status: "accepted", providerMessageId, acceptedAt, lastErrorCode: "" } }, { new: true });
        await Package.updateOne({ _id: item._id, userId: user._id }, { $set: { status: "sent" } });
        return reservation;
      },
      createTracker: ({ send, acceptedAt }) => upsertAcceptedTracker({ Tracker,
        user, item, channel, opportunity, send, now: acceptedAt, isTest: false }),
    });
    if (item.supplyContentHash) recommendationMetric("successful_send");
    return { providerMessageId: result.providerMessageId, senderEmail: account.emailAddress,
      recipient: channel.email, sentAt: result.acceptedAt };
  } catch (error) {
    if (reservation?.status === "pending") {
      await AutoApplySend.updateOne({ _id: reservation._id, status: "pending" },
        { $set: { status: "failed", lastErrorCode: String(error.message || "GMAIL_SEND_FAILED").slice(0, 100) } }).catch(() => {});
      await releaseSendSlot({ QuotaModel: AutoApplyPilotQuota, userId: user._id, reservation: quotaReservation });
    }
    throw error;
  }
}

function respondSendError(res, error) {
  if (error.message === "NOT_FOUND") return res.sendStatus(404);
  if (error?.code === 11000) return res.status(409).json({ error: "الإرسال قيد التنفيذ أو اكتمل مسبقًا." });
  if (SEND_ERROR_MESSAGES[error.message]) return res.status(error.status || 409).json({ error: SEND_ERROR_MESSAGES[error.message] });
  console.error("Auto Apply send failed:", error.message, error.providerStatus || "");
  return res.status(error.status || 502).json({ error: "تعذر إرسال الطلب حاليًا، ويمكن المحاولة لاحقًا." });
}

const reviewFrom = (body = {}) => ({
  supplyContentHash: body.supplyContentHash || null,
  supplyClassificationHash: body.supplyClassificationHash || null,
  supplyChannelId: body.supplyChannelId || null,
  reviewResumeId: body.reviewResumeId || null,
});

router.post("/packages/:id/send", async (req, res) => {
  try {
    const result = await sendApprovedPackage({ user: req.autoApplyUser, packageId: req.params.id,
      review: req.body, draftInput: req.body });
    res.status(201).json({ ok: true, ...result, message: "تم التقديم ✓" });
  } catch (error) { respondSendError(res, error); }
});

// Queue an approved application for the next good send time.
router.post("/packages/:id/schedule", async (req, res) => {
  try {
    const user = req.autoApplyUser;
    const { item } = await prepareApprovedSend({ user, packageId: req.params.id, review: req.body });
    const existing = await ScheduledSend.findOne({ userId: user._id, packageId: item._id,
      status: { $in: ["scheduled", "sending"] } }).lean();
    if (existing) return res.json({ scheduled: serializeSchedule(existing) });
    const balance = await studentBalance(user._id);
    if (balance.remaining <= 0) throw sendError("AUTO_APPLY_NO_CREDITS", 402);

    const config = scheduleConfig();
    const now = new Date();
        const [mySends, myHolds, companyRows] = await Promise.all([
      AutoApplySend.find({ userId: user._id, isTest: false, status: { $in: ["accepted", "pending"] } })
        .select("packageId acceptedAt createdAt").lean(),
      ScheduledSend.find({ userId: user._id, status: { $in: ["scheduled", "sending", "sent"] } })
        .select("companyKey scheduledFor sentAt status").lean(),
      item.companyKey ? ScheduledSend.find({ companyKey: item.companyKey, status: { $in: ["scheduled", "sending", "sent"] },
        scheduledFor: { $gte: new Date(now.getTime() - 7 * 86400000) } }).select("scheduledFor").lean() : [],
    ]);
    const sentPackages = await Package.find({ _id: { $in: mySends.map((row) => row.packageId) } }).select("companyKey").lean();
    const companyOf = new Map(sentPackages.map((row) => [String(row._id), row.companyKey]));
    // Sent, in flight, or already queued for this company all count as "applied".
    const previousSends = [
      ...mySends.map((row) => ({ companyKey: companyOf.get(String(row.packageId)), at: row.acceptedAt || row.createdAt })),
      ...myHolds.map((row) => ({ companyKey: row.companyKey, at: row.status === "sent" ? row.sentAt || row.scheduledFor : now })),
    ];
    if (companyAlreadyApplied({ previousSends, companyKey: item.companyKey, now, config })) {
      throw sendError("AUTO_APPLY_COMPANY_ALREADY_APPLIED");
    }

    const scheduledFor = nextSendSlot({ now, config,
      studentTimes: [...mySends.map((row) => row.acceptedAt || row.createdAt),
        ...myHolds.filter((row) => row.status !== "sent").map((row) => row.scheduledFor)],
      companyWeekCount: (weekKey) => companyRows.filter((row) => riyadhWeekKey(row.scheduledFor) === weekKey).length });
    if (!scheduledFor) throw sendError("AUTO_APPLY_NO_SEND_SLOT");

    const draft = applicationDraft(req.body);
    const scheduled = await ScheduledSend.create({ userId: user._id, packageId: item._id, channelId: item.channelId,
      companyKey: item.companyKey || "", review: reviewFrom(req.body), subject: draft.subject, body: draft.body,
      scheduledFor, status: "scheduled" });
    res.status(201).json({ scheduled: serializeSchedule(scheduled) });
  } catch (error) { respondSendError(res, error); }
});

router.delete("/packages/:id/schedule", async (req, res) => {
  try {
    if (!validId(req.params.id)) return res.sendStatus(404);
    const row = await ScheduledSend.findOneAndUpdate(
      { userId: req.autoApplyUser._id, packageId: req.params.id, status: "scheduled" },
      { $set: { status: "cancelled" } }, { new: true });
    if (!row) return res.status(409).json({ error: "ما فيه إرسال مجدول يمكن إلغاؤه." });
    res.json({ cancelled: true });
  } catch (error) { safeError(res, error); }
});

function serializeSchedule(row) {
  return { packageId: String(row.packageId), scheduledFor: row.scheduledFor, status: row.status,
    label: formatRiyadh(row.scheduledFor), lastErrorCode: row.lastErrorCode || "" };
}

router.post("/packages/:id/feedback", async (req, res) => {
  try {
    if (!validId(req.params.id)) return res.sendStatus(404);
    const item = await Package.findOne({ _id: req.params.id, userId: req.autoApplyUser._id }).lean();
    if (!item) return res.sendStatus(404);
    const positive = req.body?.positive === true;
    const allowedReasons = ["major", "field", "city", "documents", "company", "other"];
    const reason = positive ? "" : String(req.body?.reason || "");
    if (!positive && !allowedReasons.includes(reason)) return res.status(400).json({ error: "اختاري سببًا مختصرًا." });
    await AutoApplyMatchFeedback.findOneAndUpdate(
      { userId: req.autoApplyUser._id, packageId: item._id },
      { $set: { companyId: item.companyId, positive, reason } },
      { upsert: true, new: true, runValidators: true },
    );
    res.json({ saved: true });
  } catch (error) { safeError(res, error); }
});

module.exports = router;
module.exports.sendApprovedPackage = sendApprovedPackage;
module.exports.serializeSchedule = serializeSchedule;
module.exports.SEND_ERROR_MESSAGES = SEND_ERROR_MESSAGES;
