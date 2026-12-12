import { test, expect } from "@playwright/test";

const reg = "20241434122";
const name = "Chinedu Okoro";

test("validation and existing-user login", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("dialog")).toBeVisible();

  await page.locator('input[autocomplete="name"]').fill("");
  await page.locator('input[autocomplete="username"]').fill("123");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.locator(".field-error")).toBeVisible();

  await page.locator('input[autocomplete="name"]').fill(name);
  await page.locator('input[autocomplete="username"]').fill(reg);
  await page.getByRole("button", { name: "Continue" }).click();

  await page.waitForTimeout(700);
  if (await page.getByRole("dialog").isVisible()) {
    const message = await page.getByRole("alert").textContent().catch(()=>null);
    if (message?.includes("No workspace")) {
      await page.getByRole("button", { name: "Create workspace" }).click();
      await page.getByRole("button", { name: "Continue" }).click();
    }
  }

  await expect(page.getByRole("dialog")).toBeHidden({ timeout: 15_000 });
  await page.reload();
  await expect(page.getByText(name, { exact: true })).toBeVisible({ timeout: 15_000 });

  await page.locator(".profile-button").click();
  await page.getByRole("button", { name: "Log out" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
});

test("desktop tabs, source modal, and CGPA scale", async ({ page }) => {
  await page.goto("/");
  await page.locator('input[autocomplete="name"]').fill(name);
  await page.locator('input[autocomplete="username"]').fill(reg);
  await page.getByRole("button", { name: "Continue" }).click();

  await expect(page.getByRole("heading", { name: "Scan result sheets" })).toBeVisible({ timeout: 15_000 });
  await page.getByRole("button", { name: "Results" }).first().click();
  await expect(page.getByRole("heading", { name: "Extracted results" })).toBeVisible();
  await expect(page.getByText("No extracted results yet")).toBeVisible();

  await page.getByRole("button", { name: "View photo" }).first().click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.getByRole("button", { name: "Close" }).click();

  await page.getByRole("button", { name: "CGPA" }).first().click();
  await expect(page.getByRole("heading", { name: "CGPA overview" })).toBeVisible();
  await page.getByRole("button", { name: "4.0 scale" }).click();
  await expect(page.getByRole("button", { name: "4.0 scale" })).toHaveClass(/is-active/);
});
