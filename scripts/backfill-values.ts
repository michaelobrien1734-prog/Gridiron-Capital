/**
 * Rebuild daily value snapshots for past dates (marked reconstructed).
 * Usage: npm run model:backfill -- [fromDate=opening night] [toDate=yesterday]
 */
import "dotenv/config";
import { prisma } from "../src/lib/db";
import { backfillHistory } from "../src/lib/model/run";

async function main() {
  const opening = await prisma.nbaGame.findFirst({ orderBy: { gameDate: "asc" }, select: { gameDate: true } });
  const from = process.argv[2] ? new Date(`${process.argv[2]}T12:00:00Z`) : opening?.gameDate ?? new Date();
  const yesterday = new Date(Date.now() - 86_400_000);
  const to = process.argv[3] ? new Date(`${process.argv[3]}T12:00:00Z`) : yesterday;
  console.log(`Backfilling ${from.toISOString().slice(0, 10)} → ${to.toISOString().slice(0, 10)}`);
  await backfillHistory(from, to, (d) => console.log(`  ${d} done`));
}

main().finally(() => prisma.$disconnect());
