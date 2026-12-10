import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import axios from "axios";
import AutoApplyPromo from "./AutoApplyPromo";
import AutoApplyLanding from "./AutoApplyLanding";
import { trackEvent } from "../../utils/analytics";

jest.mock("axios", () => ({ post: jest.fn(), get: jest.fn() }));
jest.mock("../../utils/analytics", () => ({ trackEvent: jest.fn() }));

let mockIdentity = {};
jest.mock("../../utils/premiumAccess", () => ({ getStoredAccessIdentity: () => mockIdentity }));

const renderAt = (ui, path = "/") => render(<MemoryRouter initialEntries={[path]}>{ui}</MemoryRouter>);
const impressions = (placement) => trackEvent.mock.calls.filter(([name, payload]) =>
  name === "auto_apply_promo_impression" && payload.metadata.placement === placement).length;

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  trackEvent.mockClear();
  axios.post.mockReset();
  axios.get.mockReset();
  axios.get.mockRejectedValue(new Error("offline"));
  mockIdentity = {};
});

test("homepage promo shows the new name, links with its placement, and tracks one impression across rerenders", () => {
  const { rerender } = renderAt(<AutoApplyPromo placement="homepage" variant="feature" />);
  expect(screen.getByRole("heading", { name: "تعبت من التقديم على كل فرصة؟" })).toBeInTheDocument();
  expect(screen.getByText(/سلّمها لدربك، وركّز على دراستك/)).toBeInTheDocument();
  expect(screen.getByRole("link", { name: /اكتشف الميزة/ })).toHaveAttribute("href", "/auto-apply?from=homepage");
  rerender(<MemoryRouter><AutoApplyPromo placement="homepage" variant="feature" /></MemoryRouter>);
  expect(impressions("homepage")).toBe(1);
  fireEvent.click(screen.getByRole("link", { name: /اكتشف الميزة/ }));
  expect(trackEvent).toHaveBeenCalledWith("auto_apply_promo_click", { metadata: { placement: "homepage" } });
});

test("each placement renders its own copy", () => {
  renderAt(<>
    <AutoApplyPromo placement="where_to_train" />
    <AutoApplyPromo placement="my_applications" />
    <AutoApplyPromo placement="opportunity" variant="inline" />
  </>);
  expect(screen.getByText("لقيت فرص مناسبة؟")).toBeInTheDocument();
  expect(screen.getByText("خلّ تقديماتك الجاية أسهل")).toBeInTheDocument();
  // Opportunity copy is general: it never claims this opportunity is auto-eligible.
  expect(screen.getByText("تبغى دربك يقدّم عنك على الفرص المناسبة؟")).toBeInTheDocument();
  expect(screen.queryByText(/على هذه الفرصة/)).not.toBeInTheDocument();
});

test("dismissing a promo hides it and keeps it hidden for that placement only", () => {
  const { unmount } = renderAt(<AutoApplyPromo placement="where_to_train" />);
  fireEvent.click(screen.getByRole("button", { name: "إخفاء" }));
  expect(screen.queryByText("لقيت فرص مناسبة؟")).not.toBeInTheDocument();
  unmount();
  renderAt(<><AutoApplyPromo placement="where_to_train" /><AutoApplyPromo placement="my_applications" /></>);
  expect(screen.queryByText("لقيت فرص مناسبة؟")).not.toBeInTheDocument();
  expect(screen.getByText("خلّ تقديماتك الجاية أسهل")).toBeInTheDocument();
});

test("landing shows hero, both modes, the free offer, and the early access form", () => {
  renderAt(<AutoApplyLanding />, "/auto-apply?from=navbar");
  expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("سلّمها لدربك… وركّز على دراستك");
  expect(screen.getByRole("link", { name: "جرّب 3 تقديمات مجانية" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: /قدّم عني تلقائيًا/ })).toHaveTextContent("الأريح");
  expect(screen.getByRole("button", { name: /خلّني أراجع أول/ })).toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "3 تقديمات مجانية" })).toBeInTheDocument();
  expect(screen.getByText("مثال توضيحي")).toBeInTheDocument();
  expect(trackEvent).toHaveBeenCalledWith("auto_apply_landing_view", { metadata: { placement: "navbar" } });
  // No Gmail linking for the public page.
  expect(screen.queryByText(/ربط Gmail/)).not.toBeInTheDocument();
});

test("choosing a mode tracks interest and is saved with the early access request", async () => {
  axios.post.mockResolvedValue({ data: { ok: true, duplicate: false } });
  renderAt(<AutoApplyLanding />, "/auto-apply?from=homepage");
  fireEvent.click(screen.getByRole("button", { name: /قدّم عني تلقائيًا/ }));
  expect(trackEvent).toHaveBeenCalledWith("auto_apply_mode_interest_auto", { metadata: { placement: "homepage" } });
  expect(trackEvent).toHaveBeenCalledWith("auto_apply_early_access_start", { metadata: { placement: "homepage" } });
  fireEvent.change(screen.getByLabelText("البريد الإلكتروني"), { target: { value: "student@example.com" } });
  fireEvent.click(screen.getByRole("button", { name: "اطلب الوصول المبكر" }));
  await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("تم تسجيل اهتمامك"));
  expect(axios.post).toHaveBeenCalledWith(expect.stringContaining("/api/early-access/auto-apply"),
    expect.objectContaining({ email: "student@example.com", preferredMode: "AUTO", sourcePlacement: "homepage" }), { headers: {} });
  expect(trackEvent).toHaveBeenCalledWith("auto_apply_early_access_submit", expect.objectContaining({
    metadata: expect.objectContaining({ placement: "homepage", preferredMode: "AUTO" }) }));
});

test("review-first interest is tracked separately", () => {
  renderAt(<AutoApplyLanding />);
  fireEvent.click(screen.getByRole("button", { name: /خلّني أراجع أول/ }));
  expect(trackEvent).toHaveBeenCalledWith("auto_apply_mode_interest_review", { metadata: { placement: "direct" } });
});

test("rejects a bad email without calling the API, and reports a duplicate kindly", async () => {
  renderAt(<AutoApplyLanding />);
  fireEvent.change(screen.getByLabelText("البريد الإلكتروني"), { target: { value: "nope" } });
  fireEvent.click(screen.getByRole("button", { name: "اطلب الوصول المبكر" }));
  expect(screen.getByRole("alert")).toHaveTextContent("اكتب بريدًا إلكترونيًا صحيحًا.");
  expect(axios.post).not.toHaveBeenCalled();

  axios.post.mockResolvedValue({ data: { ok: true, duplicate: true } });
  fireEvent.change(screen.getByLabelText("البريد الإلكتروني"), { target: { value: "again@example.com" } });
  fireEvent.click(screen.getByRole("button", { name: "اطلب الوصول المبكر" }));
  await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("طلبك مسجّل من قبل"));
});

test("signed-in students get their email prefilled and send their login headers", async () => {
  mockIdentity = { contact: "me@example.com", accessCode: "123456" };
  axios.post.mockResolvedValue({ data: { ok: true, duplicate: false } });
  renderAt(<AutoApplyLanding />);
  expect(screen.getByLabelText("البريد الإلكتروني")).toHaveValue("me@example.com");
  fireEvent.click(screen.getByRole("button", { name: "اطلب الوصول المبكر" }));
  await waitFor(() => expect(axios.post).toHaveBeenCalled());
  expect(axios.post.mock.calls[0][2]).toEqual({ headers: { "x-darbak-contact": "me@example.com", "x-darbak-access-code": "123456" } });
});

test("landing shows the plans with honest wording and early access while payments are closed", async () => {
  renderAt(<AutoApplyLanding />);
  expect(screen.getByRole("heading", { name: "ادفع على التقديمات اللي تنرسل فعلًا" })).toBeInTheDocument();
  ["19", "29", "69"].forEach((price) => expect(screen.getByText(price)).toBeInTheDocument());
  expect(screen.getByText("90 تقديم يُرسل من بريدك")).toBeInTheDocument();
  expect(screen.getAllByRole("link", { name: "احجز مكانك" })).toHaveLength(3);
  expect(screen.queryByRole("button", { name: "اشترك" })).not.toBeInTheDocument();
  expect(screen.getByText(/الاشتراك يفتح مع إطلاق الإرسال/)).toBeInTheDocument();
});

test("pricing uses the server catalog and opens checkout when payments are enabled", async () => {
  const AutoApplyPricing = require("./AutoApplyPricing").default;
  const onChoose = jest.fn();
  renderAt(<AutoApplyPricing onChoose={onChoose} billing={{ paymentsEnabled: true, trial: { sends: 3 },
    plans: [{ id: "season", label: "الموسم", priceSar: 69, sends: 90, durationDays: 90, badge: "الأوفر" }] }} />);
  fireEvent.click(screen.getByRole("button", { name: "اشترك" }));
  expect(onChoose).toHaveBeenCalledWith("season");
  expect(screen.getByText("لـ 3 أشهر")).toBeInTheDocument();
});
