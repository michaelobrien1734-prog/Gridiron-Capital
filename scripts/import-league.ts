/** Import (or refresh) a Sleeper league from the command line: npm run league:import -- <leagueId> */
import "dotenv/config";
import { prisma } from "../src/lib/db";
import { importLeague } from "../src/lib/league/import";

importLeague(process.argv[2] ?? "")
  .then((r) => console.log(r))
  .finally(() => prisma.$disconnect());
