import { NextResponse } from "next/server";
import { GoogleGenAI } from "@google/genai";
import { z } from "zod";
import { desc, eq } from "drizzle-orm";
import { getSession } from "@/lib/auth";
import { getDb } from "@/db";
import { uploadBatches, resultMatches } from "@/db/schema";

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

  if (!process.env.GEMINI_API_KEY) return NextResponse.json({ error: "GEMINI_API_KEY is not configured" }, { status: 503 });

  try {
    const body = schema.parse(await request.json());
    if (body.regNumber !== session.registrationNumber) return NextResponse.json({ error: "Registration number mismatch" }, { status: 403 });

    const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
    const parts = body.images.map((image, index) => ({
      text: `Image index ${index}: ${image.name}. Extract every course row belonging only to registration number ${body.regNumber}. Ignore every other student row. Verify CA plus Exam equals Total. Return null when unreadable. Client blur score ${image.sharpness}. likely_blurry=${image.likelyBlurry}.`
    }));

    body.images.forEach((image, index) => {
      parts.push({ inlineData: { mimeType: "image/jpeg", data: image.dataUrl.split(",", 2)[1] } } as never);
    });

    let response;
    let lastError: unknown = null;
    // Retry transient network/DNS failures and model-overload errors (common on flaky networks).
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        response = await ai.models.generateContent({
          model: process.env.GEMINI_MODEL || "gemini-3.8-flash",
          contents: [{ role: "user", parts }],
          config: {
            temperature: 0.1,
            responseMimeType: "application/json",
            responseJsonSchema: responseSchema
          }
        });
        lastError = null;
        break;
      } catch (aiError) {
        lastError = aiError;
        const errObj = aiError as { status?: number; message?: string; error?: { message?: string; status?: string } };
        const detail = errObj?.error?.message || errObj?.message || "Gemini request failed";
        const retryable = /fetch failed|ECONNRESET|ETIMEDOUT|ECONNREFUSED|UND_ERR|high demand|UNAVAILABLE|503/i.test(detail);
        console.error(`[scan-results] Gemini attempt ${attempt + 1} failed:`, errObj?.status || "", detail);
        if (!retryable || attempt === 2) break;
        await new Promise((resolve) => setTimeout(resolve, 3000 * (attempt + 1)));
      }
    }
    if (!response) {
      // Surface the actual Gemini failure (suspended project, invalid key, quota) so the student knows why.
      const errObj = lastError as { status?: number; message?: string; error?: { message?: string; status?: string } } | null;
      const detail = errObj?.error?.message || errObj?.message || "Gemini request failed";
      const suspended = /suspend|CONSUMER_SUSPENDED|PERMISSION_DENIED/i.test(detail);
      const message = suspended
        ? "Gemini rejected this scan: the API project is suspended or the key is invalid. Update GEMINI_API_KEY, then retry."
        : `Gemini request failed: ${detail}`;
      return NextResponse.json({ error: message }, { status: 502 });
    }

    const parsed = JSON.parse(response.text ?? '{"matches":[]}');
    const db = getDb();
    const [batch] = await db.insert(uploadBatches).values({ userId: session.userId, status: "completed", pageCount: body.images.length }).returning({ id: uploadBatches.id });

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
          batchId: batch.id,
          userId: session.userId,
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
          sourceFilename: body.images[index]?.name ?? null
        };
      }));
    }

    return NextResponse.json(parsed);
  } catch (error) {
    return NextResponse.json({ error: error instanceof z.ZodError ? "Invalid batch payload" : "Scan failed" }, { status: 400 });
  }
}

function toNumber(value: string | number | null): number | null {
  if (value === null || value === undefined) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

// Refresh-persistence: return the most recent scan batch's matches for the signed-in student.
export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Authentication required" }, { status: 401 });

  try {
    const db = getDb();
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
