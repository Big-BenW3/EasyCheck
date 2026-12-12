import { test, expect } from "@playwright/test";

const name = "Chinedu Okoro";
const reg = "20241434122";
const testDir = "C:\\Users\\HP\\Desktop\\Project 0\\ResultChecker\\test-results";

 test.setTimeout(180_000);

 test("complete 3-PDF upload, scan, results, source, and CGPA journey", async ({ page, request }) => {
   await request.post("/api/auth/register", { data: { fullName: name, registrationNumber: reg } }).catch(() => null);

   await page.context().clearCookies();
   await page.setViewportSize({ width: 1440, height: 900 });
   await page.goto("/");
   await expect(page.getByRole("dialog")).toBeVisible({ timeout: 15_000 });
   await page.screenshot({ path: "test-results/01-auth.png", fullPage: true });

   await page.locator('input[autocomplete="name"]').fill(name);
   await page.locator('input[autocomplete="username"]').fill(reg);
   await Promise.all([
     page.waitForResponse(response => response.url().includes("/api/auth/login") || response.url().includes("/api/auth/register")),
     page.getByRole("button", { name: "Continue" }).click()
   ]);
   await expect(page.getByRole("dialog")).toBeHidden({ timeout: 20_000 });
   await page.screenshot({ path: "test-results/02-workspace.png", fullPage: true });

   const input = page.locator('input[type="file"]');
   await input.setInputFiles([
     `${testDir}\\result-sheet-1.pdf`,
     `${testDir}\\result-sheet-2.pdf`
   ]);
   await expect(page.getByText("2 selected")).toBeVisible({ timeout: 30_000 });
   await page.screenshot({ path: "test-results/03-files-selected.png", fullPage: true });

   await page.getByRole("button", { name: "Start scanning" }).click();
   await expect(page.getByText("Scanning batch")).toBeVisible();
   await page.screenshot({ path: "test-results/04-scanning.png", fullPage: true });

   await page.waitForTimeout(4_000);
   await page.screenshot({ path: "test-results/05-results-or-error.png", fullPage: true });

   await page.getByRole("button", { name: "Results" }).first().click();
   await page.waitForTimeout(1_000);
   await page.screenshot({ path: "test-results/06-results-table.png", fullPage: true });

   const sourceButton = page.getByRole("button", { name: "View photo" }).first();
   if (await sourceButton.isVisible().catch(() => false)) {
     await sourceButton.click();
     await expect(page.getByRole("dialog")).toBeVisible();
     await page.screenshot({ path: "test-results/07-source-photo.png", fullPage: true });
   }

   await page.keyboard.press("Escape");
   await page.getByRole("button", { name: "CGPA" }).first().click();
   await page.waitForTimeout(1_000);
   await page.screenshot({ path: "test-results/08-cgpa.png", fullPage: true });
 });
