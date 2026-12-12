import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { users } from "@/db/schema";
import { createSession, verifyPassword } from "@/lib/auth";

const schema = z.object({
  fullName: z.string().trim().min(2).max(120),
  registrationNumber: z.string().regex(/^\d{11}$/)
});

export async function POST(request: Request) {
  try {
    const body = schema.parse(await request.json());
    const db = getDb();
    const [user] = await db.select().from(users).where(eq(users.registrationNumber, body.registrationNumber)).limit(1);
    if (!user) return NextResponse.json({ error: "No workspace found for this registration number" }, { status: 401 });

    const matchesPassword = await verifyPassword(body.registrationNumber, user.passwordHash);
    const matchesName = user.fullName.toLowerCase() === body.fullName.toLowerCase();
    if (!matchesPassword || !matchesName) return NextResponse.json({ error: "Name or registration number is incorrect" }, { status: 401 });

    await createSession(user.id, user.registrationNumber);
    return NextResponse.json({ user: { id: user.id, fullName: user.fullName, registrationNumber: user.registrationNumber } });
  } catch {
    return NextResponse.json({ error: "Invalid name or registration number" }, { status: 400 });
  }
}
