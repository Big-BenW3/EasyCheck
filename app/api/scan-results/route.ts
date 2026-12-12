import { NextResponse } from "next/server";
import { GoogleGenAI } from "@google/genai";
import { z } from "zod";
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
      text: `Image index ${index}: ${image.name}. Client blur score ${image.sharpness}. likely_blurry=${image.likelyBlurry}`
    }));

    body.images.forEach((image, index) => {
      parts.push({ inlineData: { mimeType: "image/jpeg", data: image.dataUrl.split(",", 2)[1] } } as never);
    });

    const response = await ai.models.generateContent({
      model: "gemini-2.5-flash",
      contents: [{ role: "user", parts }],
      config: {
        temperature: 0.1,
        responseMimeType: "application/json",
        responseJsonSchema: responseSchema
      }
    });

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
