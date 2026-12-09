import React from "react";
import { render, screen } from "@testing-library/react";
import axios from "axios";
import CompanyApplyPage from "./CompanyApplyPage";

jest.mock("axios", () => ({
  __esModule: true,
  default: { get: jest.fn(), post: jest.fn() },
}));
jest.mock("react-router-dom", () => ({
  useParams: () => ({ companySlug: "test-program" }),
  Link: ({ children, ...props }) => <a {...props}>{children}</a>,
}));
jest.mock("../utils/analytics", () => ({ trackEvent: jest.fn() }));
jest.mock("../utils/premiumAccess", () => ({ getAccessHeaders: () => ({}) }));

beforeEach(() => {
  jest.clearAllMocks();
  axios.get.mockResolvedValue({
    data: {
      campaign: {
        slug: "test-program",
        companySlug: "test-company",
        organizationName: "شركة اختبار",
        opportunityTitle: "برنامج التدريب التعاوني",
        isOpen: true,
        specialties: [],
        cities: [],
        customQuestions: [],
      },
      snapshot: {},
    },
  });
});

test("shows an optional PDF training letter without changing the required CV", async () => {
  const { container } = render(<CompanyApplyPage />);

  expect(await screen.findByRole("heading", { name: "قدّم على البرنامج" })).toBeInTheDocument();
  const fileInputs = Array.from(container.querySelectorAll('input[type="file"]'));
  expect(fileInputs).toHaveLength(2);
  expect(fileInputs[0]).toBeRequired();
  expect(fileInputs[1]).not.toBeRequired();
  expect(fileInputs[1]).toHaveAttribute("accept", "application/pdf,.pdf");
  expect(screen.getByText("اختياري — PDF بحد أقصى 10MB")).toBeInTheDocument();
});

test("program page shows a branded hero and only sections that have data", async () => {
  render(<CompanyApplyPage />);
  expect(await screen.findByRole("heading", { level: 1, name: "شركة اختبار" })).toBeInTheDocument();
  expect(screen.getByText("برنامج التدريب التعاوني", { selector: ".company-apply-program-title" })).toBeInTheDocument();
  expect(screen.getByText("التقديم مفتوح", { selector: "li" })).toBeInTheDocument();
  expect(screen.queryByRole("heading", { name: "المتطلبات" })).not.toBeInTheDocument();
  expect(screen.queryByRole("heading", { name: "التخصصات المستهدفة" })).not.toBeInTheDocument();
  expect(screen.queryByRole("heading", { name: "عن البرنامج" })).not.toBeInTheDocument();
  expect(screen.getAllByRole("link", { name: "قدّم الآن" }).length).toBeGreaterThan(0);
  expect(document.querySelector("main")).toHaveAttribute("dir", "rtl");
});

test("program details, majors and requirements render from real campaign data", async () => {
  axios.get.mockResolvedValue({
    data: {
      campaign: {
        slug: "rakeez",
        organizationName: "ركيز",
        organizationLogoUrl: "https://example.com/logo.png",
        opportunityTitle: "برنامج التدريب التعاوني 2026",
        programType: "تدريب تعاوني",
        description: "برنامج تدريبي لطلاب الجامعات.",
        requirements: "- طالب جامعي\n- معدل 3.5 فأعلى",
        isOpen: true,
        applicationDeadline: "2026-12-30T00:00:00Z",
        specialties: ["المحاسبة", "التقنية"],
        majorCategories: ["التقنية"],
        cities: ["الرياض"],
        customQuestions: [],
      },
      snapshot: {},
    },
  });
  render(<CompanyApplyPage />);
  expect(await screen.findByRole("img", { name: "شعار ركيز" })).toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "عن البرنامج" })).toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "تفاصيل البرنامج" })).toBeInTheDocument();
  expect(screen.getByText("طالب جامعي")).toBeInTheDocument();
  expect(screen.getByText("معدل 3.5 فأعلى")).toBeInTheDocument();
  expect(screen.getAllByText("التقنية", { selector: ".company-apply-tags li" })).toHaveLength(1);
  expect(screen.queryByText(/راتب|مكافأة|مقاعد/)).not.toBeInTheDocument();
});

test("closed programs show the closed state without the apply action", async () => {
  axios.get.mockResolvedValue({
    data: {
      campaign: { slug: "x", organizationName: "جهة", opportunityTitle: "برنامج", isOpen: false, cities: [], specialties: [], customQuestions: [] },
      snapshot: {},
    },
  });
  render(<CompanyApplyPage />);
  expect(await screen.findByRole("heading", { name: "التقديم على هذا البرنامج مغلق حاليًا" })).toBeInTheDocument();
  expect(screen.queryByRole("link", { name: "قدّم الآن" })).not.toBeInTheDocument();
});
