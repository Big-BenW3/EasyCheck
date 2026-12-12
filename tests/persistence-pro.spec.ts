import { test, expect } from "@playwright/test";

// Real-Neon proof: the seeded scan for this student loads from Postgres on mount,
// the extracted-results table + auto-populated CGPA render, and both survive a refresh.
// (Seeded rows come from test-results/test-data.csv; Gemini key is currently suspended,
//  so results are seeded directly to exercise the storage + retrieval + UI path.)

const reg = "20241434122";
const name = "Chinedu Okoro";

test.setTimeout(120_000);

test("real Neon persistence: saved scan, results table, CGPA auto-fill, refresh-safe", async ({ page }) => {
  await page.context().clearCookies();
  await page.goto("/");
  await page.evaluate(() => localStorage.clear());
  await expect(page.getByRole("dialog")).toBeVisible({ timeout: 15_000 });
  await page.screenshot({ path: "test-results/persist-01-auth.png", fullPage: true });

  await page.locator('input[autocomplete="name"]').fill(name);
  await page.locator('input[autocomplete="username"]').fill(reg);
  await Promise.all([
    page.waitForResponse(r => r.url().includes("/api/auth/")),
    page.getByRole("button", { name: "Continue" }).click(),
  ]);
  await expect(page.getByRole("dialog")).toBeHidden({ timeout: 15_000 });

  // Persisted matches load from Neon on mount.
  await page.getByRole("button", { name: "Results" }).first().click();
  await expect(page.locator(".table-shell tbody tr")).toHaveCount(6, { timeout: 15_000 });
  await expect(page.getByText("PHY101", { exact: false }).first()).toBeVisible();
  await expect(page.locator(".status-badge.verified").first()).toBeVisible();
  await page.screenshot({ path: "test-results/persist-02-results.png", fullPage: true });

  // CGPA auto-filled from extracted courses: units 3+3+3+3+2+3 = 17,
  // points (5.0 scale) 15+15+12+9+10+6 = 67 -> CGPA 3.94.
  await page.getByRole("button", { name: "CGPA" }).first().click();
  await expect(page.locator(".cgpa-summary")).toContainText("3.94");
  await expect(page.locator(".summary-metrics")).toContainText("17");
  await expect(page.locator(".cgpa-table-shell tbody tr")).toHaveCount(6);
  await page.screenshot({ path: "test-results/persist-03-cgpa.png", fullPage: true });

  // Everything is restored from Neon after a full refresh.
  await page.reload();
  await page.getByRole("button", { name: "Results" }).first().click();
  await expect(page.locator(".table-shell tbody tr")).toHaveCount(6, { timeout: 15_000 });
  await page.screenshot({ path: "test-results/persist-04-after-refresh.png", fullPage: true });

  await page.getByRole("button", { name: "CGPA" }).first().click();
  await expect(page.locator(".cgpa-summary")).toContainText("3.94");
  await page.screenshot({ path: "test-results/persist-05-after-refresh-cgpa.png", fullPage: true });
});