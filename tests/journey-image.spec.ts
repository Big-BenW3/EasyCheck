import { test, expect } from "@playwright/test";

const name = "Chinedu Okoro";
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

  await page.getByRole("button", { name: "Start scanning" }).click();
  await expect(page.getByText("Scanning batch")).toBeVisible();
  await page.screenshot({ path: "test-results/proof-04-scanning.png", fullPage: true });

  await page.waitForTimeout(4_000);
  await page.screenshot({ path: "test-results/proof-05-progress.png", fullPage: true });

  await page.getByRole("button", { name: "Results" }).first().click();
  await page.waitForTimeout(500);
  await page.screenshot({ path: "test-results/proof-06-results.png", fullPage: true });

  await page.getByRole("button", { name: "CGPA" }).first().click();
  await page.waitForTimeout(500);
  await page.screenshot({ path: "test-results/proof-07-cgpa.png", fullPage: true });
});
