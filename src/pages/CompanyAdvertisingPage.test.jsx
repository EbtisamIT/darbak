import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import axios from "axios";
import CompanyAdvertisingPage from "./CompanyAdvertisingPage";
import CompanyAdvertisingAdmin from "../components/CompanyAdvertisingAdmin";

jest.mock("axios", () => ({ get: jest.fn(), post: jest.fn() }));

const packages = [
  { id: "opportunity_ad", name: "إعلان فرصة", amount: 19900, durationDays: 14, includes: ["نشر فرصة واحدة"] },
  { id: "featured_opportunity", name: "إعلان مميز", amount: 39900, durationDays: 30, featured: true, includes: ["شارة إعلان مميز"] },
  { id: "application_campaign", name: "حملة استقبال طلبات", amount: 79900, durationDays: 30, featured: true, campaign: true, includes: ["صفحة تقديم داخل دربك"] },
];

beforeEach(() => jest.clearAllMocks());

test("shows server packages and reviews external application details before payment", async () => {
  axios.get.mockResolvedValue({ data: { packages, trainingTypes: ["تدريب تعاوني"] } });
  render(<MemoryRouter initialEntries={["/for-companies"]}><CompanyAdvertisingPage /></MemoryRouter>);
  expect(screen.getByRole("heading", { name: "وصّل فرصتك للطلاب المناسبين" })).toBeInTheDocument();
  expect(await screen.findByRole("heading", { name: "حملة استقبال طلبات" })).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "اختيار إعلان فرصة" }));
  const fields = {
    "اسم الجهة": "شركة اختبار", "اسم مسؤول التواصل": "مسؤول الاختبار", "بريد العمل": "qa@example.com",
    "اسم الفرصة": "متدرب تحليل بيانات", "مدينة التدريب": "الرياض", "التخصصات": "علوم الحاسب",
    "آخر موعد للتقديم": "2099-12-30", "وصف الفرصة": "اختبار", "رابط التقديم الخارجي": "https://example.com/apply",
  };
  for (const [name, value] of Object.entries(fields)) fireEvent.change(screen.getByLabelText(name), { target: { value } });
  fireEvent.click(screen.getByRole("button", { name: "مراجعة الطلب" }));
  expect(await screen.findByRole("heading", { name: "مراجعة الطلب" })).toBeInTheDocument();
  expect(screen.getByText("https://example.com/apply")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "المتابعة للدفع عبر ميسر" })).toBeEnabled();
  expect(axios.post).not.toHaveBeenCalled();
});

test("receipt uses server status and shows review after confirmed payment", async () => {
  axios.get.mockResolvedValue({ data: { order: {
    orderNumber: "ABC123", package: "إعلان فرصة", amount: 19900, company: "جهة اختبار", opportunity: "فرصة تدريب",
    paymentStatus: "PAID", orderStatus: "PAID_PENDING_REVIEW",
  } } });
  render(<MemoryRouter initialEntries={["/for-companies/order#test-token"]}><CompanyAdvertisingPage /></MemoryRouter>);
  expect(await screen.findByRole("heading", { name: "تم استلام طلب الإعلان بنجاح" })).toBeInTheDocument();
  expect(screen.getByText("مدفوع — يحتاج مراجعة")).toBeInTheDocument();
  expect(screen.getByText("ABC123")).toBeInTheDocument();
  expect(axios.get).toHaveBeenCalledWith(expect.stringContaining("/orders/test-token"), expect.any(Object));
});

test("admin review requires the company check before activation", async () => {
  axios.get.mockResolvedValue({ data: { data: [{
    _id: "ad1", company: { name: "جهة اختبار" }, contact: { name: "المسؤول", workEmail: "qa@example.com" },
    packageSnapshot: { name: "إعلان فرصة" }, amount: 19900, paymentStatus: "PAID",
    orderStatus: "PAID_PENDING_REVIEW", opportunityDraft: { title: "فرصة تدريب", majors: ["نظم المعلومات"] },
  }] } });
  axios.post.mockResolvedValue({ data: { orderStatus: "ACTIVE" } });
  render(<CompanyAdvertisingAdmin password="fixture" />);
  const activate = await screen.findByRole("button", { name: "اعتماد وتفعيل", hidden: true });
  expect(activate).toBeDisabled();
  fireEvent.click(screen.getByText("جهة اختبار", { selector: "strong" }).closest("summary"));
  fireEvent.click(screen.getByLabelText("تحققت من صفة ممثل الجهة"));
  fireEvent.click(activate);
  expect(axios.post).toHaveBeenCalledWith(expect.stringContaining("/ad1/action"),
    { action: "activate", companySlug: "", companyVerified: true }, { headers: { "x-admin-password": "fixture" } });
  await screen.findByRole("button", { name: "اعتماد وتفعيل" });
});
