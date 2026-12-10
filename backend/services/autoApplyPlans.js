// «سلّمها لدربك» plans and send credits. Pure: no database here.
//
// Only an application that actually left the student's Gmail uses a credit.
// Viewing, matching, preparing, a failed send or a cancelled schedule never do.
// Scheduled (not yet sent) applications hold a credit so the student cannot
// queue more than they have; cancelling releases it.

const DAY_MS = 24 * 60 * 60 * 1000;

const toNumber = (value, fallback) => {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : fallback;
};

function buildAutoApplyPlans(env = process.env) {
  return {
    trial: {
      id: "trial", label: "التجربة المجانية", priceSar: 0,
      sends: toNumber(env.AUTO_APPLY_TRIAL_SENDS, 3), durationDays: null, purchasable: false,
    },
    monthly: {
      id: "monthly", label: "شهري", priceSar: toNumber(env.AUTO_APPLY_MONTHLY_PRICE_SAR, 29),
      sends: toNumber(env.AUTO_APPLY_MONTHLY_SENDS, 30), durationDays: 30, purchasable: true,
    },
    season: {
      id: "season", label: "الموسم", priceSar: toNumber(env.AUTO_APPLY_SEASON_PRICE_SAR, 69),
      sends: toNumber(env.AUTO_APPLY_SEASON_SENDS, 90), durationDays: 90, purchasable: true, badge: "الأوفر",
    },
    founders: {
      id: "founders", label: "سعر المؤسسين", priceSar: toNumber(env.AUTO_APPLY_FOUNDERS_PRICE_SAR, 19),
      sends: toNumber(env.AUTO_APPLY_MONTHLY_SENDS, 30), durationDays: 30, purchasable: true,
      seats: toNumber(env.AUTO_APPLY_FOUNDERS_SEATS, 100),
    },
  };
}

const paymentsEnabled = (env = process.env) => env.AUTO_APPLY_PAYMENTS_ENABLED === "true";

// Public view of the catalog. Founders disappears once its seats are taken.
function publicPlans({ env = process.env, foundersSold = 0 } = {}) {
  const plans = buildAutoApplyPlans(env);
  const foundersLeft = Math.max(0, plans.founders.seats - foundersSold);
  return {
    paymentsEnabled: paymentsEnabled(env),
    trial: { sends: plans.trial.sends },
    plans: [plans.founders, plans.monthly, plans.season]
      .filter((plan) => plan.id !== "founders" || foundersLeft > 0)
      .map((plan) => ({
        id: plan.id, label: plan.label, priceSar: plan.priceSar, sends: plan.sends,
        durationDays: plan.durationDays, badge: plan.badge || "",
        ...(plan.id === "founders" ? { seatsLeft: foundersLeft } : {}),
      })),
  };
}

const activeAt = (purchase, now) => purchase.status === "paid" && purchase.startsAt && purchase.expiresAt &&
  new Date(purchase.startsAt) <= now && new Date(purchase.expiresAt) > now;

/**
 * @param purchases  AutoApplyPurchase-like rows for this student
 * @param usage      [{ at: Date, state: "sent" | "held" }] real sends and scheduled holds
 */
function creditBalance({ purchases = [], usage = [], now = new Date(), env = process.env }) {
  const plans = buildAutoApplyPlans(env);
  const active = purchases.filter((purchase) => activeAt(purchase, now))
    .sort((a, b) => new Date(b.startsAt) - new Date(a.startsAt))[0] || null;
  const paidWindows = purchases.filter((purchase) => purchase.status === "paid" && purchase.startsAt && purchase.expiresAt)
    .map((purchase) => [new Date(purchase.startsAt).getTime(), new Date(purchase.expiresAt).getTime()]);
  const inPaidWindow = (time) => paidWindows.some(([start, end]) => time >= start && time < end);

  if (active) {
    const start = new Date(active.startsAt).getTime();
    const end = new Date(active.expiresAt).getTime();
    // Holds count against the plan they would be sent under: the current one.
    const used = usage.filter((item) => item.state === "held" ||
      (new Date(item.at).getTime() >= start && new Date(item.at).getTime() < end)).length;
    return { source: "plan", planId: active.planId, label: plans[active.planId]?.label || "باقة",
      limit: active.sends, used, remaining: Math.max(0, active.sends - used), periodEnd: active.expiresAt };
  }

  const used = usage.filter((item) => item.state === "held" || !inPaidWindow(new Date(item.at).getTime())).length;
  const limit = plans.trial.sends;
  return { source: "trial", planId: "trial", label: plans.trial.label, limit, used,
    remaining: Math.max(0, limit - used), periodEnd: null };
}

// When a paid purchase starts and ends. A new plan bought during an active one
// starts when the active one ends, so no paid days are lost.
function purchaseWindow({ plan, currentExpiresAt = null, now = new Date() }) {
  const startsAt = currentExpiresAt && new Date(currentExpiresAt) > now ? new Date(currentExpiresAt) : now;
  return { startsAt, expiresAt: new Date(startsAt.getTime() + plan.durationDays * DAY_MS) };
}

// Moyasar invoice must be paid, in SAR, for exactly the purchase amount.
function invoiceMatchesPurchase(invoice = {}, purchase = {}) {
  return invoice.status === "paid" &&
    String(invoice.currency || "SAR").toUpperCase() === "SAR" &&
    Number(invoice.amount) === Math.round(Number(purchase.priceSar) * 100);
}

module.exports = {
  buildAutoApplyPlans,
  paymentsEnabled,
  publicPlans,
  creditBalance,
  purchaseWindow,
  invoiceMatchesPurchase,
};
