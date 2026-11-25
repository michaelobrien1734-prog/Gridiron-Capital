import { sleeper, SleeperError } from "@/lib/sleeper/client";

/** Look up a Sleeper username and list their NBA leagues for the current season. */
export async function GET(request: Request) {
  const username = new URL(request.url).searchParams.get("username")?.trim();
  if (!username || !/^[A-Za-z0-9_.-]{2,40}$/.test(username)) {
    return Response.json({ error: "Enter a valid Sleeper username." }, { status: 400 });
  }
  try {
    const [user, state] = await Promise.all([sleeper.user(username), sleeper.nbaState()]);
    const leagues = await sleeper.userLeagues(user.user_id, state.season);
    return Response.json({
      user: { userId: user.user_id, displayName: user.display_name },
      season: state.season,
      leagues: leagues.map((l) => ({
        leagueId: l.league_id,
        name: l.name,
        season: l.season,
        totalRosters: l.total_rosters,
        status: l.status,
        dynasty: l.settings?.type === 2,
      })),
    });
  } catch (err) {
    if (err instanceof SleeperError && err.status === 404) {
      return Response.json({ error: `No Sleeper user named "${username}".` }, { status: 404 });
    }
    console.error("User lookup failed", err);
    return Response.json({ error: "Could not reach Sleeper." }, { status: 502 });
  }
}
