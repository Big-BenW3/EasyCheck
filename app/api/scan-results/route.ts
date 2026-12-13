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
  })).min(1).max(5)
});

const responseSchema = {
  type: "object",
  properties: {
    matches: {
      type: "array",
      items: {
        type: "object",
        properties: {
          subject_or_course: { type: "string" },
          credit_unit: { type: ["number", "null"] },
          matched_reg_no: { type: "string" },
          ca_score: { type: ["number", "null"] },
          exam_score: { type: ["number", "null"] },
          total_score: { type: ["number", "null"] },
          grade: { type: "string" },
          image_clarity: { type: "string", enum: ["clear", "slightly_blurry", "unreadable_blurry"] },
          is_math_valid: { type: "boolean" },
          audit_note: { type: "string" },
          image_index: { type: "number" }
        },
        required: ["subject_or_course", "credit_unit", "matched_reg_no", "ca_score", "exam_score", "total_score", "grade", "image_clarity", "is_math_valid", "audit_note", "image_index"]
      }
    }
  },
  required: ["matches"]
};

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
      `Extract every course row belonging only to registration number ${regNumber}. ` +
      `Ignore every other student row. For each row return subject_or_course, credit_unit (number or null), ` +
      `matched_reg_no, ca_score (number or null), exam_score (number or null), total_score (number or null), ` +
      `grade, image_clarity (clear | slightly_blurry | unreadable_blurry), is_math_valid (ca + exam == total), ` +
      `audit_note, image_index (0-based index of the source image). ` +
      images.map((image, index) =>
        `Image index ${index}: ${image.name}. Client blur score ${image.sharpness}. likely_blurry=${image.likelyBlurry}.`
      ).join(" ") +
      ` Return JSON only, exactly {"matches": [...]}, no markdown, no commentary. Return null scores when unreadable.`;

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
        const data = await apiResponse.json() as { choices?: Array<{ message?: { content?: string | null } }> };
        content = data.choices?.[0]?.message?.content ?? null;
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

// Parse the model JSON, tolerating markdown fences or leading commentary.
function parseMatches(content: string): { matches: Array<Record<string, unknown>> } {
  const text = String(content).trim();
  try {
    const parsed = JSON.parse(text) as { matches?: unknown };
    if (Array.isArray(parsed?.matches)) return { matches: parsed.matches as Array<Record<string, unknown>> };
    return { matches: [] };
  } catch { /* fall through to substring extraction */ }
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start >= 0 && end > start) {
    try {
      const parsed = JSON.parse(text.slice(start, end + 1)) as { matches?: unknown };
      if (Array.isArray(parsed?.matches)) return { matches: parsed.matches as Array<Record<string, unknown>> };
    } catch { /* return empty below */ }
  }
  return { matches: [] };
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
      .map((row) => ({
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
      }))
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
