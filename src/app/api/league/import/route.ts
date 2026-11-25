import { z } from "zod";
import { importLeague } from "@/lib/league/import";
import { runLeagueModel } from "@/lib/model/run";
import { SleeperError } from "@/lib/sleeper/client";

const Body = z.object({ leagueId: z.string().trim().regex(/^\d{6,25}$/, "Invalid Sleeper league ID") });

/** Import or refresh a league from Sleeper. */
export async function POST(request: Request) {
  const parsed = Body.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return Response.json({ error: parsed.error.issues[0]?.message ?? "Bad request" }, { status: 400 });
  }
  try {
    const result = await importLeague(parsed.data.leagueId);
    // Values under this league's scoring, so the league page shows them right away.
    await runLeagueModel(parsed.data.leagueId).catch((e) => console.error("League model run failed", e));
    return Response.json(result);
  } catch (err) {
    if (err instanceof SleeperError && err.status === 404) {
      return Response.json({ error: "League not found on Sleeper." }, { status: 404 });
    }
    console.error("League import failed", err);
    const message = err instanceof Error ? err.message : "Import failed";
    return Response.json({ error: message }, { status: 502 });
  }
}
