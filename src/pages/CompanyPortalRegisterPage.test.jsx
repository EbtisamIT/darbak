import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import axios from "axios";
import CompanyPortalRegisterPage from "./CompanyPortalRegisterPage";

const mockNavigate = jest.fn();
jest.mock("axios", () => ({ __esModule: true, default: { post: jest.fn() } }));
jest.mock("react-router-dom", () => ({
  Link: ({ children, to, ...props }) => <a href={to} {...props}>{children}</a>,
  useNavigate: () => mockNavigate,
}));
jest.mock("./CompanyPortalLoginPage", () => ({
  CompanyPortalAuthShell: ({ children }) => <main>{children}</main>,
}));

const token = "k".repeat(43);

beforeEach(() => {
  jest.clearAllMocks();
  window.sessionStorage.clear();
  window.history.replaceState(null, "", "/company-portal/register");
});

test("without a signup link the page points to the login page and asks nothing", () => {
  render(<CompanyPortalRegisterPage theme="light" setTheme={jest.fn()} />);
  expect(screen.getByText(/افتح رابط إنشاء الحساب كما وصلك بالبريد/)).toBeInTheDocument();
  expect(axios.post).not.toHaveBeenCalled();
});

test("a used or expired link shows the server's message", async () => {
  window.history.replaceState(null, "", `/company-portal/register#token=${token}`);
  axios.post.mockRejectedValue({ response: { status: 400, data: { error: "رابط التسجيل غير صالح أو استُخدم من قبل." } } });
  render(<CompanyPortalRegisterPage theme="light" setTheme={jest.fn()} />);
  expect(await screen.findByText("رابط التسجيل غير صالح أو استُخدم من قبل.")).toBeInTheDocument();
  expect(window.sessionStorage.getItem("darbak_company_signup_token")).toBeNull();
});

test("the responsible creates their account and lands in the portal signed in", async () => {
  window.history.replaceState(null, "", `/company-portal/register#token=${token}`);
  axios.post.mockImplementation((url) => {
    if (url.endsWith("/signup-link")) {
      return Promise.resolve({ data: { companyName: "ركيز", role: "PROGRAM_MANAGER", programTitles: ["تدريب المحاسبة"] } });
    }
    return Promise.resolve({ data: { token: "s".repeat(43), expiresAt: "2099-01-01T00:00:00Z", user: { username: "reem.hr" } } });
  });
  render(<CompanyPortalRegisterPage theme="light" setTheme={jest.fn()} />);
  expect(await screen.findByRole("heading", { name: "إنشاء حساب ركيز" })).toBeInTheDocument();
  expect(screen.getByText("تدريب المحاسبة")).toBeInTheDocument();
  expect(window.location.hash).toBe("");

  fireEvent.change(screen.getByLabelText("الاسم"), { target: { value: "ريم" } });
  fireEvent.change(screen.getByLabelText("البريد الإلكتروني للعمل"), { target: { value: "reem@rakeez.sa" } });
  fireEvent.change(screen.getByLabelText(/اسم المستخدم/), { target: { value: "Reem.HR" } });
  fireEvent.change(screen.getByLabelText(/^كلمة المرور/), { target: { value: "Rakeez-team-2026" } });
  fireEvent.change(screen.getByLabelText("تأكيد كلمة المرور"), { target: { value: "Rakeez-team-2027" } });
  fireEvent.click(screen.getByRole("button", { name: "إنشاء الحساب والدخول" }));
  expect(await screen.findByText("كلمتا المرور غير متطابقتين.")).toBeInTheDocument();

  fireEvent.change(screen.getByLabelText("تأكيد كلمة المرور"), { target: { value: "Rakeez-team-2026" } });
  fireEvent.click(screen.getByRole("button", { name: "إنشاء الحساب والدخول" }));
  await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith("/company-portal", { replace: true }));
  expect(axios.post).toHaveBeenLastCalledWith(expect.stringContaining("/api/company-portal-auth/register"), {
    token,
    name: "ريم",
    username: "reem.hr",
    email: "reem@rakeez.sa",
    password: "Rakeez-team-2026",
  });
  expect(JSON.parse(window.sessionStorage.getItem("darbak_company_portal_session")).token).toBe("s".repeat(43));
  expect(window.sessionStorage.getItem("darbak_company_signup_token")).toBeNull();
});

test("a link sent to the company's email fixes the account email", async () => {
  window.history.replaceState(null, "", `/company-portal/register#token=${token}`);
  axios.post.mockImplementation((url) => {
    if (url.endsWith("/signup-link")) {
      return Promise.resolve({ data: { companyName: "ركيز", role: "COMPANY_ADMIN", email: "hr@rakeez.sa", programTitles: [] } });
    }
    return Promise.resolve({ data: { token: "s".repeat(43), expiresAt: "2099-01-01T00:00:00Z" } });
  });
  render(<CompanyPortalRegisterPage theme="light" setTheme={jest.fn()} />);
  expect(await screen.findByText("hr@rakeez.sa")).toBeInTheDocument();
  expect(screen.getByText("ستدير طلبات كل برامج الجهة.")).toBeInTheDocument();
  expect(screen.queryByLabelText("البريد الإلكتروني للعمل")).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("الاسم"), { target: { value: "ريم" } });
  fireEvent.change(screen.getByLabelText(/اسم المستخدم/), { target: { value: "reem.hr" } });
  fireEvent.change(screen.getByLabelText(/^كلمة المرور/), { target: { value: "Rakeez-team-2026" } });
  fireEvent.change(screen.getByLabelText("تأكيد كلمة المرور"), { target: { value: "Rakeez-team-2026" } });
  fireEvent.click(screen.getByRole("button", { name: "إنشاء الحساب والدخول" }));
  await waitFor(() => expect(axios.post).toHaveBeenLastCalledWith(
    expect.stringContaining("/api/company-portal-auth/register"),
    expect.objectContaining({ email: "hr@rakeez.sa", username: "reem.hr" })
  ));
});
