import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { users } from "@/db/schema";
import { createSession, hashPassword } from "@/lib/auth";

const schema = z.object({
  fullName: z.string().trim().min(2).max(120),
  registrationNumber: z.string().regex(/^\d{11}$/)
});

export async function POST(request: Request) {
  try {
    const body = schema.parse(await request.json());
    const db = getDb();
    const existing = await db.select({ id: users.id }).from(users).where(eq(users.registrationNumber, body.registrationNumber)).limit(1);
    if (existing[0]) return NextResponse.json({ error: "Registration number already has a workspace" }, { status: 409 });

    const [created] = await db.insert(users).values({
      fullName: body.fullName,
      registrationNumber: body.registrationNumber,
      passwordHash: await hashPassword(body.registrationNumber)
    }).returning({ id: users.id, fullName: users.fullName, registrationNumber: users.registrationNumber });

    await createSession(created.id, created.registrationNumber);
    return NextResponse.json({ user: created });
  } catch (error) {
    return NextResponse.json({ error: error instanceof z.ZodError ? "Invalid full name or registration number" : "Unable to create workspace" }, { status: 400 });
  }
}
