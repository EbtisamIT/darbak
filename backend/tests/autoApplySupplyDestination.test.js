const assert = require("node:assert/strict");
const { test } = require("node:test");
const { resolveApplicationDestination } = require("../services/autoApplySupplyDestination");
const { classifyByPolicy } = require("../services/autoApplySupplyClassificationPolicy");
const { createReader } = require("../services/opportunityDiscovery/http");
const { canaryReadiness, canaryEnvironment } = require("../services/autoApplySupplyCanary");

const title = "University Cooperative Training Program";
const evidence = "Cooperative training for university students. Training in Riyadh, Saudi Arabia.";
const official = "https://example.com/student-training";
const apply = "https://example.com/apply/student-training";
const career = "https://example.com/careers/programs/student-training";
const sap = "https://career.example.hr.cloud.sap/sfcareer/jobreqcareer?jobId=123&company=example";
const ats = "https://job-boards.greenhouse.io/example/jobs/123456";
const article = "https://www.wadhaef-sa.com/123.html";
const school = { company: "Example Employer", key: "example", reviewStatus: "approved", sourceType: "company",
  atsProvider: "generic", officialDomains: ["example.com"], metadata: { scopes: ["https://example.com/"], aliases: [] } };
const record = { companyName: school.company, employerName: school.company, sourceUrl: official, sourceRole: "OFFICIAL_EMPLOYER",
  collectorSource: school.key, sourceType: "official_job_program_page", opportunityTitle: title, geographyStatus: "SAUDI",
  evidenceText: evidence, trainingType: "coop" };
const secondary = { ...record, sourceUrl: article, sourceRole: "SECONDARY_DISCOVERY", publisherName: "وظائف السعودية" };
const ai = { isTrainingRelevant: true, evidenceQuotes: [], evidenceStrength: "explicit", channelAssessment: "explicit_application" };
const h = (markup, heading = title) => "<main><h1>" + heading + "</h1><p>" + evidence + "</p>" + markup + "</main>";
const link = (url, label = "Apply now") => '<a href="' + url.replace(/&/g, "&amp;") + '">' + label + "</a>";
const page = (url, html) => ({ url, text: html });
const run = (options) => resolveApplicationDestination({ record, sources: [school], read: async (_source, url) => page(url, "<form></form>"), ...options });

test("direct official action, including a button, stops reads and search at the first usable link", async () => {
  const read = [];
  const result = await run({ page: page(official, h('<button data-href="' + apply + '" aria-label="رابط التقديم"></button>' + link(sap))),
    read: async (_source, url) => { read.push(url); return page(url, "<form></form>"); },
    search: async () => assert.fail("strong destination already found") });
  assert.deepEqual(read, [apply]);
  assert.equal(result.channel.applicationUrl, apply);
  assert.equal(result.metrics.direct, 1);
  assert.equal(classifyByPolicy(result.channel, ai).rule, "OFFICIAL_EMPLOYER_APPLICATION_LINK");
});

test("external ATS is resolved from explicit employer links even when robots prohibits the detail", async () => {
  for (const blocked of [false, true]) {
    const result = await run({ page: page(official, h(link(sap, "Submit application"))),
      read: async (_source, url) => {
        if (blocked) throw Object.assign(new Error("disallowed"), { code: "ROBOTS_DISALLOWED" });
        return page(url, "<form></form>");
      } });
    assert.equal(result.channel.applicationUrl, sap);
    assert.equal(result.channel.channelType, "COMPANY_PORTAL");
    assert.equal(result.channel.atsProvider, "successfactors");
    assert.equal(result.channel.atsFetchStatus, blocked ? "ROBOTS_BLOCKED" : "FETCHED");
    assert.equal(result.metrics.officialOutboundAts, 1);
    assert.equal(result.metrics.resolvedDespiteRobots, Number(blocked));
    assert.equal(classifyByPolicy(result.channel, ai).status, "VERIFIED");
    assert.notEqual(classifyByPolicy({ ...result.channel, geographyStatus: "UNKNOWN" }, ai).status, "VERIFIED");
    assert.equal(classifyByPolicy({ ...result.channel, deadline: "2020-01-01" }, ai).status, "EXPIRED");
  }
});

test("structured application URL must belong to the same training posting", async () => {
  const json = (name, url) => '<script type="application/ld+json">' + JSON.stringify(
    { "@type": "JobPosting", title: name, applicationUrl: url }) + "</script>";
  const result = await run({ page: page(official, json("Another Internship", sap) + json(title, apply) + h("")) });
  assert.equal(result.metrics.structured, 1);
  assert.equal(result.channel.applicationUrl, apply);
});

test("secondary ATS link alone cannot qualify, and the publisher is retained after official corroboration", async () => {
  const lead = page(article, h(link(sap)));
  const weak = await run({ record: secondary, page: lead, sources: [],
    read: async () => { throw Object.assign(new Error("disallowed"), { code: "ROBOTS_DISALLOWED" }); } });
  assert.equal(weak.channel, null);
  assert.equal(weak.metrics.atsRobotsBlocked, 1);
  assert.equal(weak.metrics.resolvedDespiteRobots, 0);
  const strong = await run({ record: secondary, page: page(article, h(link(official, "View jobs"))),
    read: async (_source, url) => page(url, url === official ? h(link(apply)) : "<form></form>") });
  assert.equal(strong.channel.companyName, school.company);
  assert.equal(strong.channel.publisherName, secondary.publisherName);
  assert.equal(strong.channel.discoverySourceUrl, article);
  assert.equal(strong.channel.officialApplicationSourceUrl, official);
  assert.equal(strong.metrics.secondaryCorroborated, 1);
  assert.equal(classifyByPolicy(strong.channel, ai).status, "VERIFIED");
});

test("one-hop resolution reads a specific official program and ignores generic career routes", async () => {
  const visited = [];
  const result = await run({ page: page(official, h(link("https://example.com/careers", "View jobs") + link(career, "Careers"))),
    read: async (_source, url) => {
      visited.push(url);
      return page(url, url === career ? h(link(apply)) : url === apply ? "<form></form>" : h("", "Careers"));
    } });
  assert.deepEqual(visited, ["https://example.com/careers", career, apply]);
  assert.equal(result.metrics.oneHop, 1);
  assert.equal(result.channel.officialApplicationSourceUrl, career);
});

test("targeted search rejects unrelated domains and ATS employers, then resolves an exact official program", async () => {
  const visited = [];
  const job = { "@type": "JobPosting", title, url: ats, hiringOrganization: { name: "Different Employer" }, description: evidence };
  const result = await run({ record: secondary, page: page(article, h("")), search: async (query) => {
    assert.match(query, /"Example Employer"/);
    return [{ url: "https://unrelated.com/program", title }, { url: ats, title }, { url: career, title }];
  }, read: async (_source, url) => {
    visited.push(url);
    return page(url, url === ats ? '<script type="application/ld+json">' + JSON.stringify(job) + "</script>" + h(link(apply)) :
      url === career ? h(link(apply)) : "<form></form>");
  } });
  assert.equal(result.metrics.targetedSearch, 1);
  assert.equal(result.channel.applicationUrl, apply);
  assert.deepEqual(visited, [career, apply]);
  const unrelated = await run({ record: secondary, page: page(article, h("")), search: async () => [{ url: ats, title }],
    read: async (_source, url) => page(url, '<script type="application/ld+json">' + JSON.stringify(job) + "</script>" + h("")) });
  assert.equal(unrelated.channel, null);
});

test("generic careers homepage and emails without explicit instructions remain unresolved", async () => {
  const plain = await run({ page: page(official, h(link("https://example.com/careers", "Apply now") +
    "<p>For inquiries: hr@example.com</p>")),
    read: async (_source, url) => page(url, h("", "Careers")) });
  assert.equal(plain.channel, null);
  const explicit = await run({ page: page(official, h("<p>Send your cooperative training application to training@example.com.</p>")) });
  assert.equal(explicit.channel.channelType, "EMAIL");
  assert.equal(explicit.channel.destinationEmail, "training@example.com");
});

test("ignores unsafe URL and the scoped reader blocks a redirect to a private host", async () => {
  const visited = [];
  const src = { ...school, metadata: { scopes: ["https://example.com/"] } };
  const reader = createReader(src, { wait: async () => {}, transport: async (url) => {
    visited.push(url.href);
    if (url.pathname === "/robots.txt") return { status: 404, headers: {}, text: "" };
    return { status: 302, headers: { location: "https://127.0.0.1/private" } };
  } });
  const result = await run({ page: page(official, h(link("https://127.0.0.1/apply/coop") + link(apply))),
    read: async (_source, url) => reader.read(url) });
  assert.deepEqual(visited, ["https://example.com/robots.txt", apply]);
  assert.equal(result.channel, null);
});

test("queries capped at three, foreign records skipped, and canary slot cannot repeat", async () => {
  let searches = 0;
  const search = async () => { searches += 1; return []; };
  const result = await run({ page: page(official, h("")), search, queryLimit: 99 });
  assert.equal(result.metrics.targetedQueries, 3);
  await run({ record: { ...record, geographyStatus: "NON_SAUDI" }, search });
  assert.equal(searches, 3);
  const ids = Array.from({ length: 6 }, (_, i) => String(i).repeat(24));
  const old = { canarySlot: 4, finishedAt: new Date(), metrics: { retryCandidateIds: ids.slice(0, 4), candidateIds: ids.slice(4) } };
  assert.equal(canaryReadiness({}, [old]).nextSlot, 5);
  assert.equal(canaryReadiness({}, [old, { canarySlot: 5 }]).nextSlot, null);
  assert.equal(canaryEnvironment({}, 5).AUTO_APPLY_SUPPLY_MAX_QUERIES_PER_RUN, "8");
  assert.equal(canaryEnvironment({}, 5).AUTO_APPLY_SUPPLY_MAX_PAGES_PER_RUN, "20");
});
