import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import axios from "axios";
import AutoApplyPage from "./AutoApplyPage";

jest.mock("axios", () => ({ get: jest.fn(), post: jest.fn(), patch: jest.fn(), delete: jest.fn() }));
jest.mock("@react-pdf/renderer", () => ({ pdf: jest.fn() }));
jest.mock("../utils/premiumAccess", () => ({
  ACCOUNT_MODAL_EVENT: "darbak:open-account",
  getStoredAccessIdentity: () => ({ contact: "qa@example.test", accessCode: "123456" }),
}));
jest.mock("../features/resume/ResumePdfDocument", () => () => null);

const profile = { educationLevel: "bachelor", major: "نظم المعلومات", preferredFields: ["تحليل البيانات"],
  preferredCities: ["الرياض"], resumeSource: "uploaded", resumeSnapshotId: "asset-1", mode: "review_first", paused: false };
const match = { targetKey: "company:1:evergreen_training", company: "جهة اختبار", title: "تقديم تدريب عام", cities: ["الرياض"],
  supplyId: "supply-1", channelType: "EMAIL", eligibility: "eligible", matchedFields: ["تحليل البيانات"], reasons: ["مدينة التدريب ضمن مدنك المختارة"], blockers: [] };
const packageItem = { _id: "package-1", ...match, status: "ready_for_review", subject: "طلب تدريب تعاوني", body: "رسالة خاصة للجهة",
  matchReasons: match.reasons, resumeSnapshotId: "asset-1", originalTargetEmail: "training@company.example",
  resumeFilename: "student-cv.pdf" };

beforeEach(() => {
  axios.get.mockImplementation((url) => {
    if (url.endsWith("/me")) return Promise.resolve({ data: { profile, packages: [packageItem], fields: { "نظم المعلومات": ["تحليل البيانات"] } } });
    if (url.endsWith("/matches")) return Promise.resolve({ data: { matches: [match] } });
    if (url.endsWith("/existing-resume")) return Promise.resolve({ data: { rewardResumeAvailable: false } });
    return Promise.reject(new Error("Unexpected API request"));
  });
  axios.patch.mockResolvedValue({ data: { package: { ...packageItem, status: "approved" }, sent: 0 } });
  axios.post.mockResolvedValue({ data: {} });
  axios.delete.mockResolvedValue({ data: { provider: "gmail", connectionStatus: "not_connected", emailAddress: "" } });
});

test("requires an approved review and explicitly sends the real pilot application", async () => {
  const approvedPackage = { ...packageItem, status: "approved" };
  axios.get.mockImplementation((url) => {
    if (url.endsWith("/me")) return Promise.resolve({ data: { profile, packages: [approvedPackage],
      fields: { "نظم المعلومات": ["تحليل البيانات"] },
      emailIdentity: { provider: "gmail", connectionStatus: "connected", emailAddress: "student@gmail.com" },
      pilot: { enabled: true, realSendEnabled: true, firstSendConfirmed: true, limits: { total: 5, daily: 5 } } } });
    if (url.endsWith("/matches")) return Promise.resolve({ data: { matches: [match] } });
    if (url.endsWith("/existing-resume")) return Promise.resolve({ data: { rewardResumeAvailable: false } });
    return Promise.reject(new Error("Unexpected API request"));
  });
  axios.post.mockResolvedValueOnce({ data: { ok: true, senderEmail: "student@gmail.com",
    recipient: "training@company.example", sentAt: "2026-11-13T20:00:00.000Z" } });
  render(<AutoApplyPage />);
  fireEvent.click(await screen.findByRole("button", { name: "مراجعة الرسالة" }));
  expect(screen.getByText("training@company.example")).toBeInTheDocument();
  expect(screen.getByText("student-cv.pdf")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "أرسل الآن" }));
  await waitFor(() => expect(axios.post).toHaveBeenCalledWith(expect.stringContaining("/packages/package-1/send"),
    { subject: "طلب تدريب تعاوني", body: "رسالة خاصة للجهة" }, expect.any(Object)));
  expect(await screen.findByText("تم التقديم ✓")).toBeInTheDocument();
});

test("shows the connected Gmail identity without tokens and disconnects it", async () => {
  let connected = true;
  axios.get.mockImplementation((url) => {
    if (url.endsWith("/me")) return Promise.resolve({ data: { profile, packages: [], fields: {},
      pilot: { enabled: true, realSendEnabled: false, firstSendConfirmed: false, limits: { total: 5, daily: 5 } },
      emailIdentity: connected
        ? { provider: "gmail", connectionStatus: "connected", emailAddress: "student@gmail.com" }
        : { provider: "gmail", connectionStatus: "not_connected", emailAddress: "" } } });
    if (url.endsWith("/matches")) return Promise.resolve({ data: { matches: [] } });
    if (url.endsWith("/existing-resume")) return Promise.resolve({ data: { rewardResumeAvailable: false } });
    return Promise.reject(new Error("Unexpected API request"));
  });
  axios.delete.mockImplementation(() => {
    connected = false;
    return Promise.resolve({ data: { provider: "gmail", connectionStatus: "not_connected", emailAddress: "" } });
  });
  render(<AutoApplyPage />);
  expect(await screen.findByText("Gmail متصل ✓")).toBeInTheDocument();
  expect(screen.getByText("student@gmail.com")).toBeInTheDocument();
  expect(screen.queryByText(/token/i)).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "فصل الاتصال" }));
  await waitFor(() => expect(axios.delete).toHaveBeenCalledWith(expect.stringContaining("/email/gmail"), expect.any(Object)));
  expect(await screen.findByRole("button", { name: "ربط Gmail" })).toBeInTheDocument();
});

test("shows setup, verified match reasons, a base CV, and a review-first draft without sending", async () => {
  render(<AutoApplyPage />);
  expect(await screen.findByText(/الإرسال الحقيقي متوقف حاليًا/)).toBeInTheDocument();
  expect(screen.getByText("مجالات التدريب التي تهمك")).toBeInTheDocument();
  expect(screen.getByText(/السيرة المختارة: PDF مرفوع/)).toBeInTheDocument();
  expect(screen.getByText("مناسب لاختياراتك")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "مراجعة الرسالة" }));
  expect(screen.getByRole("dialog", { name: "مراجعة طلب التقديم" })).toBeInTheDocument();
  expect(screen.getByDisplayValue("رسالة خاصة للجهة")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "اعتماد الرسالة" }));
  await waitFor(() => expect(axios.patch).toHaveBeenCalledWith(expect.stringContaining("package-1"),
    expect.objectContaining({ action: "approve" }), expect.any(Object)));
  expect(axios.post).not.toHaveBeenCalled();
});

test("opens the existing email package for the selected verified supply", async () => {
  axios.post.mockResolvedValueOnce({ data: { package: packageItem } });
  render(<AutoApplyPage />);
  fireEvent.click(await screen.findByRole("button", { name: "راجع التقديم" }));
  expect(await screen.findByRole("dialog", { name: "مراجعة طلب التقديم" })).toBeInTheDocument();
  expect(axios.post).toHaveBeenLastCalledWith(expect.stringContaining("/packages/sync"),
    { supplyId: "supply-1" }, expect.any(Object));
});

test.each(["EXTERNAL_FORM", "COMPANY_PORTAL", "DARBAK_APPLICATION"])("%s uses a verified navigation without submitting", async (channelType) => {
  jest.clearAllMocks();
  const { get } = axios;
  const original = get.getMockImplementation();
  get.mockImplementation((url, ...rest) => url.endsWith("/matches")
    ? Promise.resolve({ data: { matches: [{ ...match, channelType }] } }) : original(url, ...rest));
  const url = channelType === "DARBAK_APPLICATION" ? "/apply/qa" : "https://company.example/apply";
  const popup = { location: { replace: jest.fn() }, close: jest.fn() };
  const open = jest.spyOn(window, "open").mockImplementation(() => popup);
  try {
    axios.post.mockResolvedValueOnce({ data: { url } });
    render(<AutoApplyPage />);
    fireEvent.click(await screen.findByRole("button", { name: "راجع التقديم" }));
    expect(axios.post).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "فتح التقديم" }));
    await waitFor(() => expect(popup.location.replace).toHaveBeenCalledWith(url));
    expect(axios.post).toHaveBeenCalledTimes(1);
    if (channelType === "DARBAK_APPLICATION") {
      expect(screen.queryByRole("button", { name: "تم التقديم" })).not.toBeInTheDocument();
    } else {
      fireEvent.click(await screen.findByRole("button", { name: "تم التقديم" }));
      await waitFor(() => expect(axios.post).toHaveBeenLastCalledWith(expect.stringContaining("/matches/supply-1/action"),
        { action: "track" }, expect.any(Object)));
    }
  } finally { open.mockRestore(); }
});

test("a signed-in student outside the pilot sees the public page only, with no Gmail or sending", async () => {
  const { MemoryRouter } = require("react-router-dom");
  axios.get.mockImplementation(() => Promise.reject({ response: { status: 404 } }));
  render(<MemoryRouter initialEntries={["/auto-apply"]}><AutoApplyPage /></MemoryRouter>);
  expect(await screen.findByRole("heading", { level: 1 })).toHaveTextContent("سلّمها لدربك");
  expect(screen.getByRole("button", { name: "اطلب الوصول المبكر" })).toBeInTheDocument();
  expect(screen.queryByText(/ربط Gmail/)).not.toBeInTheDocument();
  expect(screen.queryByText(/إرسال الطلب/)).not.toBeInTheDocument();
});

test("schedules an approved application for the best send time, shows credits, and can cancel", async () => {
  const approvedPackage = { ...packageItem, status: "approved" };
  let scheduled = false;
  axios.get.mockImplementation((url) => {
    if (url.endsWith("/me")) return Promise.resolve({ data: { profile, packages: [approvedPackage],
      fields: { "نظم المعلومات": ["تحليل البيانات"] },
      emailIdentity: { provider: "gmail", connectionStatus: "connected", emailAddress: "student@gmail.com" },
      pilot: { enabled: true, realSendEnabled: true, firstSendConfirmed: true, limits: { total: 5, daily: 5 } },
      credits: { source: "trial", label: "التجربة المجانية", limit: 3, used: scheduled ? 1 : 0, remaining: scheduled ? 2 : 3 },
      schedules: scheduled ? [{ packageId: "package-1", status: "scheduled", label: "الأحد 13 ديسمبر 9:12 ص", scheduledFor: "2026-12-13T06:12:00Z" }] : [],
      billing: { paymentsEnabled: false, trial: { sends: 3 }, plans: [] } } });
    if (url.endsWith("/matches")) return Promise.resolve({ data: { matches: [match] } });
    if (url.endsWith("/existing-resume")) return Promise.resolve({ data: { rewardResumeAvailable: false } });
    return Promise.reject(new Error("Unexpected API request"));
  });
  axios.post.mockImplementation((url) => {
    if (url.includes("/schedule")) { scheduled = true; return Promise.resolve({ data: { scheduled: {} } }); }
    return Promise.resolve({ data: {} });
  });
  axios.delete.mockImplementation(() => { scheduled = false; return Promise.resolve({ data: { cancelled: true } }); });
  render(<AutoApplyPage />);
  expect(await screen.findByText("رصيدك: 3 من 3 تقديم")).toBeInTheDocument();
  // Plans stay hidden while payments are closed.
  expect(screen.queryByText("ادفع على التقديمات اللي تنرسل فعلًا")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "مراجعة الرسالة" }));
  fireEvent.click(screen.getByRole("button", { name: "جدولة الإرسال في أفضل وقت" }));
  await waitFor(() => expect(axios.post).toHaveBeenCalledWith(expect.stringContaining("/packages/package-1/schedule"),
    { subject: "طلب تدريب تعاوني", body: "رسالة خاصة للجهة" }, expect.any(Object)));
  expect(await screen.findByText("رصيدك: 2 من 3 تقديم")).toBeInTheDocument();
  expect(screen.getAllByText(/الأحد 13 ديسمبر 9:12 ص/).length).toBeGreaterThan(0);
  fireEvent.click(screen.getByRole("button", { name: "إلغاء الجدولة" }));
  await waitFor(() => expect(axios.delete).toHaveBeenCalledWith(expect.stringContaining("/packages/package-1/schedule"), expect.any(Object)));
  expect(await screen.findByText("رصيدك: 3 من 3 تقديم")).toBeInTheDocument();
});

test("out of credits blocks scheduling and sending", async () => {
  const approvedPackage = { ...packageItem, status: "approved" };
  axios.get.mockImplementation((url) => {
    if (url.endsWith("/me")) return Promise.resolve({ data: { profile, packages: [approvedPackage], fields: {},
      emailIdentity: { provider: "gmail", connectionStatus: "connected", emailAddress: "student@gmail.com" },
      pilot: { enabled: true, realSendEnabled: true, firstSendConfirmed: true, limits: { total: 5, daily: 5 } },
      credits: { source: "trial", label: "التجربة المجانية", limit: 3, used: 3, remaining: 0 }, schedules: [] } });
    if (url.endsWith("/matches")) return Promise.resolve({ data: { matches: [] } });
    if (url.endsWith("/existing-resume")) return Promise.resolve({ data: { rewardResumeAvailable: false } });
    return Promise.reject(new Error("Unexpected API request"));
  });
  render(<AutoApplyPage />);
  fireEvent.click(await screen.findByRole("button", { name: "مراجعة الرسالة" }));
  expect(screen.getByRole("button", { name: "جدولة الإرسال في أفضل وقت" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "أرسل الآن" })).toBeDisabled();
});
