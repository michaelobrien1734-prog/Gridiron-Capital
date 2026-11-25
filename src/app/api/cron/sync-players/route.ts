import { syncSleeperPlayers } from "@/lib/sleeper/players-cache";

/**
 * Daily Sleeper /players/nba refresh. Vercel Cron calls this with
 * `Authorization: Bearer $CRON_SECRET`. Add ?force=1 to bypass the 24h guard.
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  const force = new URL(request.url).searchParams.get("force") === "1";
  const result = await syncSleeperPlayers({ force });
  return Response.json(result);
}
