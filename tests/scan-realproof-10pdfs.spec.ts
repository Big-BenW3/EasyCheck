import { test, expect } from "@playwright/test";
import * as fs from "fs";
import * as path from "path";

// FULLY LIVE 10-PDF proof, no interception anywhere:
// Benedict / 20241434122 uploads 10 generated result sheets (31 courses with
// known ground truth, 2 decoy rows for another student, 1 math-error row) ->
// real NVIDIA extraction (thinkingmachines/inkling-2-mini) via 202+poll ->
// Neon -> results table verified against ground truth -> CGPA -> refresh.

const reg = "20241434122";
const name = "Benedict";
const live10 = path.resolve(__dirname, "..", "..", "test-results", "live10");
const pdfs = Array.from({ length: 10 }, (_, i) => path.join(live10, `sheet-${String(i + 1).padStart(2, "0")}.pdf`));

type Expected = { code: string; title: string; credit: number; ca: number; exam: number; total: number; grade: string; math_valid: boolean };

test.setTimeout(1_200_000);

test("live NVIDIA E2E: 10 PDFs, polling scan, ground-truth verification", async ({ page, request }) => {
  const truth = JSON.parse(fs.readFileSync(path.join(live10, "ground-truth.json"), "utf8")) as {
    sheets: { file: string; expected: Expected[] }[];
  };
  const expected: Expected[] = truth.sheets.flatMap((s) => s.expected);
  expect(expected.length).toBe(31);

  await request.post("/api/auth/register", { data: { fullName: name, registrationNumber: reg } }).catch(() => null);
  await page.context().clearCookies();
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await expect(page.getByRole("dialog")).toBeVisible({ timeout: 30_000 });

  await page.locator('input[autocomplete="name"]').fill(name);
  await page.locator('input[autocomplete="username"]').fill(reg);
  await Promise.all([
    page.waitForResponse((r) => r.url().includes("/api/auth/")),
    page.getByRole("button", { name: "Continue" }).click(),
  ]);
  await expect(page.getByRole("dialog")).toBeHidden({ timeout: 20_000 });

  // Upload: the uploading state must show before pages finalize.
  await page.locator('input[type="file"]').setInputFiles(pdfs);
  await expect(page.getByText(/Uploading pages/)).toBeVisible({ timeout: 30_000 });
  await page.screenshot({ path: "test-results/live10-01-uploading.png", fullPage: true });
  await expect(page.getByText("10 selected")).toBeVisible({ timeout: 120_000 });
  await expect(page.getByText("10 pages", { exact: true })).toBeVisible({ timeout: 10_000 });
  await page.screenshot({ path: "test-results/live10-02-prepared.png", fullPage: true });

  // Scan: submit (202s) then poll loop until completed.
  await page.getByRole("button", { name: "Start scanning" }).click();
  await expect(page.getByText(/Waiting on model|Scanning batches/)).toBeVisible({ timeout: 60_000 });
  await page.screenshot({ path: "test-results/live10-03-polling.png", fullPage: true });
  const outcomeTitle = page.locator(".toast strong");
  await expect(outcomeTitle).toContainText(/Scan complete|Scan stopped/, { timeout: 900_000 });
  const outcomeText = (await outcomeTitle.textContent()) || "";
  await page.screenshot({ path: "test-results/live10-04-outcome.png", fullPage: true });
  expect(outcomeText).toMatch(/Scan complete/);

  // Auto-switched to Results. Read the USER-VISIBLE table (all batches merged,
  // unlike GET-without-batchId which only returns the latest batch).
  await expect(page.getByRole("heading", { name: "Extracted results" })).toBeVisible({ timeout: 30_000 });
  const rows = await page.locator(".table-shell tbody tr").evaluateAll((trs) =>
    trs.map((tr) => {
      const code = tr.querySelector(".course-copy strong")?.textContent?.trim() ?? "";
      const regNo = (tr.querySelector(".course-copy small")?.textContent ?? "").replace("Reg", "").trim();
      const cells = [...tr.querySelectorAll(".score-grid strong")].map((s) => s.textContent?.trim() ?? "");
      const status = tr.querySelector(".status-badge")?.textContent?.trim() ?? "";
      return { code, regNo, ca: cells[0] ?? "", exam: cells[1] ?? "", total: cells[2] ?? "", grade: cells[3] ?? "", status };
    })
  );
  const num = (v: string) => (v === "—" || v === "" ? null : Number(v));

  // ---- Hard correctness checks ----
  const report: string[] = [`tableRows=${rows.length}`];
  // 1. Every row belongs to Benedict.
  const wrongReg = rows.filter((r) => r.regNo !== reg);
  report.push(`wrongReg=${wrongReg.length}`);
  expect(wrongReg).toEqual([]);

  // 2. Recall + exactness vs ground truth (match by course code).
  const byCode = new Map<string, typeof rows>();
  for (const r of rows) {
    const code = (r.code.match(/[A-Z]{2,4}\d{3}/)?.[0] || r.code).toUpperCase();
    if (!byCode.has(code)) byCode.set(code, []);
    byCode.get(code)!.push(r);
  }
  let found = 0;
  let exact = 0;
  const missing: string[] = [];
  const mismatched: string[] = [];
  for (const e of expected) {
    const cands = byCode.get(e.code) || [];
    if (!cands.length) { missing.push(e.code); continue; }
    found++;
    const hit = cands.find(
      (r) => num(r.ca) === e.ca && num(r.exam) === e.exam && num(r.total) === e.total && r.grade === e.grade
    );
    if (hit) exact++;
    else mismatched.push(`${e.code} got ${JSON.stringify(cands.map((r) => [r.ca, r.exam, r.total, r.grade]))}`);
  }
  // 3. Decoy rows (another student's MTH101 10/20/30) must not leak in.
  const decoyLeak = rows.filter((r) => r.ca === "10" && r.exam === "20");
  // 4. Math-error row FRN101 must be flagged, not verified.
  const frn = byCode.get("FRN101") || [];
  report.push(`found=${found}/31 exact=${exact}/${found} missing=[${missing}] decoyLeak=${decoyLeak.length}`);
  console.log(report.join("\n") + "\nMISMATCHED:\n" + mismatched.join("\n"));
  expect(decoyLeak).toEqual([]);
  expect(found).toBeGreaterThanOrEqual(28);
  expect(exact).toBeGreaterThanOrEqual(25);
  expect(frn.length).toBeGreaterThanOrEqual(1);
  expect(frn[0].status).toMatch(/Math Error/);
  // Every table row carries a plausible status badge.
  for (const r of rows) {
    expect(["Verified", "Math Error", "Blurry Image"]).toContain(r.status);
  }

  await page.screenshot({ path: "test-results/live10-05-results.png", fullPage: true });

  // CGPA tab renders from the extraction; refresh persistence keeps rows.
  await page.getByRole("button", { name: "CGPA" }).first().click();
  await expect(page.locator(".cgpa-table-shell tbody tr").first()).toBeVisible({ timeout: 15_000 });
  await page.screenshot({ path: "test-results/live10-06-cgpa.png", fullPage: true });

  await page.reload();
  await page.getByRole("button", { name: "Results" }).first().click();
  await expect(page.locator(".table-shell tbody tr").first()).toBeVisible({ timeout: 30_000 });
  await page.screenshot({ path: "test-results/live10-07-refresh.png", fullPage: true });
});
