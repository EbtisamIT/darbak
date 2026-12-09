import React from "react";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import axios from "axios";
import CompanyAccountPortalPage from "./CompanyAccountPortalPage";

const mockNavigate = jest.fn();
let mockParams = {};
jest.mock("axios", () => ({ __esModule: true, default: { get: jest.fn(), post: jest.fn(), patch: jest.fn() } }));
jest.mock("react-router-dom", () => ({
  Link: ({ children, to, ...props }) => <a href={to} {...props}>{children}</a>,
  useNavigate: () => mockNavigate,
  useParams: () => mockParams,
}));

const token = "a".repeat(43);
const program = {
  id: "p1",
  opportunityTitle: "تدريب المحاسبة",
  isOpen: true,
  statusSummary: { total: 3, submitted: 2, under_review: 1, accepted: 0, rejected: 0 },
};
const applications = [
  {
    id: "app1",
    fullName: "سارة",
    major: "محاسبة",
    city: "الرياض",
    email: "sara@example.com",
    university: "جامعة الملك سعود",
    cvUrl: "https://files.example.com/sara.pdf",
    status: "submitted",
    submittedAt: "2026-12-01T10:00:00Z",
    statusHistory: [{ status: "submitted", changedAt: "2026-12-01T10:00:00Z" }],
    customAnswers: [{ question: "لماذا تريد التدريب؟", answer: "للتعلم" }],
  },
];

const mockApi = ({ mode = "company" } = {}) => {
  axios.get.mockImplementation((url) => {
    if (url.endsWith("/api/company-portal-account/me")) {
      return Promise.resolve({ data: {
        mode,
        user: mode === "company" ? { name: "نورة", username: "noura", role: "PROGRAM_MANAGER" } : null,
        company: { name: "ركيز", logoUrl: "" },
        programs: [program],
        expiresAt: "2099-01-01T00:00:00Z",
      } });
    }
    return Promise.resolve({ data: {
      applications,
      statusSummary: program.statusSummary,
      pagination: { page: 1, limit: 50, total: 1 },
      filters: { majors: ["محاسبة"], universities: ["جامعة الملك سعود"], cities: ["الرياض"] },
    } });
  });
};

beforeEach(() => {
  jest.clearAllMocks();
  window.sessionStorage.clear();
  mockParams = {};
});

test("without a session the portal sends the visitor to the login page", () => {
  render(<CompanyAccountPortalPage theme="dark" setTheme={jest.fn()} />);
  expect(mockNavigate).toHaveBeenCalledWith("/company-portal/login", { replace: true });
  expect(axios.get).not.toHaveBeenCalled();
});

test("signed-in company users see their program summary and applicants with a bearer token", async () => {
  window.sessionStorage.setItem("darbak_company_portal_session", JSON.stringify({ token, expiresAt: "2099-01-01T00:00:00Z" }));
  mockApi();
  render(<CompanyAccountPortalPage theme="light" setTheme={jest.fn()} />);
  expect(await screen.findByRole("heading", { name: "تدريب المحاسبة" })).toBeInTheDocument();
  expect(screen.getAllByText("ركيز").length).toBeGreaterThan(0);
  expect(screen.getByRole("navigation", { name: "مسار التنقل" })).toHaveTextContent("بوابة الجهات");
  expect(screen.getAllByText(/نورة/).length).toBeGreaterThan(0);
  expect(await screen.findByText("سارة")).toBeInTheDocument();
  expect(axios.get).toHaveBeenCalledWith(
    expect.stringContaining("/api/company-portal-account/me"),
    expect.objectContaining({ headers: { Authorization: `Bearer ${token}` } })
  );
  expect(screen.queryByText("أنت الآن تستعرض البوابة بصلاحية إدارة دربك")).not.toBeInTheDocument();
  expect(screen.getByLabelText("التخصص")).toBeInTheDocument();
  expect(screen.getByLabelText("المدينة")).toBeInTheDocument();
  expect(screen.getByLabelText("الجامعة")).toBeInTheDocument();
  expect(screen.getByText("عرض 1-1 من أصل 1 متقدمين")).toBeInTheDocument();
  expect(screen.getByText("البيانات تُستخدم لغرض التوظيف أو التدريب فقط.")).toBeInTheDocument();

  fireEvent.click(screen.getByText("سارة"));
  const drawer = await screen.findByRole("dialog");
  expect(within(drawer).getByText("لماذا تريد التدريب؟")).toBeInTheDocument();
  expect(within(drawer).getByText("sara@example.com")).toBeInTheDocument();
  expect(within(drawer).getByText("سجل الحالة")).toBeInTheDocument();
  expect(within(drawer).getByTitle("السيرة الذاتية - سارة")).toHaveAttribute("src", "https://files.example.com/sara.pdf");
});

test("status cards filter the table, the reset button clears filters and the status pill updates one applicant", async () => {
  window.sessionStorage.setItem("darbak_company_portal_session", JSON.stringify({ token, expiresAt: "2099-01-01T00:00:00Z" }));
  mockApi();
  axios.patch.mockResolvedValue({ data: { changedCount: 1 } });
  render(<CompanyAccountPortalPage theme="light" setTheme={jest.fn()} />);
  expect(await screen.findByText("سارة")).toBeInTheDocument();

  const reviewCard = screen.getByRole("button", { name: /قيد المراجعة/ });
  fireEvent.click(reviewCard);
  expect(reviewCard).toHaveAttribute("aria-pressed", "true");
  await waitFor(() => expect(axios.get).toHaveBeenCalledWith(
    expect.stringContaining("/programs/p1/applications"),
    expect.objectContaining({ params: expect.objectContaining({ status: "under_review", limit: 25 }) })
  ));

  expect(screen.queryByText("إعادة تعيين الفلاتر")).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("المدينة"), { target: { value: "الرياض" } });
  fireEvent.click(screen.getByText("إعادة تعيين الفلاتر"));
  expect(screen.getByLabelText("المدينة")).toHaveValue("");
  expect(screen.queryByText("إعادة تعيين الفلاتر")).not.toBeInTheDocument();

  expect(screen.queryByText("تحديث الحالة")).not.toBeInTheDocument();
  fireEvent.click(screen.getByLabelText("تحديد سارة"));
  expect(screen.getByText("تحديث الحالة")).toBeInTheDocument();

  fireEvent.change(screen.getByLabelText("حالة سارة"), { target: { value: "interview" } });
  await waitFor(() => expect(axios.patch).toHaveBeenCalledWith(
    expect.stringContaining("/programs/p1/applications/status"),
    { applicationIds: ["app1"], status: "interview" },
    expect.anything()
  ));

  fireEvent.click(screen.getByLabelText("خيارات سارة"));
  expect(screen.getByRole("menuitem", { name: "إرسال بريد" })).toHaveAttribute("href", "mailto:sara@example.com");

  fireEvent.click(screen.getByRole("button", { name: "الحساب" }));
  expect(screen.getByText("مسؤول البرنامج")).toBeInTheDocument();
  expect(screen.getByRole("menuitem", { name: "تسجيل الخروج" })).toBeInTheDocument();
});

test("admin view without the admin password in this tab does not open anything", async () => {
  mockParams = { campaignId: "p1" };
  render(<CompanyAccountPortalPage theme="dark" setTheme={jest.fn()} />);
  expect(await screen.findByText(/هذا الرابط مخصص لفريق دربك للمعاينة/)).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "صفحة دخول الجهات" })).toHaveAttribute("href", "/company-portal/login");
  expect(screen.queryByText("لوحة الإدارة")).not.toBeInTheDocument();
  expect(axios.post).not.toHaveBeenCalled();
  expect(axios.get).not.toHaveBeenCalled();
});

test("admin view opens a scoped session with the admin password and shows the banner", async () => {
  mockParams = { campaignId: "p1" };
  window.sessionStorage.setItem("darbak_admin_password", "admin-secret");
  axios.post.mockResolvedValue({ data: { token, expiresAt: "2099-01-01T00:00:00Z", campaignId: "p1" } });
  mockApi({ mode: "admin_view" });
  render(<CompanyAccountPortalPage theme="dark" setTheme={jest.fn()} />);
  expect(await screen.findByText("أنت الآن تستعرض البوابة بصلاحية إدارة دربك")).toBeInTheDocument();
  expect(axios.post).toHaveBeenCalledWith(
    expect.stringContaining("/api/admin/company-portal/view-sessions"),
    { campaignId: "p1" },
    { headers: { "x-admin-password": "admin-secret" } }
  );
  await waitFor(() => expect(axios.get).toHaveBeenCalledWith(
    expect.stringContaining("/api/company-portal-account/me"),
    expect.objectContaining({ headers: { Authorization: `Bearer ${token}` } })
  ));
  const stored = JSON.parse(window.sessionStorage.getItem("darbak_company_portal_admin_view"));
  expect(stored.token).toBe(token);
  expect(window.sessionStorage.getItem("darbak_company_portal_session")).toBeNull();
});
