import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./tests",
  timeout: 45_000,
  expect: { timeout: 8_000 },
  fullyParallel: false,
  retries: 0,
  reporter: "list",
  use: {
    baseURL: "http://127.0.0.1:3001",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    launchOptions: { executablePath: "C:\\Users\\HP\\AppData\\Local\\ms-playwright\\chromium-1259\\chrome-win64\\chrome.exe" },
  },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } }
  ],
  workers: 1,
  testMatch: /journey|overflow|final-auth|persistence-pro|scan-realproof|live-gemini/,
});
