/**
 * Re-pull every imported league (rosters, records, schedule, scores) so pages stay current without
 * anyone clicking Refresh. Part of `npm run daily`. Yahoo leagues need a signed-in token, so they're
 * refreshed only where one exists (never on the public site).
 */
import "dotenv/config";
import { prisma } from "../src/lib/db";
import { fetchEspnLeague } from "../src/lib/espn/league";
import { fetchFantraxLeague } from "../src/lib/fantrax/league";
import { providerOf } from "../src/lib/league/ids";
import { importLeague } from "../src/lib/league/import";
import { saveExternalLeague } from "../src/lib/league/save-external";
import { fetchYahooLeague } from "../src/lib/yahoo/league";
import { yahooConfigured, yahooConnected } from "../src/lib/yahoo/oauth";

async function main() {
  const leagues = await prisma.league.findMany({ select: { id: true, name: true } });
  const yahooOk = yahooConfigured() && (await yahooConnected());
  for (const l of leagues) {
    const provider = providerOf(l.id);
    try {
      if (provider === "sleeper") await importLeague(l.id);
      else if (provider === "espn") await saveExternalLeague(await fetchEspnLeague(l.id));
      else if (provider === "fantrax") await saveExternalLeague(await fetchFantraxLeague(l.id));
      else if (provider === "yahoo" && yahooOk) await saveExternalLeague(await fetchYahooLeague(l.id));
      else {
        console.log(`skip ${l.name} (${provider}: not signed in)`);
        continue;
      }
      console.log(`refreshed ${l.name}`);
    } catch (e) {
      // One broken league shouldn't stop the rest.
      console.error(`failed ${l.name}: ${e instanceof Error ? e.message : e}`);
    }
  }
}

main().then(() => prisma.$disconnect());
