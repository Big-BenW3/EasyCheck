import { NextResponse, after } from "next/server";
import { z } from "zod";
import { and, desc, eq } from "drizzle-orm";
import { getSession } from "@/lib/auth";
import { getDb } from "@/db";
import { uploadBatches, resultMatches } from "@/db/schema";

// Background inference can outlast the default serverless timeout.
export const maxDuration = 60;

const NVIDIA_URL = "https://integrate.api.nvidia.com/v1/chat/completions";
const SCAN_MODEL = process.env.SCAN_MODEL || "thinkingmachines/inkling-2-mini";

const schema = z.object({
  regNumber: z.string().regex(/^\d{11}$/),
  images: z.array(z.object({
    name: z.string(),
    dataUrl: z.string().startsWith("data:image/"),
    likelyBlurry: z.boolean(),
    sharpness: z.number()
  })).min(1).max(4)
});

export async function POST(request: Request) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Authentication required" }, { status: 401 });

  if (!process.env.NVIDIA_API_KEY) return NextResponse.json({ error: "NVIDIA_API_KEY is not configured" }, { status: 503 });

  try {
    const body = schema.parse(await request.json());
    if (body.regNumber !== session.registrationNumber) return NextResponse.json({ error: "Registration number mismatch" }, { status: 403 });

    const db = getDb();
    const [batch] = await db
      .insert(uploadBatches)
      .values({ userId: session.userId, status: "processing", pageCount: body.images.length })
      .returning({ id: uploadBatches.id });

    // Respond immediately — inference continues in the background and the
    // client polls GET ?batchId= until the batch is completed/failed.
    // This keeps long VLM calls from hitting the serverless timeout.
    after(() => runBatchInference(batch.id, session.userId, body.regNumber, body.images));

    return NextResponse.json({ batchId: batch.id, status: "processing" }, { status: 202 });
  } catch (error) {
    return NextResponse.json({ error: error instanceof z.ZodError ? "Invalid batch payload" : "Scan failed" }, { status: 400 });
  }
}

type BatchImage = { name: string; dataUrl: string; likelyBlurry: boolean; sharpness: number };

// Background worker: calls NVIDIA once (with retries), persists matches,
// then flips the batch to completed/failed for the polling client.
async function runBatchInference(batchId: string, userId: string, regNumber: string, images: BatchImage[]) {
  const db = getDb();
  try {
    const imageParts = images.map((image) => ({
      type: "image_url",
      image_url: { url: image.dataUrl }
    }));
    const prompt =
      `You are a meticulous academic transcript auditor. Your task is to extract course rows belonging ONLY to registration number: "${regNumber}".

      Follow this strict step-by-step verification process for every image provided:
      1. SCAN & ZOOM: Mentally zoom in and scan every table row one by one from top to bottom. Do not skip rows or rush.
      2. EXACT ID MATCH: Check the registration number on each row character-by-character. Extract a row ONLY if it is an exact match for "${regNumber}". Ignore all other students, even if their registration number looks very similar (e.g., differs by one digit or letter).
      3. ROW-BY-ROW EXTRACTION: For every confirmed match, carefully trace across the row from left to right so columns do not shift. Extract:
        - "subject_or_course": Course code followed by course title (e.g., "MTH101 General Mathematics I").
        - "credit_unit": Number or null.
        - "matched_reg_no": The exact registration number read from that specific row.
        - "ca_score": Number or null (return null if blurry/unreadable—do not guess).
        - "exam_score": Number or null (return null if blurry/unreadable—do not guess).
        - "total_score": Number or null (return null if blurry/unreadable—do not guess).
        - "grade": Letter grade or string (e.g., "A", "B", "F") or null if unreadable.
        - "image_clarity": "clear" | "slightly_blurry" | "unreadable_blurry".
        - "is_math_valid": Boolean. Check if ca_score + exam_score === total_score. (Set to false if they do not add up, or null if any score is null).
        - "audit_note": Briefly note any row alignment issues, blurriness, or math discrepancies found during your check.
        - "image_index": 0-based index of the source image.
      4. DOUBLE-CHECK & RE-VERIFY: Before generating the final output, re-verify every extracted row against the image to ensure:
        - No row from a neighboring student was accidentally included.
        - No matching row for "${regNumber}" was missed.
        - The scores and grades align with the exact horizontal row of the course.

      Image metadata for context:
      ${images.map((image, index) => `- Image index ${index}: "${image.name}" (Client blur score: ${image.sharpness}, likely_blurry: ${image.likelyBlurry})`).join("\n")}

      OUTPUT FORMAT:
      Return valid JSON only, matching this exact structure: {"matches": [...]}. 
      Do not include markdown formatting (\`\`\`json), explanations, or commentary.
      `.trim();

    let content: string | null = null;

    let lastError: unknown = null;
    // Retry transient network/DNS failures and model-overload errors (flaky networks).
    // Never retry auth errors (401 / invalid key) — they need a key fix, not a retry.
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const apiResponse = await fetch(NVIDIA_URL, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${process.env.NVIDIA_API_KEY}`
          },
          body: JSON.stringify({
            model: SCAN_MODEL,
            messages: [
              {
                role: "system",
                content: "You extract university result-sheet rows into strict JSON. Always respond with a single JSON object {\"matches\": [...]} and nothing else."
              },
              {
                role: "user",
                content: [{ type: "text", text: prompt }, ...imageParts]
              }
            ],
            temperature: 0.1,
            max_tokens: 4000,
            response_format: { type: "json_object" }
          })
        });
        if (!apiResponse.ok) {
          const text = await apiResponse.text().catch(() => "");
          throw new Error(extractProviderMessage({ status: apiResponse.status, message: text || apiResponse.statusText }));
        }
        const data = await apiResponse.json() as { choices?: Array<{ message?: { content?: string | null; reasoning_content?: string | null } }> };
        const message = data.choices?.[0]?.message;
        // Thinking models may put the final JSON in reasoning_content when the
        // content block is empty — accept either.
        content = message?.content?.trim() ? message.content : message?.reasoning_content ?? null;
        if (!content) throw new Error("Empty response from scan model");
        lastError = null;
        break;
      } catch (apiError) {
        lastError = apiError;
        const detail = extractProviderMessage(apiError);
        const retryable = /fetch failed|ECONNRESET|ETIMEDOUT|ECONNREFUSED|UND_ERR|high demand|UNAVAILABLE|503|429|overload|timeout/i.test(detail);
        console.error(`[scan-results] NVIDIA attempt ${attempt + 1} failed:`, detail.slice(0, 300));
        if (!retryable || attempt === 2) break;
        await new Promise((resolve) => setTimeout(resolve, 3000 * (attempt + 1)));
      }
    }
    if (!content) throw new Error(friendlyScanError(extractProviderMessage(lastError)));

    const parsed = parseMatches(content);

    if (parsed.matches.length) {
      await db.insert(resultMatches).values(parsed.matches.map((match: Record<string, unknown>) => {
        const ca = typeof match.ca_score === "number" ? match.ca_score : null;
        const exam = typeof match.exam_score === "number" ? match.exam_score : null;
        const total = typeof match.total_score === "number" ? match.total_score : null;
        const clarity = String(match.image_clarity);
        const mathValid = ca === null || exam === null || total === null ? Boolean(match.is_math_valid) : ca + exam === total;
        const verified = clarity === "clear" && mathValid;
        const index = Number(match.image_index);
        return {
          batchId,
          userId,
          subjectOrCourse: String(match.subject_or_course),
          matchedRegNo: String(match.matched_reg_no),
          caScore: ca === null ? null : String(ca),
          examScore: exam === null ? null : String(exam),
          totalScore: total === null ? null : String(total),
          grade: String(match.grade),
          creditUnit: typeof match.credit_unit === "number" ? match.credit_unit : null,
          imageClarity: clarity,
          isMathValid: mathValid,
          isVerified: verified,
          auditNote: String(match.audit_note),
          imageIndex: index,
          sourceFilename: images[index]?.name ?? null
        };
      }));
    }

    await db.update(uploadBatches).set({ status: "completed" }).where(eq(uploadBatches.id, batchId));
  } catch (error) {
    const message = error instanceof Error ? error.message : "Scan failed";
    console.error(`[scan-results] batch ${batchId} failed:`, message.slice(0, 300));
    try {
      await db.update(uploadBatches).set({ status: "failed", error: message.slice(0, 500) }).where(eq(uploadBatches.id, batchId));
    } catch (dbError) {
      console.error(`[scan-results] could not mark batch ${batchId} failed:`, dbError);
    }
  }
}

function toNumber(value: string | number | null): number | null {
  if (value === null || value === undefined) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

type MatchRow = typeof resultMatches.$inferSelect;

function toMatch(row: MatchRow) {
  return {
    subject_or_course: row.subjectOrCourse,
    credit_unit: row.creditUnit,
    matched_reg_no: row.matchedRegNo,
    ca_score: toNumber(row.caScore),
    exam_score: toNumber(row.examScore),
    total_score: toNumber(row.totalScore),
    grade: row.grade,
    image_clarity: row.imageClarity as "clear" | "slightly_blurry" | "unreadable_blurry",
    is_math_valid: row.isMathValid,
    audit_note: row.auditNote,
    image_index: row.imageIndex,
    sourceName: row.sourceFilename ?? undefined
  };
}

// Pull a short human-readable message out of the provider error (which is
// often a JSON string like {"detail":...} or an HTTP status body).
function extractProviderMessage(error: unknown): string {
  if (!error) return "Scan request failed";
  const err = error as { message?: string; status?: number; error?: { message?: string } | string };
  let raw = typeof err?.error === "string" ? err.error : err?.error?.message || err?.message || "Scan request failed";
  raw = String(raw).trim();
  if (raw.startsWith("{")) {
    try {
      const parsed = JSON.parse(raw) as { detail?: unknown; error?: { message?: string }; message?: string; title?: string };
      const inner =
        (typeof parsed?.detail === "string" ? parsed.detail : null) ||
        parsed?.error?.message ||
        parsed?.message ||
        parsed?.title;
      if (inner) {
        const status = (err as { status?: number })?.status;
        return status ? `HTTP ${status}: ${String(inner).trim()}` : String(inner).trim();
      }
    } catch { /* keep raw */ }
  }
  return raw;
}

// Parse the model JSON, tolerating markdown fences, leading commentary, or a
// reasoning trace — tries the last {"matches"...} block first, then the
// widest substring, and returns {matches: []} when nothing parses.
function parseMatches(content: string): { matches: Array<Record<string, unknown>> } {
  const text = String(content).trim();
  const candidates: string[] = [text];
  const last = extractLastMatchesJson(text);
  if (last && last !== text) candidates.push(last);
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start >= 0 && end > start) {
    const sub = text.slice(start, end + 1);
    if (!candidates.includes(sub)) candidates.push(sub);
  }
  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(candidate) as { matches?: unknown };
      if (Array.isArray(parsed?.matches)) return { matches: parsed.matches as Array<Record<string, unknown>> };
    } catch { /* try next candidate */ }
  }
  return { matches: [] };
}

function extractLastMatchesJson(text: string): string | null {
  const keyIndex = text.lastIndexOf('"matches"');
  if (keyIndex < 0) return null;
  const open = text.lastIndexOf("{", keyIndex);
  const end = text.lastIndexOf("}");
  if (open < 0 || end <= open) return null;
  return text.slice(open, end + 1);
}

// Map technical provider failures to short toast-safe messages (keep under ~140 chars).
function friendlyScanError(detail: string): string {
  const text = String(detail || "");
  if (/401|Unauthorized|invalid.*(key|token)|UNAUTHENTICATED|ACCESS_TOKEN/i.test(text))
    return "Scan stopped: NVIDIA API key is invalid. Add a valid key to NVIDIA_API_KEY, then retry.";
  if (/403|PERMISSION_DENIED|blocked/i.test(text))
    return "Scan stopped: this key is not allowed to use this model. Check NVIDIA model permissions.";
  if (/404|not.?found|no such model/i.test(text))
    return `Scan stopped: model ${SCAN_MODEL} not found on this key. Check SCAN_MODEL, then retry.`;
  if (/quota|429|RESOURCE_EXHAUSTED|rate.?limit|insufficient/i.test(text))
    return "Scan stopped: NVIDIA quota exceeded. Wait a minute, then retry.";
  if (/fetch failed|ECONNRESET|ETIMEDOUT|UND_ERR|UNAVAILABLE|503|overload|timeout/i.test(text))
    return "Scan stopped: network to NVIDIA failed. Check your connection, then retry.";
  // Fallback: strip to first sentence, max 140 chars so it never overflows the toast.
  const firstSentence = text.split(/(?<=[.!?])\s/)[0] || text;
  const clean = firstSentence.replace(/\s+/g, " ").trim();
  return `Scan stopped: ${clean.slice(0, 140)}${clean.length > 140 ? "…" : ""}`;
}

// Polling: GET ?batchId= returns { batchId, status, error, matches } for one batch.
// Refresh-persistence: GET without batchId returns the latest batch's matches.
export async function GET(request: Request) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Authentication required" }, { status: 401 });

  try {
    const db = getDb();
    const batchId = new URL(request.url).searchParams.get("batchId");

    if (batchId) {
      if (!/^[0-9a-f-]{36}$/i.test(batchId)) return NextResponse.json({ error: "Batch not found" }, { status: 404 });
      const [batch] = await db
        .select()
        .from(uploadBatches)
        .where(and(eq(uploadBatches.id, batchId), eq(uploadBatches.userId, session.userId)))
        .limit(1);
      if (!batch) return NextResponse.json({ error: "Batch not found" }, { status: 404 });

      const rows = batch.status === "completed"
        ? await db.select().from(resultMatches).where(eq(resultMatches.batchId, batch.id))
        : [];
      return NextResponse.json({
        batchId: batch.id,
        status: batch.status,
        error: batch.error ?? null,
        matches: rows.map(toMatch)
      });
    }
    const [latestBatch] = await db
      .select({ id: uploadBatches.id })
      .from(uploadBatches)
      .where(eq(uploadBatches.userId, session.userId))
      .orderBy(desc(uploadBatches.createdAt))
      .limit(1);

    if (!latestBatch) return NextResponse.json({ matches: [] });

    const rows = await db
      .select()
      .from(resultMatches)
      .where(eq(resultMatches.batchId, latestBatch.id));

    const seen = new Set<string>();
    const matches = rows
      .map(toMatch)
      // De-duplicate identical course names so a re-scan reads cleanly across refreshes.
      .filter((match) => {
        const key = match.subject_or_course.trim().toLowerCase();
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });

    return NextResponse.json({ matches });
  } catch (error) {
    console.error("[scan-results] load failed:", error);
    return NextResponse.json({ error: "Unable to load saved results" }, { status: 500 });
  }
}
