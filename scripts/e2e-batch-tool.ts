import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { resultMatches, uploadBatches, users } from "@/db/schema";

// Usage:
//   npx tsx --env-file=.env scripts/e2e-batch-tool.ts snapshot <reg>
//   npx tsx --env-file=.env scripts/e2e-batch-tool.ts dump <batchId...>
//   npx tsx --env-file=.env scripts/e2e-batch-tool.ts delete <batchId...>
async function main() {
  const [cmd, ...args] = process.argv.slice(2);
  const db = getDb();
  if (cmd === "snapshot") {
    const reg = args[0];
    const [user] = await db.select().from(users).where(eq(users.registrationNumber, reg)).limit(1);
    if (!user) {
      console.log(JSON.stringify({ exists: false, batches: [] }));
      return;
    }
    const batches = await db.select().from(uploadBatches).where(eq(uploadBatches.userId, user.id));
    console.log(JSON.stringify({
      exists: true,
      userId: user.id,
      batches: batches.map((b) => ({ id: b.id, status: b.status, pageCount: b.pageCount, error: b.error ?? null }))
    }));
  } else if (cmd === "dump") {
    for (const id of args) {
      const rows = await db.select().from(resultMatches).where(eq(resultMatches.batchId, id));
      console.log(`--- batch ${id}: ${rows.length} rows`);
      for (const r of rows) {
        console.log(`  idx=${r.imageIndex} ${r.subjectOrCourse} | reg=${r.matchedRegNo} | CA=${r.caScore} EX=${r.examScore} TOT=${r.totalScore} G=${r.grade} | clarity=${r.imageClarity} math=${r.isMathValid}`);
      }
    }
  } else if (cmd === "delete") {
    for (const id of args) {
      await db.delete(resultMatches).where(eq(resultMatches.batchId, id));
      await db.delete(uploadBatches).where(eq(uploadBatches.id, id));
      console.log(`deleted batch ${id}`);
    }
  } else {
    console.error("unknown command");
    process.exit(1);
  }
}

main().catch((error) => { console.error(error); process.exit(1); });
