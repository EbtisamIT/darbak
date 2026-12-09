const cheerio = require("cheerio");
const { z } = require("zod");
const { pinnedRequest } = require("./opportunityDiscovery/http");

// Admin quick add: turn a pasted advert (link or text) into a draft for the
// existing opportunity form. Facts come only from the advert; the admin
// reviews and saves through the normal form and endpoint.

const MAX_TEXT = 12000;
const LOGIN_WALL_HOSTS = /(?:^|\.)(?:linkedin\.com|x\.com|twitter\.com|instagram\.com|facebook\.com|tiktok\.com|t\.me)$/i;
const fail = (status, message) => { const e = new Error(message); e.status = status; throw e; };
const getModel = () => process.env.OPENAI_OPPORTUNITY_MODEL || process.env.OPENAI_EXPERIENCE_REWARD_MODEL || "gpt-5.6-luna";

function parseUrl(value) {
  try {
    const url = new URL(String(value || "").trim());
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) return null;
    return url;
  } catch { return null; }
}

// Follows up to four redirects, HTTPS only, through the existing SSRF-safe request.
async function fetchPage(value, { request = pinnedRequest, timeout = 10000 } = {}) {
  let url = parseUrl(value);
  if (!url) fail(400, "الرابط غير صالح.");
  if (url.protocol === "http:") url = new URL(url.href.replace(/^http:/, "https:"));
  for (let hop = 0; hop <= 4; hop++) {
    if (url.protocol !== "https:" || (url.port && url.port !== "443")) return { status: 0, finalUrl: url.href, text: "", error: "UNSUPPORTED_URL" };
    const res = await request(url, { timeout });
    if ([301, 302, 303, 307, 308].includes(res.status) && res.headers.location) {
      url = new URL(res.headers.location, url);
      continue;
    }
    return { status: res.status, finalUrl: url.href, text: res.text || "", contentType: String(res.headers["content-type"] || "") };
  }
  return { status: 0, finalUrl: url.href, text: "", error: "REDIRECT_LIMIT" };
}

function htmlToText(html = "") {
  const $ = cheerio.load(html);
  const meta = [$("meta[property='og:title']").attr("content"), $("title").first().text(),
    $("meta[property='og:description']").attr("content"), $("meta[name='description']").attr("content")]
    .filter(Boolean).map((v) => v.trim());
  const jsonLd = $("script[type='application/ld+json']").map((_, el) => $(el).text()).get()
    .filter((v) => /JobPosting/i.test(v)).join("\n").slice(0, 4000);
  $("script, style, noscript, svg, nav, footer, header, form, iframe").remove();
  const body = ($("main").text() || $("body").text()).replace(/[ \t\r]+/g, " ").replace(/\n\s*\n+/g, "\n").trim();
  return [...new Set(meta)].join("\n") + "\n" + (jsonLd ? `${jsonLd}\n` : "") + body;
}

async function readAdvert({ text = "", url = "" } = {}, { fetcher = fetchPage } = {}) {
  const pasted = String(text || "").trim();
  const link = String(url || "").trim();
  const warnings = [];
  const onlyUrl = /^\S+$/.test(pasted) && parseUrl(pasted);
  if (!onlyUrl && pasted.length >= 40) {
    const firstUrl = (pasted.match(/https?:\/\/[^\s<>"'،)]+/i) || [])[0];
    return { advert: pasted.slice(0, MAX_TEXT), sourceUrl: parseUrl(link || firstUrl)?.href || "", warnings };
  }
  const parsed = parseUrl(link || pasted);
  if (!parsed) fail(400, "الصقي رابط الإعلان أو نصه كاملًا.");
  if (LOGIN_WALL_HOSTS.test(parsed.hostname)) {
    fail(422, "هذا الموقع يتطلب تسجيل دخول ولا يمكن قراءته تلقائيًا. انسخي نص الإعلان والصقيه هنا مع الرابط.");
  }
  let page;
  try { page = await fetcher(parsed.href); } catch { fail(422, "تعذر فتح الرابط. انسخي نص الإعلان والصقيه هنا."); }
  if (page.status !== 200 || !/html|text|json/i.test(page.contentType || "text/html")) {
    fail(422, `تعذر قراءة الصفحة (${page.status || page.error}). انسخي نص الإعلان والصقيه هنا.`);
  }
  const advert = htmlToText(page.text).slice(0, MAX_TEXT);
  if (advert.replace(/\s/g, "").length < 80) fail(422, "الصفحة لا تحتوي نصًا كافيًا (غالبًا تُحمَّل بالجافاسكربت). انسخي نص الإعلان والصقيه هنا.");
  return { advert, sourceUrl: parsed.href, warnings };
}

function draftSchema(cityOptions, majorOptions, specialtyOptions = []) {
  const pick = (options) => (options.length ? z.enum(options) : z.string());
  return z.object({
    organizationName: z.string(),
    title: z.string(),
    isCooperativeTraining: z.boolean(),
    cities: z.array(pick(cityOptions)),
    allMajors: z.boolean(),
    majorCategories: z.array(pick(majorOptions)),
    specialties: z.array(pick(specialtyOptions)),
    trainingMode: z.enum(["onsite", "remote", "hybrid", ""]),
    targetAudience: z.enum(["all", "women", "men", ""]),
    hasReward: z.enum(["yes", "no", ""]),
    deadline: z.string(),
    applicationUrl: z.string(),
    applicationEmail: z.string(),
    note: z.string(),
    requirements: z.array(z.string()),
    benefits: z.array(z.string()),
    duration: z.string(),
  });
}

const INSTRUCTIONS = `You extract a Saudi cooperative-training (تدريب تعاوني) advert into form fields. Return strict JSON only.
Use ONLY facts written in the advert. Never guess. Leave a string empty, a list empty, or an enum "" when the advert does not say it.
- organizationName: the hiring organization as written (Arabic name if the advert has it).
- title: the programme or role title as written, short.
- isCooperativeTraining: true only if the advert is for cooperative training / co-op / تدريب تعاوني students. False for diplomas, courses, Tamheer, graduate programmes and jobs, and when co-op is only mentioned in passing (a menu, a related link) rather than being what the advert offers.
- cities: choose only from the allowed list, matching cities the advert names. Remote-only adverts: empty list.
- allMajors: true when the advert is open to all majors. Otherwise false and pick majorCategories only from the allowed list that the advert's majors clearly belong to.
- specialties: when an allowed specialties list is given, the specific majors the advert names, each mapped to the closest allowed name; empty when the advert only names broad fields or no list is given.
- trainingMode, targetAudience (women/men only if the advert restricts gender), hasReward (yes if a stipend/مكافأة is stated, no if it says unpaid).
- deadline: YYYY-MM-DD only if an explicit closing date is written; resolve a missing year using the reference date; otherwise "".
- applicationUrl: an application link copied exactly from the advert, else "". applicationEmail: an application email copied exactly, else "".
- requirements: every eligibility condition in the advert, one condition per item, complete: academic level, GPA, graduation status, nationality, languages, skills, required documents, availability. Do not merge two conditions into one item and do not drop any. If the advert gives an application instruction the student must follow (e.g. what to write in the email subject, which file to attach), add it as the last item.
- benefits: what the trainee gets, only if written (stipend amount, certificate, employment chance, transport, hours). One per item.
- duration: training length and start if written, as a short phrase (e.g. "6 أشهر تبدأ في يناير 2027"), else "".
- note: one or two plain Arabic sentences saying what the trainee will do or which department/track it is, only from the advert. "" if the advert says nothing beyond the fields above. Never repeat requirements, benefits, dates or how to apply here.
Writing style for requirements, benefits, duration, note: write the way a careful Saudi university career-office editor would write a notice for students. Formal simple Arabic, short direct phrases, each item starts with a noun or verb and has no trailing full stop. Translate English adverts into natural Arabic, including majors and degree names (Industrial Engineering → الهندسة الصناعية); keep only organisation, product and tool names (SAP, Excel) in English. Prefer the wording a student expects: "طالب في الفصل الأخير", "معدل تراكمي لا يقل عن 3 من 4", "خطاب تدريب من الجامعة". No emoji, no hashtags, no decoration, no exclamation marks, no promotional adjectives, no greetings, and never mention the advert, the source, a summary or yourself.`;

async function extractOpportunityDraft({ text, url, cityOptions = [], majorOptions = [], specialtyOptions = [] } = {}, { client, fetcher, now = new Date() } = {}) {
  const clean = (list) => (Array.isArray(list) ? [...new Set(list.map((v) => String(v).trim()).filter((v) => v && v.length <= 80))].slice(0, 200) : []);
  const cities = clean(cityOptions), majors = clean(majorOptions), specialties = clean(specialtyOptions);
  const { advert, sourceUrl, warnings } = await readAdvert({ text, url }, { fetcher });
  if (!client) {
    if (!process.env.OPENAI_API_KEY) fail(503, "مفتاح OpenAI غير مهيأ في الخادم.");
    const OpenAI = require("openai");
    client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY, timeout: 30000, maxRetries: 1 });
  }
  const { zodTextFormat } = require("openai/helpers/zod");
  let parsed;
  try {
    const response = await client.responses.parse({
      model: getModel(), store: false, max_output_tokens: 2000, instructions: INSTRUCTIONS,
      input: `Reference date: ${now.toISOString().slice(0, 10)}\nAllowed cities: ${cities.join(" | ") || "(any)"}\nAllowed major categories: ${majors.join(" | ") || "(any)"}\nAllowed specialties: ${specialties.join(" | ") || "(none)"}\n\nAdvert:\n${advert}`,
      text: { format: zodTextFormat(draftSchema(cities, majors, specialties), "opportunity_draft") },
    });
    parsed = response.output_parsed;
  } catch { fail(502, "تعذر تحليل الإعلان الآن. أعيدي المحاولة بعد قليل أو عبّي النموذج يدويًا."); }
  if (!parsed) fail(502, "لم يُرجع التحليل بيانات. عبّي النموذج يدويًا.");
  return buildDraft(parsed, { advert, sourceUrl, cities, majors, specialties, now, warnings });
}

// Post-validation: anything not traceable to the advert or the allowed lists is dropped.
function buildDraft(parsed, { advert, sourceUrl = "", cities = [], majors = [], specialties = [], now = new Date(), warnings = [] }) {
  const haystack = advert.toLowerCase();
  const inAdvert = (value) => value && haystack.includes(value.toLowerCase());
  const urlInAdvert = (value) => {
    const u = parseUrl(value);
    return u && (inAdvert(value) || inAdvert(u.href.replace(/\/$/, "")) || u.href === sourceUrl) ? u.href : "";
  };
  const email = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(parsed.applicationEmail || "") && inAdvert(parsed.applicationEmail) ? parsed.applicationEmail.trim() : "";
  let applicationUrl = urlInAdvert(parsed.applicationUrl);
  let applicationMethod = "";
  if (applicationUrl) applicationMethod = /(?:^|\.)linkedin\.com$/i.test(new URL(applicationUrl).hostname) ? "linkedin" : "website";
  else if (email) { applicationUrl = `mailto:${email}`; applicationMethod = "email"; }
  else if (sourceUrl) { applicationUrl = sourceUrl; applicationMethod = /linkedin\.com/i.test(sourceUrl) ? "linkedin" : "website"; }

  let deadline = "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(parsed.deadline || "") && Number.isFinite(new Date(`${parsed.deadline}T00:00:00Z`).getTime())) {
    deadline = parsed.deadline;
    if (deadline < now.toISOString().slice(0, 10)) warnings.push("الموعد النهائي المذكور في الإعلان قد انتهى. تأكدي قبل النشر.");
  }
  // Editorial clean-up: students should read plain text, never chat-style decoration.
  const tidy = (value, keepStop = false) => String(value || "").replace(/\p{Extended_Pictographic}|\uFE0F|[*_#`]+/gu, "").replace(/^[\s\-–—•·▪●○]+|^\s*\d+[.)\-]\s*/u, "").replace(/[ \t]+/g, " ").replace(keepStop ? /[!！]+$/u : /[.。!！]+$/u, "").trim();
  const points = (list) => [...new Set((Array.isArray(list) ? list : []).map((v) => tidy(v).slice(0, 240)).filter(Boolean))].slice(0, 12);
  const pickFrom = (list, allowed) => [...new Set((list || []).filter((v) => !allowed.length || allowed.includes(v)))];
  const draft = {
    organizationName: String(parsed.organizationName || "").trim().slice(0, 160),
    title: String(parsed.title || "").trim().slice(0, 160),
    cities: pickFrom(parsed.cities, cities),
    majorCategories: parsed.allMajors ? [] : pickFrom(parsed.majorCategories, majors),
    specialties: parsed.allMajors || !specialties.length ? [] : pickFrom(parsed.specialties, specialties),
    allMajors: Boolean(parsed.allMajors),
    trainingMode: parsed.trainingMode || "",
    targetAudience: parsed.targetAudience || "",
    hasReward: parsed.hasReward || "",
    deadline,
    applicationUrl,
    applicationMethod,
    sourceUrl,
    note: tidy(parsed.note, true).slice(0, 1200),
    requirements: points(parsed.requirements),
    benefits: points(parsed.benefits),
    duration: tidy(parsed.duration).slice(0, 80),
  };
  if (!parsed.isCooperativeTraining) warnings.push("الإعلان لا يبدو تدريبًا تعاونيًا. راجعيه قبل النشر.");
  if (!draft.organizationName || !draft.title) warnings.push("لم أجد اسم الجهة أو عنوان الفرصة بوضوح. أكمليهما يدويًا.");
  if (!draft.applicationUrl) warnings.push("لم أجد رابط أو بريد التقديم في الإعلان.");
  if (!draft.deadline) warnings.push("لا يوجد موعد نهائي مكتوب في الإعلان.");
  return { draft, warnings };
}

module.exports = { extractOpportunityDraft, buildDraft, readAdvert, fetchPage, htmlToText, parseUrl, LOGIN_WALL_HOSTS };
