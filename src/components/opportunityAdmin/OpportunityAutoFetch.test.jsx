import React from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom";
import axios from "axios";
import OpportunityAutoFetch from "./OpportunityAutoFetch";

jest.mock("axios", () => ({ get: jest.fn(), post: jest.fn() }));
beforeEach(() => jest.clearAllMocks());
const colors = { brand: "#0f0", text: "#fff", textSoft: "#ccc", muted: "#999", inputBorder: "#333", cardBorder: "#222" };
const state = {
  lastRunAt: "2026-12-08T06:00:00Z", running: false, autoPublish: false,
  lastSummary: { pages: 12, published: 0, drafts: 1, alreadyListed: 4, error: "" },
  drafts: [{ _id: "d1", organizationName: "الهيئة العامة للغذاء والدواء", title: "برنامج نواة الغد", cities: ["الرياض"], requirements: ["طالب في الفصل الأخير", "معدل لا يقل عن 3 من 4"], specialties: ["علوم الأغذية"],
    applicationUrl: "https://agg.example/p", sourceUrl: "https://agg.example/p", autoFetch: { official: false, repeatOrganization: true } }],
  published: [{ _id: "p1", organizationName: "شركة كاتريون", title: "برنامج التدريب التعاوني", applicationUrl: "https://careers.catrion.example", autoFetch: { publishedAt: "2026-12-08T06:01:00Z" } }],
};

test("shows what was found and sends each decision", async () => {
  axios.get.mockResolvedValue({ data: state });
  axios.post.mockResolvedValue({ data: {} });
  const onChange = jest.fn(), onEdit = jest.fn();
  render(<OpportunityAutoFetch password="pw" onChange={onChange} onEdit={onEdit} adminColors={colors} cardStyle={{}} />);
  expect(await screen.findByRole("heading", { name: "فرص جلبها دربك وتنتظر قرارك (1)" })).toBeInTheDocument();
  expect(screen.getByText(/قرأ 12 صفحة جديدة · للمراجعة 1 · موجودة عندك مسبقًا 4 · لا يُنشر شيء بدون موافقتك/)).toBeInTheDocument();
  // The preview uses the same sections students see.
  expect(screen.getByRole("heading", { name: "شروط التقديم" })).toBeInTheDocument();
  expect(screen.getByText("معدل لا يقل عن 3 من 4")).toBeInTheDocument();
  expect(screen.getByText("علوم الأغذية")).toBeInTheDocument();
  expect(screen.getByText(/لم نجد رابط الجهة الرسمي/)).toBeInTheDocument();
  expect(screen.getByText(/جهة سبق نشرها عندك/)).toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "عدّلي ثم انشري" }));
  expect(onEdit).toHaveBeenCalledWith(state.drafts[0]);
  fireEvent.click(screen.getByRole("button", { name: "انشريها" }));
  await waitFor(() => expect(axios.post).toHaveBeenCalledWith(expect.stringContaining("/d1/auto-fetch/publish"), {}, { headers: { "x-admin-password": "pw" } }));
  await waitFor(() => expect(onChange).toHaveBeenCalled());
  fireEvent.click(screen.getByRole("button", { name: "اسحبيها من الموقع" }));
  await waitFor(() => expect(axios.post).toHaveBeenCalledWith(expect.stringContaining("/p1/auto-fetch/unpublish"), {}, expect.anything()));
});

test("explains a missing search key and a failed action", async () => {
  axios.get.mockResolvedValue({ data: { ...state, drafts: [], published: [], lastSummary: { error: "SEARCH_PROVIDER_NOT_CONFIGURED" } } });
  axios.post.mockRejectedValue({ response: { data: { error: "تعذر بدء البحث الآن." } } });
  render(<OpportunityAutoFetch password="pw" adminColors={colors} cardStyle={{}} />);
  expect(await screen.findByText("مفتاح البحث غير مضاف في الخادم.")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "ابحث الآن" }));
  expect(await screen.findByText("تعذر بدء البحث الآن.")).toBeInTheDocument();
});
