/** Force-refresh the Sleeper player cache: npm run players:sync */
import "dotenv/config";
import { prisma } from "../src/lib/db";
import { syncSleeperPlayers } from "../src/lib/sleeper/players-cache";

syncSleeperPlayers({ force: true })
  .then((r) => console.log(r))
  .finally(() => prisma.$disconnect());
