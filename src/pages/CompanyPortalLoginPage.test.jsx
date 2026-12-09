import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import axios from "axios";
import CompanyPortalLoginPage from "./CompanyPortalLoginPage";

const mockNavigate = jest.fn();
jest.mock("axios", () => ({ __esModule: true, default: { post: jest.fn() } }));
jest.mock("react-router-dom", () => ({
  Link: ({ children, to, ...props }) => <a href={to} {...props}>{children}</a>,
  useNavigate: () => mockNavigate,
  useLocation: () => ({ state: null }),
}));

beforeEach(() => {
  jest.clearAllMocks();
  window.sessionStorage.clear();
  window.localStorage.clear();
});

test("shows the Arabic company login with forgot-password link", () => {
  render(<CompanyPortalLoginPage theme="light" setTheme={jest.fn()} />);
  expect(screen.getByRole("heading", { name: "بوابة الجهات" })).toBeInTheDocument();
  expect(screen.getByLabelText("اسم المستخدم")).toBeInTheDocument();
  expect(screen.getByLabelText("كلمة المرور")).toHaveAttribute("type", "password");
  expect(screen.getByRole("button", { name: "دخول" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "نسيت كلمة المرور؟" })).toBeInTheDocument();
  expect(document.querySelector("main")).toHaveAttribute("dir", "rtl");
});

test("a successful login keeps the session in sessionStorage only, never the password", async () => {
  axios.post.mockResolvedValue({ data: { token: "t".repeat(43), expiresAt: "2099-01-01T00:00:00Z", user: { name: "نورة" } } });
  render(<CompanyPortalLoginPage theme="dark" setTheme={jest.fn()} />);
  fireEvent.change(screen.getByLabelText("اسم المستخدم"), { target: { value: " noura " } });
  fireEvent.change(screen.getByLabelText("كلمة المرور"), { target: { value: "Strong-pass-2026" } });
  fireEvent.click(screen.getByRole("button", { name: "دخول" }));
  await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith("/company-portal", { replace: true }));
  expect(axios.post).toHaveBeenCalledWith(expect.stringContaining("/api/company-portal-auth/login"), { username: "noura", password: "Strong-pass-2026" });
  const stored = window.sessionStorage.getItem("darbak_company_portal_session");
  expect(JSON.parse(stored).token).toBe("t".repeat(43));
  expect(stored).not.toContain("Strong-pass-2026");
  expect(JSON.stringify({ ...window.localStorage })).not.toContain("t".repeat(43));
});

test("an invalid login shows the server's generic message and clears the password", async () => {
  axios.post.mockRejectedValue({ response: { status: 401, data: { error: "اسم المستخدم أو كلمة المرور غير صحيحة." } } });
  render(<CompanyPortalLoginPage theme="dark" setTheme={jest.fn()} />);
  fireEvent.change(screen.getByLabelText("اسم المستخدم"), { target: { value: "noura" } });
  fireEvent.change(screen.getByLabelText("كلمة المرور"), { target: { value: "wrong" } });
  fireEvent.click(screen.getByRole("button", { name: "دخول" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("اسم المستخدم أو كلمة المرور غير صحيحة.");
  expect(screen.getByLabelText("كلمة المرور")).toHaveValue("");
});

test("forgot password always shows the generic confirmation", async () => {
  axios.post.mockResolvedValue({ data: { success: true, message: "إذا كان البريد مرتبطًا بحساب في بوابة الجهات فسيصلك رابط إعادة التعيين خلال دقائق." } });
  render(<CompanyPortalLoginPage theme="dark" setTheme={jest.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "نسيت كلمة المرور؟" }));
  fireEvent.change(screen.getByLabelText("البريد الإلكتروني"), { target: { value: "x@y.sa" } });
  fireEvent.click(screen.getByRole("button", { name: "إرسال رابط إعادة التعيين" }));
  expect(await screen.findByRole("status")).toHaveTextContent("إذا كان البريد مرتبطًا");
});

test("theme toggle switches between morning and evening modes", () => {
  const setTheme = jest.fn();
  render(<CompanyPortalLoginPage theme="dark" setTheme={setTheme} />);
  fireEvent.click(screen.getByRole("button", { name: "تفعيل الوضع الصباحي" }));
  expect(setTheme).toHaveBeenCalledWith("light");
});

test("a company with no account asks for a sign-up link with its email on file", async () => {
  axios.post.mockResolvedValue({ data: { success: true, message: "إذا كان هذا البريد مسجلًا لجهتكم في دربك فسيصلك خلال دقائق رابط لإنشاء الحساب." } });
  render(<CompanyPortalLoginPage theme="light" setTheme={jest.fn()} />);
  expect(screen.queryByText(/اطلب رابط التسجيل من فريق دربك/)).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "إنشاء حساب للجهة" }));
  expect(screen.getByText(/لكل جهة حساب واحد/)).toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "إنشاء حساب للجهة" })).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("البريد الإلكتروني"), { target: { value: " hr@rakeez.sa " } });
  fireEvent.click(screen.getByRole("button", { name: "إرسال رابط إنشاء الحساب" }));
  await waitFor(() => expect(axios.post).toHaveBeenCalledWith(
    expect.stringContaining("/api/company-portal-auth/signup-request"),
    { email: "hr@rakeez.sa" }
  ));
  expect(await screen.findByText(/فسيصلك خلال دقائق رابط لإنشاء الحساب/)).toBeInTheDocument();
});
