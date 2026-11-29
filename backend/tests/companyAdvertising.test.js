const assert = require("node:assert/strict");
const { test } = require("node:test");
const { advertisingCatalog, buildOrder, publicReceipt, checkoutUrl } = require("../services/companyAdvertising");
const { mountCompanyAdvertisingRoutes } = require("../services/companyAdvertisingRoutes");
const { createAdvertisingPublisher } = require("../services/companyAdvertisingPublication");

const id = "123456789012345678901234";
const receiptToken = "19755c21-2c0b-44a0-887a-a31d0f7f1d19";
const paymentId = "59b28984-24c7-4ebe-ac9e-4bb319e70b9d";
const paymentUrl = "https://checkout.moyasar.com/invoices/" + paymentId;
const draft = {
  packageId: "featured_opportunity", receiptToken,
  company: { name: "جهة اختبار" }, contact: { name: "مسؤول الاختبار", workEmail: "qa@example.com" },
  opportunityDraft: { title: "تدريب التقنية", trainingType: "تدريب تعاوني", city: "الرياض",
    majors: ["علوم الحاسب"], deadline: "2099-12-31", description: "بيانات اختبار",
    applicationMethod: "website", applicationUrl: "https://example.com/apply" },
};
const received = (amount = 29900) => ({
  id: paymentId, amount, currency: "SAR", status: "paid", url: paymentUrl,
  metadata: { source: "company_advertising", darbak_advertising_order_id: id },
});
const find = (fn) => ({ lean: async () => fn(), session() { return this; }, select() { return this; } });

function fixture({ interrupted = false } = {}) {
  const routes = {};
  const env = { COMPANY_AD_LAUNCH_OFFER_ENABLED: "true" };
  let record, invoice, creationCount = 0, publishes = 0, cacheClears = 0;
  const api = {
    get: (path, ...handlers) => { routes["GET " + path] = handlers; },
    post: (path, ...handlers) => { routes["POST " + path] = handlers; },
  };
  const matches = (filter) => Object.entries(filter).every(([key, value]) =>
    value?.$exists === false ? record[key] === undefined : record[key] === value);
  const update = (filter, change) => {
    if (!record || !matches(filter)) return null;
    Object.assign(record, change.$set);
    return { ...record };
  };
  const orders = {
    init: async () => {},
    create: async (values) => {
      if (record) throw Object.assign(new Error("duplicate"), { code: 11000 });
      record = { ...values, _id: id, orderStatus: "DRAFT", paymentStatus: "UNPAID", createdAt: new Date(Date.now() - 16000) };
      return { ...record };
    },
    findOne: (filter) => find(() => record && matches(filter) ? { ...record } : null),
    findById: (key) => find(() => record?._id === key ? { ...record } : null),
    findOneAndUpdate: (query, change) => find(() => update(query, change)),
    updateOne: async (query, change) => ({ modifiedCount: Number(Boolean(update(query, change))) }),
  };
  mountCompanyAdvertisingRoutes(api, { orders, env,
    requireAdmin: (req, res, next) => req.admin ? next() : res.sendStatus(401),
    createInvoice: async ({ amountHalalas, metadata }) => {
      assert.equal(amountHalalas, 29900);
      assert.deepEqual(metadata, received().metadata);
      creationCount++;
      invoice = { ...received(), status: "initiated" };
      if (interrupted) throw Object.assign(new Error("Timeout"), { name: "TimeoutError" });
      return invoice;
    },
    fetchInvoice: async () => invoice,
    findInvoices: async () => invoice ? [invoice] : [],
    frontUrl: () => "https://darbak.space", publicApiUrl: () => "https://api.darbak.space",
    paymentConfigured: () => true, containsBlockedTerms: () => false,
    invalidateOpportunityReadCache: () => { cacheClears++; },
    transaction: (action) => action({}),
    publish: async (_order, window) => {
      publishes++;
      assert.equal(+window.expiresAt - +window.activatedAt, 30 * 86400000);
      return { companyId: "company", opportunityId: "opportunity" };
    },
  });
  return {
    env, record: () => record, invoice(value) { invoice = value; },
    counters: () => [creationCount, publishes, cacheClears],
    async call(key, options = {}) {
      const req = { ip: "fixture", params: { id, token: receiptToken }, ...options };
      const response = { code: 200 };
      const res = {
        set() {}, status(code) { response.code = code; return this; },
        json(payload) { response.data = payload; },
        sendStatus(code) { response.code = code; },
      };
      const dispatch = async (index) => {
        let next;
        await routes[key][index](req, res, () => { next = dispatch(index + 1); });
        await next;
      };
      await dispatch(0);
      return response;
    },
  };
}

const create = "POST /api/company-advertising/orders";
const callback = "POST /api/company-advertising/payment/:id";
const review = "POST /api/admin/company-advertising/:id/action";

test("server price and terms ignore client values; invalid method, date and URL are rejected", () => {
  const order = buildOrder({ ...draft, amount: 1, finalAmount: 2, currency: "USD", packageSnapshot: { featured: false } }, new Date(), {});
  assert.equal(order.amount, order.finalAmount);
  assert.equal(order.finalAmount, 29900);
  assert.equal(order.baseAmount, 39900);
  assert.equal(order.discountAmount, 10000);
  assert.equal(order.offerCode, "launch_offer");
  assert.equal(order.currency, "SAR");
  assert.equal(order.packageSnapshot.featured, true);
  assert.equal(buildOrder({ ...draft, packageId: "opportunity_ad" }).packageSnapshot.durationDays, 14);
  assert.throws(() => buildOrder({ ...draft, packageId: "application_campaign" }), /رابط التقديم/);
  assert.throws(() => buildOrder({ ...draft, opportunityDraft: { ...draft.opportunityDraft, deadline: "2099-02-30" } }), /موعد/);
  assert.throws(() => buildOrder({ ...draft, opportunityDraft: { ...draft.opportunityDraft, applicationUrl: "javascript:alert(1)" } }), /الروابط/);
  assert.equal(checkoutUrl("https://checkout.moyasar.com.evil.example/pay"), "");
  assert.equal(checkoutUrl(paymentUrl.replace("https:", "http:")), paymentUrl);
  assert.equal(publicReceipt({ ...order, _id: id }).contact, undefined);
});

test("one invoice per order and verified callback is idempotent without publishing", async () => {
  const f = fixture();
  const checkout = await f.call(create, { body: { ...draft, amount: 1 } });
  assert.equal(checkout.code, 201);
  assert.equal(checkout.data.paymentUrl, paymentUrl);
  assert.equal(checkout.data.order.orderStatus, "PAYMENT_PENDING");
  assert.equal((await f.call(create, { body: draft })).data.paymentUrl, paymentUrl);

  const earlyApproval = await f.call(review, { admin: true, body: { action: "activate", companyVerified: true } });
  assert.equal(earlyApproval.code, 409);
  assert.equal((await f.call(callback, { body: { id: paymentId, status: "paid" } })).code, 204);
  assert.equal(f.record().orderStatus, "PAYMENT_PENDING");

  for (const wrongAmount of [1, 39900]) {
    f.invoice(received(wrongAmount));
    assert.equal((await f.call(callback, { body: { id: paymentId } })).code, 409);
  }
  f.invoice(received());
  await f.call(callback, { body: { id: paymentId } });
  const paidAt = f.record().paidAt;
  await f.call(callback, { body: { id: paymentId } });
  assert.equal(f.record().paidAt, paidAt);
  assert.equal(f.record().orderStatus, "PAID_PENDING_REVIEW");
  assert.deepEqual(f.counters(), [1, 0, 0]);
});

test("catalog switches all three prices and preserves legacy receipt totals", () => {
  const rows = (env) => advertisingCatalog(env).packages.map(({ baseAmount, finalAmount, discountAmount }) =>
    [baseAmount, finalAmount, discountAmount]);
  assert.deepEqual(rows({}), [[19900, 14900, 5000], [39900, 29900, 10000], [79900, 59900, 20000]]);
  const disabled = { COMPANY_AD_LAUNCH_OFFER_ENABLED: "false" };
  assert.equal(advertisingCatalog(disabled).launchOfferEnabled, false);
  assert.deepEqual(rows(disabled), [[19900, 19900, 0], [39900, 39900, 0], [79900, 79900, 0]]);
  const order = buildOrder(draft, new Date(), disabled);
  assert.equal(order.amount, 39900);
  assert.equal(order.offerCode, null);
  const legacy = { ...order, _id: id, finalAmount: undefined, baseAmount: undefined, discountAmount: undefined };
  assert.equal(publicReceipt(legacy).finalAmount, 39900);
  assert.equal(publicReceipt(legacy).discountAmount, 0);
});

test("stale review never changes the charged amount and issued invoices retain their pricing", async () => {
  const f = fixture();
  const changed = await f.call(create, { body: { ...draft, expectedFinalAmount: 1 } });
  assert.equal(changed.code, 409);
  assert.equal(changed.data.code, "ADVERTISING_PRICE_CHANGED");
  assert.deepEqual(f.counters(), [0, 0, 0]);
  const reviewed = { ...draft, expectedFinalAmount: 29900 };
  assert.equal((await f.call(create, { body: reviewed })).code, 201);
  f.env.COMPANY_AD_LAUNCH_OFFER_ENABLED = "false";
  const retry = await f.call(create, { body: reviewed });
  assert.equal(retry.data.order.finalAmount, 29900);
  assert.equal(retry.data.order.baseAmount, 39900);
  assert.equal(retry.data.order.offerCode, "launch_offer");
  f.invoice(received());
  await f.call(callback, { body: { id: paymentId } });
  assert.equal(f.record().paymentStatus, "PAID");
  assert.equal(f.record().amount, 29900);
  assert.deepEqual(f.counters(), [1, 0, 0]);
});

test("an interrupted provider response recovers the same invoice rather than creating another", async () => {
  const f = fixture({ interrupted: true });
  assert.equal((await f.call(create, { body: draft })).code, 503);
  const recovered = await f.call(create, { body: draft });
  assert.equal(recovered.data.order.orderStatus, "PAYMENT_PENDING");
  assert.equal(recovered.data.paymentUrl, paymentUrl);
  assert.deepEqual(f.counters(), [1, 0, 0]);
});

test("verified admin activation publishes once; non-admin and declined requests publish nothing", async () => {
  const f = fixture();
  await f.call(create, { body: draft });
  f.invoice(received());
  await f.call(callback, { body: { id: paymentId } });
  const body = { action: "activate", companyVerified: true };
  assert.equal((await f.call(review, { body })).code, 401);
  const activation = await f.call(review, { admin: true, body });
  assert.equal(activation.data.orderStatus, "ACTIVE");
  assert.equal(f.record().opportunityId, "opportunity");
  assert.equal((await f.call(review, { admin: true, body })).code, 409);
  assert.deepEqual(f.counters(), [1, 1, 1]);

  const g = fixture();
  await g.call(create, { body: draft });
  g.invoice(received());
  await g.call(callback, { body: { id: paymentId } });
  const rejected = await g.call(review, { admin: true, body: { action: "reject", note: "طلب اختبار" } });
  assert.equal(rejected.data.orderStatus, "REJECTED");
  assert.deepEqual(g.counters(), [1, 0, 0]);
});

test("failed and cancelled provider invoices cannot activate or publish", async () => {
  const f = fixture();
  await f.call(create, { body: draft });
  for (const status of ["failed", "canceled"]) {
    f.invoice({ ...received(), status });
    await f.call(callback, { body: { id: paymentId, status: "paid" } });
    assert.notEqual(f.record().paymentStatus, "PAID");
    const result = await f.call(review, { admin: true, body: { action: "activate", companyVerified: true } });
    assert.equal(result.code, 409);
  }
  assert.equal(f.record().orderStatus, "CANCELLED");
  assert.deepEqual(f.counters(), [1, 0, 0]);
});

test("external advertising keeps the opportunity's independent application deadline", async () => {
  const order = { ...buildOrder(draft), _id: id };
  const company = { _id: "company", name: draft.company.name, slug: "example", isPublished: true };
  let opportunity;
  const publish = createAdvertisingPublisher({
    Company: { findOne: () => find(() => company) },
    Opportunity: { async create([values]) { opportunity = values; return [{ _id: "opportunity" }]; } },
    normalizeSlug: (value) => value, matchesCompany: (row, name) => row.name === name,
  });
  const activatedAt = new Date("2026-12-01T09:00:00Z");
  const expiresAt = new Date("2026-12-31T09:00:00Z");
  await publish(order, { companySlug: "example", activatedAt, expiresAt, applicationDeadline: expiresAt });
  assert.equal(opportunity.deadline, order.opportunityDraft.deadline);
  assert.equal(opportunity.sponsoredUntil, expiresAt);
  assert.equal(opportunity.featured, false);
});

test("campaign publication uses the existing applicant campaign and its normal application URL", async () => {
  const order = { ...buildOrder({ ...draft, packageId: "application_campaign",
    opportunityDraft: { ...draft.opportunityDraft, applicationMethod: "darbak" } }), _id: id };
  const company = { _id: "company", name: draft.company.name, slug: "example", isPublished: true, portalAccessToken: "fixture-token" };
  const seen = {};
  const publish = createAdvertisingPublisher({
    Company: { findOne: () => find(() => company) },
    Campaign: { async create([values], options) {
      seen.campaign = values; seen.session = options.session;
      return [{ _id: "campaign", toObject: () => ({ ...values, _id: "campaign" }) }];
    } },
    Opportunity: { async create([values]) { seen.opportunity = values; return [{ _id: "opportunity" }]; } },
    normalizeSlug: (value) => value, matchesCompany: (row, name) => row.name === name,
    createShareToken: () => "fixture-share", frontUrl: () => "https://darbak.space",
    hydrateOpportunity: async (payload, campaign) => ({ ...payload, applicationUrl: "https://darbak.space/apply/" + campaign.slug }),
  });
  const session = {};
  const activatedAt = new Date("2026-12-01T09:00:00Z");
  const expiresAt = new Date("2026-12-31T09:00:00Z");
  const result = await publish(order, { session, companySlug: "example", activatedAt, expiresAt, applicationDeadline: expiresAt });
  assert.equal(seen.session, session);
  assert.equal(seen.campaign.status, "open");
  assert.equal(seen.campaign.advertisingEndsAt, expiresAt);
  assert.equal(result.campaignId, "campaign");
  assert.equal(seen.opportunity.companyApplicationCampaignId, "campaign");
  assert.equal(seen.opportunity.featured, false);
  assert.equal(seen.opportunity.sponsoredUntil, expiresAt);
  assert.match(result.portalUrl, /\/company\/example\?access=/);
});
