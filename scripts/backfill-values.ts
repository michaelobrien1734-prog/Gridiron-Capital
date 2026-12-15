/**
 * Rebuild value snapshots for past dates (marked reconstructed).
 * Usage: npm run model:backfill -- [fromDate=week 1] [toDate=yesterday] [--daily]
 * Default is weekly: one snapshot each Tuesday (after Monday night), since football values only move
 * after games. The 7- and 30-day market changes read the nearest earlier snapshot, so weekly is enough.
 */
import "dotenv/config";
import { prisma } from "../src/lib/db";
import { backfillHistory } from "../src/lib/model/run";
import { currentNflSeason } from "../src/lib/model/season";

async function main() {
  const args = process.argv.slice(2);
  const daily = args.includes("--daily");
  const [fromArg, toArg] = args.filter((a) => !a.startsWith("--"));
  const opening = await prisma.nflGame.findFirst({ where: { season: currentNflSeason(), gameType: "REG" }, orderBy: { gameDate: "asc" }, select: { gameDate: true } });
  let from = fromArg ? new Date(`${fromArg}T12:00:00Z`) : opening?.gameDate ?? new Date();
  if (!daily) while (from.getUTCDay() !== 2) from = new Date(from.getTime() + 86_400_000); // first Tuesday
  const yesterday = new Date(Date.now() - 86_400_000);
  const to = toArg ? new Date(`${toArg}T12:00:00Z`) : yesterday;
  console.log(`Backfilling ${from.toISOString().slice(0, 10)} → ${to.toISOString().slice(0, 10)} (${daily ? "daily" : "weekly"})`);
  await backfillHistory(from, to, (d) => console.log(`  ${d} done`), daily ? 1 : 7);
}

main().finally(() => prisma.$disconnect());
