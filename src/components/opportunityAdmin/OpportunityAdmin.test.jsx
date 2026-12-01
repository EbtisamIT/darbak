import React from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom";
import axios from "axios";
import OpportunityQuickAdd from "./OpportunityQuickAdd";
import OpportunityLinkAlerts from "./OpportunityLinkAlerts";

jest.mock("axios", () => ({ get: jest.fn(), post: jest.fn() }));
const adminColors = { brand: "#66d0c3", text: "#fff", textSoft: "#ccc", muted: "#999", cardBorder: "#333", inputBorder: "#444" };
const shared = { password: "test", adminColors, cardStyle: {}, adminSelectStyle: {} };
const headers = { headers: { "x-admin-password": "test" } };
beforeEach(() => jest.clearAllMocks());

test("quick add sends the pasted advert and hands the draft to the form", async () => {
  const onDraft = jest.fn();
  axios.post.mockResolvedValue({ data: { draft: { organizationName: "جهة", title: "تدريب تعاوني" }, warnings: ["لا يوجد موعد نهائي مكتوب في الإعلان."] } });
  render(<OpportunityQuickAdd {...shared} cityOptions={["الرياض"]} majorOptions={["تقنية المعلومات"]} onDraft={onDraft} />);
  const button = screen.getByRole("button", { name: "عبّي النموذج" });
  expect(button).toBeDisabled();
  fireEvent.change(screen.getByLabelText("رابط الإعلان أو نصه"), { target: { value: "  https://example.sa/coop  " } });
  fireEvent.click(button);
  await waitFor(() => expect(onDraft).toHaveBeenCalledWith({ organizationName: "جهة", title: "تدريب تعاوني" }, ["لا يوجد موعد نهائي مكتوب في الإعلان."]));
  expect(axios.post).toHaveBeenCalledWith(expect.stringContaining("/api/admin/opportunities/quick-add/extract"),
    { text: "https://example.sa/coop", cityOptions: ["الرياض"], majorOptions: ["تقنية المعلومات"] }, headers);
  expect(screen.getByLabelText("رابط الإعلان أو نصه")).toHaveValue("");
});

test("quick add keeps the pasted text and shows the server reason when reading fails", async () => {
  const onDraft = jest.fn();
  axios.post.mockRejectedValue({ response: { data: { error: "هذا الموقع يتطلب تسجيل دخول" } } });
  render(<OpportunityQuickAdd {...shared} cityOptions={[]} majorOptions={[]} onDraft={onDraft} />);
  fireEvent.change(screen.getByLabelText("رابط الإعلان أو نصه"), { target: { value: "https://www.linkedin.com/jobs/view/1" } });
  fireEvent.click(screen.getByRole("button", { name: "عبّي النموذج" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("يتطلب تسجيل دخول");
  expect(onDraft).not.toHaveBeenCalled();
  expect(screen.getByLabelText("رابط الإعلان أو نصه")).toHaveValue("https://www.linkedin.com/jobs/view/1");
});

const status = (overrides = {}) => ({ data: { lastRunAt: "2026-12-01T05:00:00Z", running: false,
  lastSummary: { checked: 300, ok: 280, unreachable: 18 }, attention: [], autoClosed: [], ...overrides } });

test("link alerts stay quiet when nothing needs a decision", async () => {
  axios.get.mockResolvedValue(status());
  render(<OpportunityLinkAlerts {...shared} />);
  expect(await screen.findByText(/لا شيء يحتاج قرارك/)).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "إغلاق الفرصة" })).not.toBeInTheDocument();
  expect(axios.post).not.toHaveBeenCalled();
});

test("admin closes or keeps a flagged opportunity and can undo an automatic closure", async () => {
  const onChange = jest.fn();
  axios.get.mockResolvedValue(status({
    attention: [{ _id: "a1", organizationName: "جهة", title: "تعاوني", linkCheck: { evidence: "انتهى التقديم", url: "https://c.example/1" } }],
    autoClosed: [{ _id: "b1", organizationName: "شركة", title: "COOP", linkCheck: { url: "https://c.example/2", autoClosedAt: "2026-11-30T05:00:00Z" } }],
  }));
  axios.post.mockResolvedValue({ data: {} });
  render(<OpportunityLinkAlerts {...shared} onChange={onChange} />);
  expect(await screen.findByText("فرص تحتاج قرارك (1)")).toBeInTheDocument();
  expect(screen.getByText(/انتهى التقديم/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "إغلاق الفرصة" }));
  await waitFor(() => expect(axios.post).toHaveBeenCalledWith(expect.stringContaining("/api/admin/opportunities/a1/link-check/close"), {}, headers));
  await waitFor(() => expect(onChange).toHaveBeenCalledTimes(1));
  fireEvent.click(screen.getByRole("button", { name: "ما زالت مفتوحة" }));
  await waitFor(() => expect(axios.post).toHaveBeenCalledWith(expect.stringContaining("/a1/link-check/keep"), {}, headers));
  fireEvent.click(screen.getByRole("button", { name: "تراجع وأعد فتحها" }));
  await waitFor(() => expect(axios.post).toHaveBeenCalledWith(expect.stringContaining("/b1/link-check/reopen"), {}, headers));
});
