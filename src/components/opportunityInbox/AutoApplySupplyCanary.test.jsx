import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import axios from "axios";
import AutoApplySupplyCanary from "./AutoApplySupplyCanary";

jest.mock("axios", () => ({ get: jest.fn(), post: jest.fn() }));

test("reads the legacy count and provenance before accepting an explicit bootstrap action", async () => {
  axios.get.mockImplementation((url) => Promise.resolve({ data: url.endsWith("/bootstrap") ? {
    token: "preview-token", legacy: { targeted: 2, general: 3, other: 10 },
    decisions: { VERIFIED: 1, LIKELY: 0, NEEDS_REVIEW: 2, REJECTED: 1, EXPIRED: 1 },
    pendingImports: 3, awaitingRecheck: 7,
    provenance: [{ company: "جهة اختبار", channelType: "EMAIL", verificationStatus: "LIKELY",
      source: "https://example.org/training", evidence: "دليل القناة", imported: true }],
  } : { readiness: {}, runs: [] } }));
  axios.post.mockResolvedValue({ data: { changes: { created: 3 }, inventory: { eligible: 1 } } });
  render(<AutoApplySupplyCanary password="test-only" />);
  fireEvent.click(screen.getByRole("button", { name: "اختبار توريد Auto Apply", exact: true }));
  fireEvent.click(await screen.findByRole("button", { name: "معاينة التوريد الموثّق سابقًا" }));
  expect(await screen.findByText(/موثّق محدد: 2 · موثّق عام: 3/)).toBeInTheDocument();
  expect(screen.getByText("استيراد توثيق سابق")).toBeInTheDocument();
  expect(axios.post).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "استيراد وإعادة تحقق التوريد السابق" }));
  await waitFor(() => expect(axios.post).toHaveBeenCalledWith(expect.stringContaining("/bootstrap"),
    { token: "preview-token" }, { headers: { "x-admin-password": "test-only" } }));
  expect(await screen.findByLabelText("نتيجة استيراد التوريد")).toHaveTextContent('"eligible": 1');
});
