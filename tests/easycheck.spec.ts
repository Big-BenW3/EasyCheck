import { test, expect } from "@playwright/test";

const reg = "20241434122";
const name = "Chinedu Okoro";

test("auth validation, Neon registration, session reload, and logout", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("dialog")).toBeVisible();

  await page.getByText("Create workspace", { exact: true }).click();
  await page.locator('input[autocomplete="name"]').fill("");
  await page.locator('input[autocomplete="username"]').fill("123");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("alert")).toBeVisible();

  await page.locator('input[autocomplete="name"]').fill(name);
  await page.locator('input[autocomplete="username"]').fill(reg);
  await page.getByRole("button", { name: "Continue" }).click();
  await page.waitForTimeout(500);
  if(await page.getByRole("dialog").isVisible() && await page.getByText("Registration number already has a workspace", { exact:false }).isVisible().catch(()=>false)){
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.getByRole("button", { name: "Continue" }).click();
  }
  await expect(page.getByRole("dialog")).toBeHidden({ timeout: 15_000 });

  await page.reload();
  await expect(page.getByText(name, { exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(reg, { exact: true })).toBeVisible();

  await page.locator(".profile-button").click();
  await page.getByRole("button", { name: "Log out" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
});

test("tabs, CGPA controls, source modal, and mobile-safe navigation", async ({ page }) => {
  await page.goto("/");

  await page.getByText("Create workspace", { exact: true }).click();
  await page.locator('input[autocomplete="name"]').fill(name);
  await page.locator('input[autocomplete="username"]').fill(reg);
  await page.getByRole("button", { name: "Continue" }).click();

  await expect(page.getByRole("heading", { name: "Scan result sheets" })).toBeVisible();
  await page.getByRole("button", { name: "Results" }).first().click();
  await expect(page.getByRole("heading", { name: "Extracted results" })).toBeVisible();

  await page.getByRole("button", { name: "View photo" }).first().click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.getByRole("button", { name: "Close" }).click();

  await page.getByRole("button", { name: "CGPA" }).first().click();
  await expect(page.getByRole("heading", { name: "CGPA overview" })).toBeVisible();
  await page.getByRole("button", { name: "4.0 scale" }).click();
  await expect(page.getByRole("button", { name: "4.0 scale" })).toHaveClass(/is-active/);

  await expect(page.locator("body")).not.toHaveCSS("overflow-x", "scroll");
});
