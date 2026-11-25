import { z } from "zod";
import { EspnError, fetchEspnLeague } from "@/lib/espn/league";
import { FantraxError, fetchFantraxLeague } from "@/lib/fantrax/league";
import { importLeague } from "@/lib/league/import";
import { isLeagueId, providerOf } from "@/lib/league/ids";
import { saveExternalLeague } from "@/lib/league/save-external";
import { runLeagueModel } from "@/lib/model/run";
import { prisma } from "@/lib/db";
import { clientIp, importRateLimited, isPublicSite, leagueCapReached } from "@/lib/public-site";
import { SleeperError } from "@/lib/sleeper/client";
import { fetchYahooLeague } from "@/lib/yahoo/league";
import { YahooError } from "@/lib/yahoo/oauth";

const Body = z.object({ leagueId: z.string().trim().refine(isLeagueId, "Invalid league ID") });

/** Import or refresh a league from Sleeper, ESPN, Yahoo or Fantrax (by the league ID's prefix). */
export async function POST(request: Request) {
  const parsed = Body.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return Response.json({ error: parsed.error.issues[0]?.message ?? "Bad request" }, { status: 400 });
  }
  const leagueId = parsed.data.leagueId;
  const provider = providerOf(leagueId);
  if (provider === "yahoo" && isPublicSite()) {
    return Response.json({ error: "Yahoo import isn't available on the public site." }, { status: 403 });
  }
  const existing = await prisma.league.findUnique({ where: { id: leagueId }, select: { name: true, totalRosters: true, lastSyncedAt: true } });
  // A league refreshed in the last 5 minutes is already current: skip the re-import.
  if (existing && Date.now() - existing.lastSyncedAt.getTime() < 5 * 60_000) {
    return Response.json({ leagueId, name: existing.name, rosters: existing.totalRosters, players: 0, recent: true });
  }
  if (importRateLimited(clientIp(request))) {
    return Response.json({ error: "Too many imports. Try again in a little while." }, { status: 429 });
  }
  if (!existing && leagueCapReached(await prisma.league.count())) {
    return Response.json({ error: "The site is at its league limit right now. Try again later." }, { status: 503 });
  }
  try {
    const result =
      provider === "espn"
        ? await saveExternalLeague(await fetchEspnLeague(leagueId))
        : provider === "yahoo"
          ? await saveExternalLeague(await fetchYahooLeague(leagueId))
          : provider === "fantrax"
          ? await saveExternalLeague(await fetchFantraxLeague(leagueId))
          : await importLeague(leagueId);
    // Values under this league's scoring, so the league page shows them right away.
    await runLeagueModel(leagueId).catch((e) => console.error("League model run failed", e));
    return Response.json(result);
  } catch (err) {
    if (err instanceof SleeperError && err.status === 404) {
      return Response.json({ error: "League not found on Sleeper." }, { status: 404 });
    }
    if (err instanceof EspnError || err instanceof FantraxError || err instanceof YahooError) {
      return Response.json({ error: err.message }, { status: err.status });
    }
    console.error("League import failed", err);
    const message = err instanceof Error ? err.message : "Import failed";
    return Response.json({ error: message }, { status: 502 });
  }
}
