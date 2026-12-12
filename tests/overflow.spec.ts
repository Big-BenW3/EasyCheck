import { test, expect } from "@playwright/test";

test("desktop auth modal stays centered", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.context().clearCookies();
  await page.goto("/");
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.screenshot({ path: "test-results/desktop-auth-fixed.png", fullPage: true });

  const card = await page.locator(".auth-card").boundingBox();
  expect(card).not.toBeNull();
  expect(card!.width).toBeLessThanOrEqual(420);
  expect(card!.x).toBeGreaterThan(300);
  expect(card!.x + card!.width).toBeLessThan(1100);
});
