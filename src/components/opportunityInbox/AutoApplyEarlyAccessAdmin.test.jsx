import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import axios from "axios";
import AutoApplyEarlyAccessAdmin from "./AutoApplyEarlyAccessAdmin";

jest.mock("axios", () => ({ get: jest.fn(), post: jest.fn(), patch: jest.fn() }));

const row = { id: "r1", userId: "507f1f77bcf86cd799439011", name: "سارة", email: "sara@example.com", major: "نظم المعلومات",
  city: "الرياض", preferredMode: "AUTO", sourcePlacement: "homepage", status: "NEW", createdAt: "2026-12-10T08:00:00Z" };
const payload = (items) => ({ data: { items, statuses: ["NEW", "PILOT_APPROVED", "DECLINED", "TRIAL_COMPLETED"],
  stats: { total: 3, auto: 2, reviewFirst: 1, undecided: 0, topMajors: [{ label: "نظم المعلومات", count: 2 }], topCities: [] } } });

beforeEach(() => {
  axios.get.mockReset();
  axios.post.mockReset();
  axios.patch.mockReset();
  axios.get.mockResolvedValue(payload([row]));
});

test("shows real stats and the request list with filters", async () => {
  render(<AutoApplyEarlyAccessAdmin password="pw" />);
  fireEvent.click(screen.getByRole("button", { name: /طلبات الوصول المبكر/ }));
  expect(await screen.findByText("إجمالي المهتمين")).toBeInTheDocument();
  expect(screen.getByText("يفضلون التقديم التلقائي").previousSibling).toHaveTextContent("2");
  expect(screen.getByText("sara@example.com")).toBeInTheDocument();
  expect(screen.getByText(/أكثر التخصصات: نظم المعلومات \(2\)/)).toBeInTheDocument();
  expect(axios.get).toHaveBeenLastCalledWith(expect.stringContaining("/api/admin/auto-apply-early-access"),
    { headers: { "x-admin-password": "pw" }, params: {} });

  axios.get.mockResolvedValue(payload([]));
  fireEvent.click(screen.getByRole("button", { name: "مرفوض" }));
  await waitFor(() => expect(axios.get).toHaveBeenLastCalledWith(expect.any(String),
    { headers: { "x-admin-password": "pw" }, params: { status: "DECLINED" } }));
  expect(await screen.findByText("لا توجد طلبات في هذه الحالة.")).toBeInTheDocument();
});

test("pilot approval shows the manual allowlist step and the Google Test Users warning", async () => {
  axios.post.mockResolvedValue({ data: { item: { ...row, status: "PILOT_APPROVED" }, report: {
    userId: row.userId, email: row.email, hasAccount: true, alreadyAllowlisted: false, allowlistCount: 2,
    maxPilotUsers: 5, allowlistFull: false, requiresGoogleTestUser: true } } });
  render(<AutoApplyEarlyAccessAdmin password="pw" />);
  fireEvent.click(screen.getByRole("button", { name: /طلبات الوصول المبكر/ }));
  fireEvent.click(await screen.findByRole("button", { name: "إضافة للمجموعة التجريبية" }));
  expect(await screen.findByText("يتطلب إضافة البريد إلى Google Test Users")).toBeInTheDocument();
  expect(screen.getByText("AUTO_APPLY_PILOT_USER_IDS")).toBeInTheDocument();
  expect(screen.getAllByText(row.userId).length).toBeGreaterThan(0);
  expect(screen.getByText("الإرسال الحقيقي ما يتفعّل من هنا.")).toBeInTheDocument();
  expect(axios.post).toHaveBeenCalledWith(expect.stringContaining("/r1/approve-pilot"), {}, { headers: { "x-admin-password": "pw" } });
});
