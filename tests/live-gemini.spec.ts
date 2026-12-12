import { test, expect } from "@playwright/test";

// Fully live proof: REAL PDFs -> pdf.js render -> enhance -> POST /api/scan-results
// with the real GEMINI_API_KEY (gemini-3.8-flash) -> Neon -> results table ->
// real source photo -> CGPA auto-fill -> refresh persistence.
// No route interception anywhere in this spec.

const reg = "20241434122";
const name = "Chinedu Okoro";
const pdfDir = "C:\\Users\\HP\\Desktop\\Project 0\\ResultChecker\\test-results";

test.setTimeout(600_000);

test("live Gemini E2E: upload PDFs, real extraction, source photo, CGPA, refresh", async ({ page, request }) => {
  await request.post("/api/auth/register", { data: { fullName: name, registrationNumber: reg } }).catch(() => null);
  await page.context().clearCookies();
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await expect(page.getByRole("dialog")).toBeVisible({ timeout: 15_000 });

  await page.locator('input[autocomplete="name"]').fill(name);
  await page.locator('input[autocomplete="username"]').fill(reg);
  await Promise.all([
    page.waitForResponse(r => r.url().includes("/api/auth/")),
    page.getByRole("button", { name: "Continue" }).click(),
  ]);
  await expect(page.getByRole("dialog")).toBeHidden({ timeout: 20_000 });
  await page.screenshot({ path: "test-results/live-01-workspace.png", fullPage: true });

  // The real test PDFs (sheet 1 = this student's 6 courses; sheet 2 = another student).
  await page.locator('input[type="file"]').setInputFiles([
    `${pdfDir}\\result-sheet-1.pdf`,
    `${pdfDir}\\result-sheet-2.pdf`,
  ]);
  await expect(page.getByText(/2 selected|2 may need review/)).toBeVisible({ timeout: 60_000 });
  await page.screenshot({ path: "test-results/live-02-pdfs-selected.png", fullPage: true });

  // Real scan: wait for the actual outcome toast (Gemini latency can exceed a minute).
  await page.getByRole("button", { name: "Start scanning" }).click();
  await expect(page.getByText(/Scan complete|Scan stopped/)).toBeVisible({ timeout: 480_000 });
  await expect(page.getByText("Scan complete")).toBeVisible({ timeout: 5_000 });

  // Auto-switched to Results with the freshly extracted rows.
  await expect(page.getByRole("heading", { name: "Extracted results" })).toBeVisible();
  await expect(page.locator(".table-shell tbody tr")).toHaveCount(6, { timeout: 30_000 });
  await expect(page.locator(".status-badge.verified").first()).toBeVisible();
  await page.screenshot({ path: "test-results/live-03-live-results.png", fullPage: true });

  // Real uploaded page (rendered from the PDF) in the source-photo modal.
  await page.getByRole("button", { name: "View photo" }).first().click();
  const photo = page.locator(".source-photo");
  await expect(photo).toBeVisible({ timeout: 15_000 });
  const info = await photo.evaluate((el) => {
    const img = el as HTMLImageElement;
    return { isData: img.src.startsWith("data:image/"), width: img.naturalWidth, height: img.naturalHeight };
  });
  expect(info.isData).toBeTruthy();
  expect(info.width).toBeGreaterThan(100);
  expect(info.height).toBeGreaterThan(100);
  await page.screenshot({ path: "test-results/live-04-source-photo.png", fullPage: true });
  await page.keyboard.press("Escape");
  await expect(photo).toBeHidden({ timeout: 10_000 });

  // CGPA auto-filled from the live extraction: units 17, points 67.00 -> 3.94 (5.0 scale).
  await page.getByRole("button", { name: "CGPA" }).first().click();
  await expect(page.locator(".cgpa-table-shell tbody tr")).toHaveCount(6);
  await expect(page.locator(".cgpa-summary")).toContainText("3.94");
  await expect(page.locator(".summary-metrics")).toContainText("17");
  await page.screenshot({ path: "test-results/live-05-cgpa.png", fullPage: true });

  // The live batch persisted to Neon: after a full refresh the same 6 rows are restored.
  await page.reload();
  await page.getByRole("button", { name: "Results" }).first().click();
  await expect(page.locator(".table-shell tbody tr")).toHaveCount(6, { timeout: 30_000 });
  await page.screenshot({ path: "test-results/live-06-after-refresh.png", fullPage: true });
});