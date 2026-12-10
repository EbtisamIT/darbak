const express = require("express");
const Package = require("../models/AutoApplyPackage");
const Send = require("../models/AutoApplySend");
const Feedback = require("../models/AutoApplyMatchFeedback");
const Tracker = require("../models/ApplicationTracker");
const Channel = require("../models/AutoApplyEmailChannel");
const mongoose = require("mongoose");
const User = require("../models/User");
const Profile = require("../models/AutoApplyProfile");
const ConnectedEmailAccount = require("../models/ConnectedEmailAccount");
const { normalizeEmail } = require("./autoApplyEmailNetwork");
const { discoverSupply } = require("./autoApplySupplyRecommendations");
const { pilotUserIds, pilotLimits } = require("./autoApplyPilot");

const router = express.Router();

router.get("/", async (_req, res) => {
  try {
    const userIds = pilotUserIds();
    const [packages, sends, feedback, trackers] = await Promise.all([
      Package.find({ userId: { $in: userIds } }).select("userId companyId channelId status").lean(),
      Send.find({ userId: { $in: userIds }, isTest: false }).select("userId packageId channelId status providerMessageId acceptedAt lastErrorCode").lean(),
      Feedback.find({ userId: { $in: userIds } }).select("userId packageId positive reason").lean(),
      Tracker.find({ studentId: { $in: userIds }, sourceType: "auto_apply_email", isTest: false })
        .select("studentId autoApplyPackageId studentStatus").lean(),
    ]);
    const channelIds = [...new Set(packages.map((item) => String(item.channelId)))];
    const channels = await Channel.find({ _id: { $in: channelIds } })
      .select("company email verificationStatus channelType").lean();
    const channelMap = new Map(channels.map((item) => [String(item._id), item]));
    const rows = userIds.map((userId) => {
      const userPackages = packages.filter((item) => String(item.userId) === userId);
      const userSends = sends.filter((item) => String(item.userId) === userId);
      const userFeedback = feedback.filter((item) => String(item.userId) === userId);
      const userTrackers = trackers.filter((item) => String(item.studentId) === userId);
      return {
        userId,
        matched: userPackages.length,
        reviewed: userPackages.filter((item) => ["approved", "sent", "skipped"].includes(item.status)).length,
        sent: userSends.filter((item) => item.status === "accepted").length,
        skipped: userPackages.filter((item) => item.status === "skipped").length,
        feedback: {
          suitable: userFeedback.filter((item) => item.positive).length,
          unsuitable: userFeedback.filter((item) => !item.positive).length,
        },
        outcomes: {
          replies: userTrackers.filter((item) => ["contacted", "under_review"].includes(item.studentStatus)).length,
          interviews: userTrackers.filter((item) => item.studentStatus === "interview").length,
          acceptances: userTrackers.filter((item) => ["offer", "accepted"].includes(item.studentStatus)).length,
        },
        failures: userSends.filter((item) => item.status === "failed").length,
      };
    });
    const recent = sends.slice(-50).reverse().map((send) => {
      const item = packages.find((candidate) => String(candidate._id) === String(send.packageId));
      const channel = channelMap.get(String(send.channelId));
      return {
        userId: String(send.userId),
        packageId: send.packageId,
        company: channel?.company || "جهة تدريب",
        destination: channel?.email || "",
        verificationStatus: channel?.verificationStatus || "unknown",
        channelType: channel?.channelType || "unknown",
        providerStatus: send.status,
        acceptedAt: send.acceptedAt,
        errorCode: send.status === "failed" ? send.lastErrorCode : "",
      };
    });
    res.set("Cache-Control", "no-store").json({
      enabled: process.env.AUTO_APPLY_REAL_SEND_ENABLED === "true",
      allowlisted: userIds.length,
      limits: pilotLimits(),
      rows,
      recent,
    });
  } catch (error) {
    console.error("Auto Apply pilot monitor failed:", error.message);
    res.status(500).json({ error: "تعذر تحميل متابعة Pilot حاليًا." });
  }
});

router.post("/resolve-account", async (req, res) => {
  res.set("Cache-Control", "no-store");
  try {
    const contact = normalizeEmail(req.body?.email);
    if (!contact) return res.sendStatus(400);
    const users = await User.find({ contact, accessCodeHash: { $exists: true, $nin: ["", null] } })
      .select("_id").sort({ _id: 1 }).limit(21).lean();
    if (users.length > 20) return res.sendStatus(409);
    const userIds = users.map((user) => user._id);
    const [profiles, gmailAccounts] = await Promise.all([
      Profile.find({ userId: { $in: userIds } }).select("userId").lean(),
      ConnectedEmailAccount.find({ userId: { $in: userIds }, provider: "gmail", status: "connected" })
        .select("userId emailAddress").lean(),
    ]);
    const hasProfile = new Set(profiles.map((row) => String(row.userId)));
    const gmailByUser = new Map(gmailAccounts.map((row) => [String(row.userId), row.emailAddress]));
    res.json({ accounts: userIds.map((id) => ({ id, hasPreferences: hasProfile.has(String(id)),
      gmail: gmailByUser.get(String(id)) || "" })) });
  } catch {
    res.status(500).json({ error: "تعذر تحديد حساب المستخدم التجريبي." });
  }
});

router.get("/:id/recommendations", async (req, res) => {
  res.set("Cache-Control", "no-store");
  try {
    const userId = req.params.id;
    if (!mongoose.isObjectIdOrHexString(userId) || !pilotUserIds().includes(userId)) return res.sendStatus(404);
    const [student, profile, gmail] = await Promise.all([
      User.findById(userId).select("contact").lean(),
      Profile.findOne({ userId }).lean(),
      ConnectedEmailAccount.findOne({ userId, provider: "gmail", status: "connected" }).select("emailAddress").lean(),
    ]);
    if (!student) return res.sendStatus(404);
    const audit = { eligibleSupply: 0, alreadyApplied: 0, hiddenDuplicates: 0 };
    const recommendations = await discoverSupply(student, profile || { excludedCompanyIds: [] }, audit);
    const matches = profile ? recommendations : [];
    const top = matches.filter((match) => match.eligibility === "eligible");
    res.json({ ...audit, alreadyApplied: profile ? audit.alreadyApplied : 0, hiddenDuplicates: profile ? audit.hiddenDuplicates : 0,
      hasPreferences: Boolean(profile), gmail: gmail?.emailAddress || "", total: matches.length, top: top.length,
      needsReview: matches.filter((match) => match.eligibility === "needs_review").length,
      additional: matches.filter((match) => match.eligibility === "not_eligible").length,
      sample: top.slice(0, 10).map(({ company, title, cities, remote, matchedFields, channelType, reasons }) => ({
        company, title, cities, remote, matchedFields, channelType, reasons,
      })),
    });
  } catch {
    res.status(500).json({ error: "تعذر تحميل معاينة توصيات الحساب التجريبي." });
  }
});

module.exports = router;
