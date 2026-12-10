const assert = require("node:assert/strict");
const { scheduleConfig, nextSendSlot, companyAlreadyApplied, riyadhWeekKey, riyadhWeekday } = require("../services/autoApplySchedule");
const { publicPlans, creditBalance, purchaseWindow, invoiceMatchesPurchase, buildAutoApplyPlans } = require("../services/autoApplyPlans");

const config = scheduleConfig({});
const riyadhMinutes = (date) => {
  const shifted = new Date(date.getTime() + 3 * 3600 * 1000);
  return shifted.getUTCHours() * 60 + shifted.getUTCMinutes();
};
const fixed = (value) => () => value;

// 2026-12-13 is a Sunday. 05:00 UTC = 08:00 Riyadh.
const sundayEarly = new Date("2026-12-13T05:00:00Z");
const slot = nextSendSlot({ now: sundayEarly, random: fixed(0), config });
assert.equal(riyadhWeekday(slot), 0, "same Sunday");
assert.equal(riyadhMinutes(slot), 8 * 60 + 30, "window opens 08:30 Riyadh");

// Always inside the window.
for (let i = 0; i < 50; i += 1) {
  const pick = nextSendSlot({ now: sundayEarly, random: Math.random, config });
  const minutes = riyadhMinutes(pick);
  assert.ok(minutes >= 8 * 60 + 30 && minutes < 10 * 60 + 30, `inside window: ${minutes}`);
}

// After the window closes it moves to Monday.
const sundayLate = new Date("2026-12-13T09:00:00Z"); // 12:00 Riyadh
assert.equal(riyadhWeekday(nextSendSlot({ now: sundayLate, random: fixed(0), config })), 1);

// Wednesday afternoon skips Thu/Fri/Sat to Sunday.
const wednesdayLate = new Date("2026-12-16T10:00:00Z");
const nextWeek = nextSendSlot({ now: wednesdayLate, random: fixed(0.5), config });
assert.equal(riyadhWeekday(nextWeek), 0);
assert.ok(nextWeek > wednesdayLate);

// Daily cap per student: 3 on Sunday already → Monday.
const sundaySends = [0, 30, 60].map((minutes) => new Date(Date.UTC(2026, 11, 13, 5, 30 + minutes)));
assert.equal(riyadhWeekday(nextSendSlot({ now: sundayEarly, studentTimes: sundaySends, random: fixed(0), config })), 1);

// Gap: two on Sunday → the third keeps 20 minutes from both.
const twoSends = [new Date("2026-12-13T05:30:00Z"), new Date("2026-12-13T05:50:00Z")];
const third = nextSendSlot({ now: sundayEarly, studentTimes: twoSends, random: fixed(0), config });
assert.ok(twoSends.every((time) => Math.abs(time - third) >= 20 * 60 * 1000));
assert.equal(riyadhWeekday(third), 0);

// Company weekly cap across Darbak: full this week → next Sunday.
const thisWeek = riyadhWeekKey(sundayEarly);
const capped = nextSendSlot({ now: sundayEarly, companyWeekCount: (week) => (week === thisWeek ? 6 : 0), random: fixed(0), config });
assert.notEqual(riyadhWeekKey(capped), thisWeek);
assert.equal(riyadhWeekday(capped), 0);

// Ramadan window 10:00–13:00.
const ramadan = scheduleConfig({ AUTO_APPLY_RAMADAN_START: "2026-12-01T00:00:00Z", AUTO_APPLY_RAMADAN_END: "2026-12-31T00:00:00Z" });
assert.equal(riyadhMinutes(nextSendSlot({ now: sundayEarly, random: fixed(0), config: ramadan })), 10 * 60);

// Never returns a time in the past or too soon.
const insideWindow = new Date("2026-12-13T06:00:00Z"); // 09:00 Riyadh
assert.ok(nextSendSlot({ now: insideWindow, random: fixed(0), config }) >= new Date(insideWindow.getTime() + 10 * 60 * 1000));

// One application per company per season.
assert.equal(companyAlreadyApplied({ companyKey: "acme", now: sundayEarly, config,
  previousSends: [{ companyKey: "acme", at: new Date("2026-10-01T00:00:00Z") }] }), true);
assert.equal(companyAlreadyApplied({ companyKey: "acme", now: sundayEarly, config,
  previousSends: [{ companyKey: "acme", at: new Date("2026-05-01T00:00:00Z") }] }), false);
assert.equal(companyAlreadyApplied({ companyKey: "acme", now: sundayEarly, config,
  previousSends: [{ companyKey: "other", at: sundayEarly }] }), false);

// ---- Plans and credits ----
const env = {};
const plans = buildAutoApplyPlans(env);
assert.equal(plans.monthly.priceSar, 29);
assert.equal(plans.monthly.sends, 30);
assert.equal(plans.season.priceSar, 69);
assert.equal(plans.season.sends, 90);
assert.equal(plans.founders.priceSar, 19);
assert.equal(plans.trial.sends, 3);

const catalog = publicPlans({ env, foundersSold: 0 });
assert.equal(catalog.paymentsEnabled, false, "payments are off unless explicitly enabled");
assert.deepEqual(catalog.plans.map((plan) => plan.id), ["founders", "monthly", "season"]);
assert.equal(publicPlans({ env, foundersSold: 100 }).plans.some((plan) => plan.id === "founders"), false);
assert.equal(publicPlans({ env: { AUTO_APPLY_PAYMENTS_ENABLED: "true" } }).paymentsEnabled, true);

const now = new Date("2026-12-10T12:00:00Z");
// Trial: 3, only real sends and holds count.
assert.equal(creditBalance({ now, env }).remaining, 3);
const trialUsed = creditBalance({ now, env, usage: [{ at: now, state: "sent" }, { at: now, state: "held" }] });
assert.equal(trialUsed.source, "trial");
assert.equal(trialUsed.remaining, 1);

// Active monthly plan: trial sends before it don't count against it.
const monthly = { planId: "monthly", status: "paid", sends: 30, startsAt: new Date("2026-12-01T00:00:00Z"), expiresAt: new Date("2026-12-31T00:00:00Z") };
const planBalance = creditBalance({ now, env, purchases: [monthly], usage: [
  { at: new Date("2026-11-20T00:00:00Z"), state: "sent" },
  { at: new Date("2026-12-05T00:00:00Z"), state: "sent" },
  { at: now, state: "held" },
] });
assert.equal(planBalance.source, "plan");
assert.equal(planBalance.limit, 30);
assert.equal(planBalance.used, 2);
assert.equal(planBalance.remaining, 28);

// Expired plan → back to trial, and sends made inside the plan don't eat the trial.
const after = new Date("2027-01-05T00:00:00Z");
const back = creditBalance({ now: after, env, purchases: [monthly], usage: [{ at: new Date("2026-12-05T00:00:00Z"), state: "sent" }] });
assert.equal(back.source, "trial");
assert.equal(back.remaining, 3);

// Pending or unpaid purchases give nothing.
assert.equal(creditBalance({ now, env, purchases: [{ ...monthly, status: "pending" }] }).source, "trial");

// A plan bought during an active one starts when it ends.
const window = purchaseWindow({ plan: plans.season, currentExpiresAt: monthly.expiresAt, now });
assert.equal(window.startsAt.toISOString(), monthly.expiresAt.toISOString());
assert.equal((window.expiresAt - window.startsAt) / 86400000, 90);
assert.equal(purchaseWindow({ plan: plans.monthly, now }).startsAt.toISOString(), now.toISOString());

// Invoice must be paid, SAR, exact amount.
assert.equal(invoiceMatchesPurchase({ status: "paid", currency: "SAR", amount: 2900 }, { priceSar: 29 }), true);
assert.equal(invoiceMatchesPurchase({ status: "paid", currency: "SAR", amount: 1900 }, { priceSar: 29 }), false);
assert.equal(invoiceMatchesPurchase({ status: "initiated", currency: "SAR", amount: 2900 }, { priceSar: 29 }), false);
assert.equal(invoiceMatchesPurchase({ status: "paid", currency: "USD", amount: 2900 }, { priceSar: 29 }), false);

console.log("autoApplySchedulePlans tests passed");
