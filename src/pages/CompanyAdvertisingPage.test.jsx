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

const launchPackages = packages.map((plan, index) => {
  const finalAmount = [14900, 29900, 59900][index];
  return { ...plan, amount: finalAmount, baseAmount: plan.amount, finalAmount,
    discountAmount: plan.amount - finalAmount, offerCode: "launch_offer" };
});

test("regular catalog hides the launch banner and crossed-out prices", async () => {
  axios.get.mockResolvedValue({ data: { packages, launchOfferEnabled: false } });
  const { container } = render(<MemoryRouter initialEntries={["/for-companies"]}><CompanyAdvertisingPage /></MemoryRouter>);
  expect(await screen.findByRole("heading", { name: "إعلان فرصة" })).toBeInTheDocument();
  expect(screen.queryByText("عرض الإطلاق ✨")).not.toBeInTheDocument();
  expect(container.querySelector("del")).toBeNull();
});

test("shows server packages and reviews external application details before payment", async () => {
  axios.get.mockResolvedValue({ data: { packages: launchPackages, launchOfferEnabled: true, trainingTypes: ["تدريب تعاوني"] } });
  render(<MemoryRouter initialEntries={["/for-companies"]}><CompanyAdvertisingPage /></MemoryRouter>);
  expect(screen.getByRole("heading", { name: "وصّل فرصتك للطلاب المناسبين" })).toBeInTheDocument();
  expect(await screen.findByRole("heading", { name: "حملة استقبال طلبات" })).toBeInTheDocument();
  expect(screen.getByText("عرض الإطلاق ✨")).toBeInTheDocument();
  expect(document.querySelectorAll(".advertising-price del")).toHaveLength(3);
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
  expect(screen.getByText("السعر الأساسي")).toBeInTheDocument();
  expect(screen.getByText("خصم الإطلاق")).toBeInTheDocument();
  expect(screen.getByText("الإجمالي").nextSibling).toHaveTextContent("١٤٩ ريال");
  expect(screen.getByRole("button", { name: "المتابعة للدفع عبر ميسر" })).toBeEnabled();
  expect(axios.post).not.toHaveBeenCalled();
});

test("receipt uses server status and shows review after confirmed payment", async () => {
  axios.get.mockResolvedValue({ data: { order: {
    orderNumber: "ABC123", package: "إعلان فرصة", amount: 14900, baseAmount: 19900, finalAmount: 14900, discountAmount: 5000, offerCode: "launch_offer", company: "جهة اختبار", opportunity: "فرصة تدريب",
    paymentStatus: "PAID", orderStatus: "PAID_PENDING_REVIEW",
  } } });
  render(<MemoryRouter initialEntries={["/for-companies/order#test-token"]}><CompanyAdvertisingPage /></MemoryRouter>);
  expect(await screen.findByRole("heading", { name: "تم استلام طلب الإعلان بنجاح" })).toBeInTheDocument();
  expect(screen.getByText("مدفوع — يحتاج مراجعة")).toBeInTheDocument();
  expect(screen.getByText("ABC123")).toBeInTheDocument();
  expect(screen.getByText("الإجمالي").nextSibling).toHaveTextContent("١٤٩ ريال");
  expect(axios.get).toHaveBeenCalledWith(expect.stringContaining("/orders/test-token"), expect.any(Object));
});

test("admin review requires the company check before activation", async () => {
  axios.get.mockResolvedValue({ data: { data: [{
    _id: "ad1", company: { name: "جهة اختبار" }, contact: { name: "المسؤول", workEmail: "qa@example.com" },
    packageSnapshot: { name: "إعلان فرصة" }, amount: 14900, baseAmount: 19900, finalAmount: 14900,
    discountAmount: 5000, offerCode: "launch_offer", paymentStatus: "PAID",
    orderStatus: "PAID_PENDING_REVIEW", opportunityDraft: { title: "فرصة تدريب", majors: ["نظم المعلومات"] },
  }] } });
  axios.post.mockResolvedValue({ data: { orderStatus: "ACTIVE" } });
  render(<CompanyAdvertisingAdmin password="fixture" />);
  const activate = await screen.findByRole("button", { name: "اعتماد ونشر", hidden: true });
  expect(activate).toBeDisabled();
  fireEvent.click(screen.getByText("جهة اختبار", { selector: "strong" }).closest("summary"));
  expect(screen.getByText("التسعير").nextSibling).toHaveTextContent("عرض الإطلاق");
  expect(screen.getByText("الإجمالي").nextSibling).toHaveTextContent("149 ريال");
  fireEvent.click(screen.getByLabelText("تحققت من صفة ممثل الجهة"));
  fireEvent.click(activate);
  expect(axios.post).toHaveBeenCalledWith(expect.stringContaining("/ad1/action"),
    { action: "activate", companySlug: "", companyVerified: true }, { headers: { "x-admin-password": "fixture" } });
  await screen.findByRole("button", { name: "اعتماد ونشر" });
});
