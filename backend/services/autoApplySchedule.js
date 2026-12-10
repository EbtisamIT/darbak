// When an approved application actually leaves the student's Gmail.
// Pure functions: every rule here is testable without a database.
//
// Rules (all in Riyadh time, UTC+3, no DST):
// - Send on working mornings: Sunday to Wednesday, 08:30–10:30.
//   Thursday is left out on purpose: inboxes fill before the weekend.
// - In Ramadan (dates from env) the window moves to 10:00–13:00.
// - At most N sends per student per day, spaced at least M minutes apart.
// - At most K sends per company per week across all Darbak students.
// - Never the same company twice for the same student within one season.

const RIYADH_OFFSET_MS = 3 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const MINUTE_MS = 60 * 1000;

const toInt = (value, fallback, min = 1, max = 1000) => {
  const parsed = Number.parseInt(String(value ?? ""), 10);
  return Number.isInteger(parsed) && parsed >= min && parsed <= max ? parsed : fallback;
};

const validDate = (value) => {
  const date = value ? new Date(value) : null;
  return date && Number.isFinite(date.getTime()) ? date : null;
};

function scheduleConfig(env = process.env) {
  return {
    sendDays: [0, 1, 2, 3], // Sun..Wed
    window: { startMinute: 8 * 60 + 30, endMinute: 10 * 60 + 30 },
    ramadanWindow: { startMinute: 10 * 60, endMinute: 13 * 60 },
    ramadanStart: validDate(env.AUTO_APPLY_RAMADAN_START),
    ramadanEnd: validDate(env.AUTO_APPLY_RAMADAN_END),
    perStudentDaily: toInt(env.AUTO_APPLY_STUDENT_DAILY_SENDS, 3, 1, 10),
    perCompanyWeekly: toInt(env.AUTO_APPLY_COMPANY_WEEKLY_SENDS, 6, 1, 50),
    minGapMinutes: toInt(env.AUTO_APPLY_MIN_GAP_MINUTES, 20, 1, 120),
    companySeasonDays: toInt(env.AUTO_APPLY_COMPANY_SEASON_DAYS, 120, 1, 365),
    leadMinutes: 10,
    searchDays: 28,
  };
}

// Riyadh wall clock helpers. A "riyadh day" is the UTC date of (time + 3h).
const riyadhDayStart = (date) => {
  const shifted = new Date(date.getTime() + RIYADH_OFFSET_MS);
  return Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate()) - RIYADH_OFFSET_MS;
};
const riyadhDayKey = (date) => new Date(riyadhDayStart(date) + RIYADH_OFFSET_MS).toISOString().slice(0, 10);
const riyadhWeekday = (date) => new Date(date.getTime() + RIYADH_OFFSET_MS).getUTCDay();
// Week key = the Riyadh date of that week's Sunday.
const riyadhWeekKey = (date) => {
  const start = riyadhDayStart(date) - riyadhWeekday(date) * DAY_MS;
  return new Date(start + RIYADH_OFFSET_MS).toISOString().slice(0, 10);
};

function windowFor(dayStart, config) {
  const middle = new Date(dayStart + 12 * 60 * MINUTE_MS);
  const inRamadan = config.ramadanStart && config.ramadanEnd &&
    middle >= config.ramadanStart && middle <= config.ramadanEnd;
  const window = inRamadan ? config.ramadanWindow : config.window;
  return { start: dayStart + window.startMinute * MINUTE_MS, end: dayStart + window.endMinute * MINUTE_MS };
}

/**
 * Picks the next send time.
 * @param now            current time
 * @param studentTimes   Date[] already scheduled or sent for this student (any company)
 * @param companyWeekCount (weekKey) => number of sends to this company that week, all students
 * @param random         () => [0,1) — injectable for tests
 */
function nextSendSlot({ now = new Date(), studentTimes = [], companyWeekCount = () => 0,
  random = Math.random, config = scheduleConfig() }) {
  const earliest = now.getTime() + config.leadMinutes * MINUTE_MS;
  const times = studentTimes.map((value) => new Date(value).getTime()).filter(Number.isFinite);
  const pendingInWeek = new Map();

  for (let offset = 0; offset < config.searchDays; offset += 1) {
    const dayStart = riyadhDayStart(new Date(now.getTime() + offset * DAY_MS));
    const day = new Date(dayStart + 12 * 60 * MINUTE_MS);
    if (!config.sendDays.includes(riyadhWeekday(day))) continue;

    const weekKey = riyadhWeekKey(day);
    if (companyWeekCount(weekKey) + (pendingInWeek.get(weekKey) || 0) >= config.perCompanyWeekly) continue;

    const dayTimes = times.filter((time) => time >= dayStart && time < dayStart + DAY_MS);
    if (dayTimes.length >= config.perStudentDaily) continue;

    const { start, end } = windowFor(dayStart, config);
    const from = Math.max(start, earliest);
    if (from >= end) continue;

    // A few random tries inside the window, then a scan in gap-sized steps.
    const gap = config.minGapMinutes * MINUTE_MS;
    const fits = (time) => dayTimes.every((other) => Math.abs(other - time) >= gap);
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const candidate = from + Math.floor(random() * (end - from));
      const rounded = candidate - (candidate % MINUTE_MS);
      if (fits(rounded)) return new Date(rounded);
    }
    for (let time = from - (from % MINUTE_MS); time < end; time += MINUTE_MS) {
      if (fits(time)) return new Date(time);
    }
  }
  return null;
}

// True when this student already applied to this company within the season.
function companyAlreadyApplied({ previousSends = [], companyKey, now = new Date(), config = scheduleConfig() }) {
  if (!companyKey) return false;
  const since = now.getTime() - config.companySeasonDays * DAY_MS;
  return previousSends.some((send) => send.companyKey === companyKey &&
    new Date(send.at).getTime() >= since);
}

// "الأحد 14 ديسمبر · 9:12 ص" — shown to the student.
function formatRiyadh(date) {
  return new Intl.DateTimeFormat("ar-SA-u-nu-latn-ca-gregory", {
    timeZone: "Asia/Riyadh", weekday: "long", day: "numeric", month: "long", hour: "numeric", minute: "2-digit",
  }).format(new Date(date));
}

module.exports = {
  scheduleConfig,
  nextSendSlot,
  companyAlreadyApplied,
  riyadhDayKey,
  riyadhWeekKey,
  riyadhWeekday,
  formatRiyadh,
};
