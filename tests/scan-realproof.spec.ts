import { test, expect } from "@playwright/test";

// UI/pipeline proof for the parts that do NOT need a live model:
//  - the REAL uploaded photo renders in the source-photo modal (no more mock preview)
//  - the results table + CGPA auto-fill from a scan
// Only the AI boundary is intercepted: POST queues a batch (202) and the
// poll endpoint reports it completed, so results attach to the actual uploads.

const reg = "20241434122";
const name = "Benedict";
const testDir = "C:\\Users\\HP\\Desktop\\Project 0\\ResultChecker\\test-results\\pdf-previews";

test.setTimeout(120_000);

test("real source photo renders and CGPA auto-fills from scan (AI boundary mocked)", async ({ page, request }) => {
  await request.post("/api/auth/register", { data: { fullName: name, registrationNumber: reg } }).catch(() => null);
  await page.context().clearCookies();
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await expect(page.getByRole("dialog")).toBeVisible({ timeout: 15_000 });

  // Intercept only the AI boundary: instant 202 queue + completed poll.
  const fakeMatches = [
    { subject_or_course: "PHY101 Mechanics and Properties of Matter", credit_unit: 3, matched_reg_no: reg, ca_score: 29, exam_score: 58, total_score: 87, grade: "A", image_clarity: "clear", is_math_valid: true, audit_note: "Verified", image_index: 0 },
    { subject_or_course: "GST111 Communication in English", credit_unit: 2, matched_reg_no: reg, ca_score: 23, exam_score: 48, total_score: 71, grade: "A", image_clarity: "clear", is_math_valid: true, audit_note: "Verified", image_index: 1 }
  ];
  await page.route("**/api/scan-results**", async (route) => {
    if (route.request().method() === "POST") {
      await route.fulfill({
        status: 202,
        contentType: "application/json",
        body: JSON.stringify({ batchId: "test-batch-1", status: "processing" })
      });
    } else if (route.request().url().includes("batchId=")) {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ batchId: "test-batch-1", status: "completed", error: null, matches: fakeMatches })
      });
    } else {
      await route.fallback();
    }
  });

  await page.locator('input[autocomplete="name"]').fill(name);
  await page.locator('input[autocomplete="username"]').fill(reg);
  await Promise.all([
    page.waitForResponse(r => r.url().includes("/api/auth/")),
    page.getByRole("button", { name: "Continue" }).click(),
  ]);
  await expect(page.getByRole("dialog")).toBeHidden({ timeout: 15_000 });

  await page.locator('input[type="file"]').setInputFiles([`${testDir}\\result-sheet-1-page-1.png`, `${testDir}\\result-sheet-2-page-1.png`]);
  await expect(page.getByText(/2 selected|2 may need review/)).toBeVisible({ timeout: 30_000 });
  await page.screenshot({ path: "test-results/realsrc-01-uploaded.png", fullPage: true });

  await page.getByRole("button", { name: "Start scanning" }).click();
  await page.getByRole("button", { name: "Results" }).first().click();
  await expect(page.locator(".table-shell tbody tr")).toHaveCount(2, { timeout: 20_000 });
  await page.screenshot({ path: "test-results/realsrc-02-results.png", fullPage: true });

  // REAL uploaded photo in the source modal (an actual <img> with decoded pixels).
  await page.getByRole("button", { name: "View photo" }).first().click();
  const photo = page.locator(".source-photo");
  await expect(photo).toBeVisible({ timeout: 10_000 });
  const info = await photo.evaluate((el) => {
    const img = el as HTMLImageElement;
    return { isData: img.src.startsWith("data:image/"), width: img.naturalWidth, height: img.naturalHeight };
  });
  expect(info.isData).toBeTruthy();
  expect(info.width).toBeGreaterThan(100);
  expect(info.height).toBeGreaterThan(100);
  await page.screenshot({ path: "test-results/realsrc-03-source-photo.png", fullPage: true });
  await page.getByRole("button", { name: "Close" }).click();

  // CGPA auto-fills: A(5)*3 + A(5)*2 = 25 points / 5 units = 5.00
  await page.getByRole("button", { name: "CGPA" }).first().click();
  await expect(page.locator(".cgpa-table-shell tbody tr")).toHaveCount(2);
  await expect(page.locator(".summary-metrics")).toContainText("5");
  await expect(page.locator(".cgpa-summary")).toContainText("5.00");
  await page.screenshot({ path: "test-results/realsrc-04-cgpa.png", fullPage: true });
});