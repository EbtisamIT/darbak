import React from "react";
import { render, screen, within } from "@testing-library/react";
import OpportunityDetailSections, { OpportunityMajors, splitLegacyNote } from "./OpportunityDetailSections";

test("shows requirements, duration and benefits as separate sections", () => {
  render(<OpportunityDetailSections opportunity={{
    note: "يعمل المتدرب مع فريق المالية.",
    requirements: ["طالب في الفصل الأخير", "معدل لا يقل عن 3.5 من 5"],
    benefits: ["مكافأة شهرية"],
    duration: "6 أشهر",
  }} />);
  const conditions = screen.getByRole("heading", { name: "شروط التقديم" }).closest("section");
  expect(within(conditions).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["طالب في الفصل الأخير", "معدل لا يقل عن 3.5 من 5"]);
  expect(screen.getByRole("heading", { name: "عن الفرصة" })).toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "مدة التدريب" })).toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "مزايا التدريب" })).toBeInTheDocument();
});

test("an older note typed as a list becomes a list, a plain note stays as written", () => {
  expect(splitLegacyNote("الشروط:\n- سعودي الجنسية\n2) خطاب من الجامعة")).toEqual({ intro: "الشروط:", points: ["سعودي الجنسية", "خطاب من الجامعة"] });
  const { unmount } = render(<OpportunityDetailSections opportunity={{ note: "التقديم عبر الموقع فقط." }} />);
  expect(screen.getByRole("heading", { name: "شروط التقديم ومعلومات الفرصة" })).toBeInTheDocument();
  expect(screen.getByText("التقديم عبر الموقع فقط.")).toBeInTheDocument();
  expect(screen.queryByRole("list")).not.toBeInTheDocument();
  unmount();
  render(<OpportunityDetailSections opportunity={{}} blurred />);
  expect(screen.getByText(/يرجى التحقق من شروط الجهة/)).toHaveClass("is-premium-preview-blurred");
});

test("lists every major, or says the opportunity is open to all", () => {
  const { rerender } = render(<OpportunityMajors opportunity={{ specialties: ["محاسبة", "مالية", "نظم معلومات"], majorCategories: ["إدارة"] }} />);
  expect(screen.getAllByRole("listitem").map((li) => li.textContent)).toEqual(["محاسبة", "مالية", "نظم معلومات"]);
  rerender(<OpportunityMajors opportunity={{ specialties: [] }} />);
  expect(screen.getByText("جميع التخصصات")).toBeInTheDocument();
});
