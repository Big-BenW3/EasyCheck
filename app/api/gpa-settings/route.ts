import { NextResponse } from "next/server";
import { z } from "zod";
import { eq } from "drizzle-orm";
import { getSession } from "@/lib/auth";
import { getDb } from "@/db";
import { gpaSettings } from "@/db/schema";

const overrideSchema = z.object({
  grade: z.string().max(4).optional(),
  units: z.number().int().min(1).max(12).optional(),
  excluded: z.boolean().optional()
});

const bodySchema = z.object({
  scale: z.union([z.literal(5), z.literal(4)]),
  overrides: z.record(z.string(), overrideSchema).default({})
});

// Load the student's saved CGPA scale and per-course overrides so CGPA survives a refresh.
export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Authentication required" }, { status: 401 });

  try {
    const db = getDb();
    const [row] = await db.select().from(gpaSettings).where(eq(gpaSettings.userId, session.userId)).limit(1);
    return NextResponse.json({
      scale: (row?.scale ?? 5) as 5 | 4,
      overrides: (row?.courseOverrides as Record<string, unknown>) ?? {}
    });
  } catch {
    return NextResponse.json({ scale: 5, overrides: {} });
  }
}

// Persist the student's CGPA scale and per-course overrides.
export async function PUT(request: Request) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Authentication required" }, { status: 401 });

  try {
    const body = bodySchema.parse(await request.json());
    const db = getDb();
    await db
      .insert(gpaSettings)
      .values({ userId: session.userId, scale: body.scale, courseOverrides: body.overrides })
      .onConflictDoUpdate({
        target: gpaSettings.userId,
        set: { scale: body.scale, courseOverrides: body.overrides, updatedAt: new Date() }
      });
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof z.ZodError) return NextResponse.json({ error: "Invalid settings payload" }, { status: 400 });
    return NextResponse.json({ error: "Unable to save settings" }, { status: 500 });
  }
}