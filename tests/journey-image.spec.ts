import { test, expect } from "@playwright/test";

const name = "Benedict";
const reg = "20241434122";
const testDir = "C:\\Users\\HP\\Desktop\\Project 0\\ResultChecker\\test-results\\pdf-previews";

test.setTimeout(180_000);

test("upload PNG sheets and capture user journey", async ({ page, request }) => {
  await request.post("/api/auth/register", { data: { fullName: name, registrationNumber: reg } }).catch(() => null);
  await page.context().clearCookies();
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await expect(page.getByRole("dialog")).toBeVisible({ timeout: 15_000 });
  await page.screenshot({ path: "test-results/proof-01-auth.png", fullPage: true });

  await page.locator('input[autocomplete="name"]').fill(name);
  await page.locator('input[autocomplete="username"]').fill(reg);
  await Promise.all([
    page.waitForResponse(response => response.url().includes("/api/auth/login") || response.url().includes("/api/auth/register")),
    page.getByRole("button", { name: "Continue" }).click()
  ]);
  await expect(page.getByRole("dialog")).toBeHidden({ timeout: 20_000 });
  await page.screenshot({ path: "test-results/proof-02-workspace.png", fullPage: true });

  await page.locator('input[type="file"]').setInputFiles([
    `${testDir}\\result-sheet-1-page-1.png`,
    `${testDir}\\result-sheet-2-page-1.png`
  ]);
  await expect(page.getByText(/2 selected|2 may need review/)).toBeVisible({ timeout: 30_000 });
  await page.screenshot({ path: "test-results/proof-03-selected.png", fullPage: true });

  // Mocked AI boundary: instant 202 queue + completed poll (screenshots only).
  const fakeMatches = [
    { subject_or_course: "PHY101 Mechanics and Properties of Matter", credit_unit: 3, matched_reg_no: reg, ca_score: 29, exam_score: 58, total_score: 87, grade: "A", image_clarity: "clear", is_math_valid: true, audit_note: "Verified", image_index: 0 },
    { subject_or_course: "GST111 Communication in English", credit_unit: 2, matched_reg_no: reg, ca_score: 23, exam_score: 48, total_score: 71, grade: "A", image_clarity: "clear", is_math_valid: true, audit_note: "Verified", image_index: 1 }
  ];
  await page.route("**/api/scan-results**", async (route) => {
    if (route.request().method() === "POST") {
      await route.fulfill({ status: 202, contentType: "application/json", body: JSON.stringify({ batchId: "journey-img-1", status: "processing" }) });
    } else if (route.request().url().includes("batchId=")) {
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ batchId: "journey-img-1", status: "completed", error: null, matches: fakeMatches }) });
    } else {
      await route.fallback();
    }
  });

  await page.getByRole("button", { name: "Start scanning" }).click();
  await expect(page.getByText(/Submitting batches|Scanning batches|Waiting on model/)).toBeVisible();
  await page.screenshot({ path: "test-results/proof-04-scanning.png", fullPage: true });

  await expect(page.getByText("Scan complete")).toBeVisible({ timeout: 60_000 });
  await page.screenshot({ path: "test-results/proof-05-progress.png", fullPage: true });

  await page.getByRole("button", { name: "Results" }).first().click();
  await page.waitForTimeout(500);
  await page.screenshot({ path: "test-results/proof-06-results.png", fullPage: true });

  await page.getByRole("button", { name: "CGPA" }).first().click();
  await page.waitForTimeout(500);
  await page.screenshot({ path: "test-results/proof-07-cgpa.png", fullPage: true });
});
