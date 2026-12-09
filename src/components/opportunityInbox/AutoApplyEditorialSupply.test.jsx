import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import axios from "axios";
import AutoApplyEditorialSupply from "./AutoApplyEditorialSupply";
jest.mock("axios", () => ({ get: jest.fn(), post: jest.fn() }));

test("previews without imports and requires explicit confirmation for one email", async () => {
  axios.get.mockResolvedValue({ data: {
    token: "preview", planned: 1, counts: { published: 1, openTraining: 1, expiredClosed: 0, email: 1 },
    inventory: { eligible: 0 }, provenance: [], queue: [{ _id: "qa", contentHash: "pending", companyName: "اختبار",
      opportunityTitle: "تدريب تعاوني", sourceUrl: "https://example.org/coop", destinationEmail: "coop@example.org" }],
  } });
  axios.post.mockResolvedValue({ data: { approved: true } });
  render(<AutoApplyEditorialSupply password="qa" />);
  fireEvent.click(screen.getByRole("button", { name: "معاينة فرص دربك المنشورة" }));
  fireEvent.click(await screen.findByText("قنوات البريد التي تحتاج مراجعة (1)"));
  const approve = screen.getByRole("button", { name: "اعتماد كقناة تقديم" });
  expect(approve).toBeDisabled();
  expect(axios.post).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.click(approve);
  await waitFor(() => expect(axios.post).toHaveBeenCalledWith(expect.stringContaining("/qa/approve-email"),
    { confirmed: true, contentHash: "pending" }, { headers: { "x-admin-password": "qa" } }));
});
