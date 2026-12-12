import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { users } from "@/db/schema";
import { getSession } from "@/lib/auth";

export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ user: null });

  const db = getDb();
  const [user] = await db.select({
    id: users.id,
    fullName: users.fullName,
    registrationNumber: users.registrationNumber
  }).from(users).where(eq(users.id, session.userId)).limit(1);

  return NextResponse.json({ user: user ?? null });
}
