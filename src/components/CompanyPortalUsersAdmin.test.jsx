import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import axios from "axios";
import CompanyPortalUsersAdmin from "./CompanyPortalUsersAdmin";

jest.mock("axios", () => ({ __esModule: true, default: { get: jest.fn(), post: jest.fn(), patch: jest.fn() } }));

const listResponse = (users = []) => ({
  data: {
    company: { id: "c1", name: "ركيز" },
    programs: [{ id: "p1", title: "تدريب المحاسبة" }, { id: "p2", title: "تدريب التقنية" }],
    users,
  },
});

beforeEach(() => jest.clearAllMocks());

test("lists responsible accounts without any password and offers reset instead", async () => {
  axios.get.mockResolvedValue(listResponse([
    { id: "u1", name: "نورة", username: "noura", email: "noura@rakeez.sa", role: "PROGRAM_MANAGER", status: "active", campaignIds: ["p1"], lastLoginAt: null },
    { id: "u2", name: "سارة", username: "sara", email: "sara@rakeez.sa", role: "COMPANY_ADMIN", status: "invited", campaignIds: [] },
    { id: "u3", name: "فهد", username: "fahad", email: "fahad@rakeez.sa", role: "COMPANY_ADMIN", status: "disabled", campaignIds: [] },
  ]));
  render(<CompanyPortalUsersAdmin password="admin-secret" campaignId="p1" />);
  expect(await screen.findByText("noura@rakeez.sa")).toBeInTheDocument();
  expect(axios.get).toHaveBeenCalledWith(expect.stringContaining("/api/admin/company-portal-users"), {
    headers: { "x-admin-password": "admin-secret" },
    params: { campaignId: "p1" },
  });
  expect(screen.getByText(/تدريب المحاسبة/)).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "إرسال رابط إعادة تعيين" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "إعادة إرسال الدعوة" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "إعادة تفعيل الحساب" })).toBeInTheDocument();
  expect(screen.getAllByRole("button", { name: "تعطيل الحساب" })).toHaveLength(2);
  expect(screen.queryByText(/عرض كلمة المرور/)).not.toBeInTheDocument();
});

test("creates an account and reports the invitation email", async () => {
  axios.get.mockResolvedValue(listResponse([]));
  axios.post.mockResolvedValue({ data: { user: { id: "u9" }, emailStatus: "sent" } });
  render(<CompanyPortalUsersAdmin password="admin-secret" campaignId="p1" />);
  fireEvent.click(await screen.findByRole("button", { name: "إنشاء حساب مسؤول" }));
  fireEvent.change(screen.getByPlaceholderText("اسم المسؤول"), { target: { value: "نورة" } });
  fireEvent.change(screen.getByPlaceholderText("username"), { target: { value: "Noura" } });
  fireEvent.change(screen.getByPlaceholderText("email@company.com"), { target: { value: "noura@rakeez.sa" } });
  fireEvent.click(screen.getByRole("button", { name: "إنشاء الحساب وإرسال دعوة تعيين كلمة المرور" }));
  await waitFor(() => expect(axios.post).toHaveBeenCalledWith(
    expect.stringContaining("/api/admin/company-portal-users"),
    { name: "نورة", username: "noura", email: "noura@rakeez.sa", role: "PROGRAM_MANAGER", campaignIds: ["p1"], campaignId: "p1" },
    { headers: { "x-admin-password": "admin-secret" } }
  ));
  expect(await screen.findByText(/تم إنشاء حساب noura/)).toHaveTextContent("تم إرسال البريد.");
});
