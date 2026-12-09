import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import axios from "axios";
import CompanyPortalUsersAdmin from "./CompanyPortalUsersAdmin";

jest.mock("axios", () => ({ __esModule: true, default: { get: jest.fn(), post: jest.fn(), patch: jest.fn(), delete: jest.fn() } }));

const listResponse = (users = [], signupLinks = []) => ({
  data: {
    signupLinks,
    company: { id: "c1", name: "ركيز", signupEmails: ["hr@rakeez.sa"] },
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
  // The company already has its one account: no way to add another.
  expect(screen.queryByRole("button", { name: "رابط تسجيل للجهة" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "إنشاء الحساب بنفسي" })).not.toBeInTheDocument();
  expect(screen.getByText("hr@rakeez.sa")).toBeInTheDocument();
});

test("creates an account and reports the invitation email", async () => {
  axios.get.mockResolvedValue(listResponse([]));
  axios.post.mockResolvedValue({ data: { user: { id: "u9" }, emailStatus: "sent" } });
  render(<CompanyPortalUsersAdmin password="admin-secret" campaignId="p1" />);
  fireEvent.click(await screen.findByRole("button", { name: "إنشاء الحساب بنفسي" }));
  fireEvent.change(screen.getByPlaceholderText("اسم المسؤول"), { target: { value: "نورة" } });
  fireEvent.change(screen.getByPlaceholderText("username"), { target: { value: "Noura" } });
  fireEvent.change(screen.getByPlaceholderText("email@company.com"), { target: { value: "noura@rakeez.sa" } });
  fireEvent.click(screen.getByRole("button", { name: "إنشاء الحساب وإرسال دعوة تعيين كلمة المرور" }));
  await waitFor(() => expect(axios.post).toHaveBeenCalledWith(
    expect.stringContaining("/api/admin/company-portal-users"),
    { name: "نورة", username: "noura", email: "noura@rakeez.sa", role: "COMPANY_ADMIN", campaignIds: [], campaignId: "p1" },
    { headers: { "x-admin-password": "admin-secret" } }
  ));
  expect(await screen.findByText(/تم إنشاء حساب noura/)).toHaveTextContent("تم إرسال البريد.");
});

test("creates a signup link for the responsible, copies it and lists it until it is used", async () => {
  const url = `https://darbak.space/company-portal/register#token=${"t".repeat(43)}`;
  const writeText = jest.fn().mockResolvedValue();
  Object.assign(navigator, { clipboard: { writeText } });
  axios.get.mockResolvedValueOnce(listResponse([]));
  axios.get.mockResolvedValue(listResponse([], [
    { id: "l1", role: "COMPANY_ADMIN", campaignIds: [], expiresAt: "2026-12-17T10:00:00Z" },
  ]));
  axios.post.mockResolvedValue({ data: { url, link: { id: "l1", role: "PROGRAM_MANAGER", campaignIds: ["p1"] } } });
  render(<CompanyPortalUsersAdmin password="admin-secret" campaignId="p1" />);

  fireEvent.click(await screen.findByRole("button", { name: "رابط تسجيل للجهة" }));
  expect(screen.queryByPlaceholderText("username")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "إنشاء رابط التسجيل ونسخه" }));
  await waitFor(() => expect(axios.post).toHaveBeenCalledWith(
    expect.stringContaining("/api/admin/company-portal-signup-links"),
    { campaignId: "p1", role: "COMPANY_ADMIN", campaignIds: [] },
    { headers: { "x-admin-password": "admin-secret" } }
  ));
  expect(await screen.findByLabelText("رابط التسجيل")).toHaveValue(url);
  expect(writeText).toHaveBeenCalledWith(url);
  expect(await screen.findByText("روابط تسجيل لم تُستخدم بعد")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "إلغاء الرابط" })).toBeInTheDocument();
});
