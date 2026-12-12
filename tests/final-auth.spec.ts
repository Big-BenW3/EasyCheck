import { test, expect } from "@playwright/test";

const reg = "20241434122";
const name = "Chinedu Okoro";

test.setTimeout(120_000);

test.beforeEach(async ({ page }) => {
  await page.context().clearCookies();
  await page.goto("/");
  await page.evaluate(() => localStorage.clear());
});

test("Neon account, validation, session reload, logout", async ({ page, request }) => {
  await request.post("/api/auth/register", { data: { fullName: name, registrationNumber: reg } }).catch(() => null);

  await page.goto("/");
  await expect(page.getByRole("dialog")).toBeVisible({ timeout: 15_000 });
  await page.locator('input[autocomplete="name"]').fill("");
  await page.locator('input[autocomplete="username"]').fill("123");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.locator(".field-error")).toBeVisible();

  await page.locator('input[autocomplete="name"]').fill(name);
  await page.locator('input[autocomplete="username"]').fill(reg);
  await Promise.all([
    page.waitForResponse(response => response.url().includes('/api/auth/login') || response.url().includes('/api/auth/register')),
    page.getByRole('button', { name: 'Continue' }).click()
  ]);
  await expect(page.getByRole("dialog")).toBeHidden({ timeout: 15_000 });

  await page.reload();
  await expect(page.getByText(name, { exact: true })).toBeVisible({ timeout: 15_000 });

  await page.locator(".profile-button").click();
  await page.getByRole("button", { name: "Log out" }).click();
  await expect(page.getByRole("heading", { name: "Welcome back" })).toBeVisible({ timeout: 15_000 });
});

test("tabs, empty states, and CGPA scale", async ({ page, request }) => {
  // Fresh user with no scans, so the empty states are deterministic even though
  // the seeded student's persisted results now load from Neon on login.
  const freshReg = "20250001122";
  const freshName = "Fresh Student";
  await request.post("/api/auth/register", { data: { fullName: freshName, registrationNumber: freshReg } }).catch(() => null);

  await page.goto("/");
  await page.locator('input[autocomplete="name"]').fill(freshName);
  await page.locator('input[autocomplete="username"]').fill(freshReg);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("heading", { name: "Scan result sheets" })).toBeVisible({ timeout: 15_000 });

  await page.getByRole("button", { name: "Results" }).first().click();
  await expect(page.getByRole("heading", { name: "Extracted results" })).toBeVisible();
  await expect(page.getByText("No extracted results yet")).toBeVisible();

  await page.getByRole("button", { name: "CGPA" }).first().click();
  await expect(page.getByRole("heading", { name: "CGPA overview" })).toBeVisible();
  await expect(page.locator(".empty-state strong").filter({ hasText: "No verified courses" })).toBeVisible();
  await page.getByRole("button", { name: "4.0 scale" }).click();
  await expect(page.getByRole("button", { name: "4.0 scale" })).toHaveClass(/is-active/);
});
