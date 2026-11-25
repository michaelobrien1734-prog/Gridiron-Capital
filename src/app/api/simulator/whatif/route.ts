import { isLeagueId } from "@/lib/league/ids";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { simulateLeague } from "@/lib/sim/league";
import { summarize } from "@/lib/sim/service";

const Body = z.object({
  leagueId: z.string().refine(isLeagueId),
  moves: z.array(z.object({ playerId: z.string().regex(/^\w{1,12}$/), toRosterId: z.number().int() })).min(1).max(20),
});

/** Re-run the season simulation with players moved between rosters (what-if trade). */
export async function POST(request: Request) {
  const parsed = Body.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return Response.json({ error: "Bad request" }, { status: 400 });
  const { leagueId, moves } = parsed.data;
  const league = await prisma.league.findUnique({
    where: { id: leagueId },
    include: { users: true, rosters: { include: { players: true } } },
  });
  if (!league) return Response.json({ error: "League not found" }, { status: 404 });

  const active = new Map(
    league.rosters.map((r) => [r.rosterId, r.players.filter((p) => p.slot === "STARTER" || p.slot === "BENCH").map((p) => p.playerId)]),
  );
  const owner = new Map(league.rosters.flatMap((r) => r.players.map((p) => [p.playerId, r.rosterId])));
  for (const m of moves) {
    const from = owner.get(m.playerId);
    if (from == null || !active.has(m.toRosterId)) return Response.json({ error: `Invalid move for player ${m.playerId}` }, { status: 400 });
    active.set(from, active.get(from)!.filter((id) => id !== m.playerId));
    active.get(m.toRosterId)!.push(m.playerId);
  }

  const [base, after] = await Promise.all([simulateLeague(leagueId), simulateLeague(leagueId, { rosterOverrides: active })]);
  if (!base || !after) return Response.json({ error: "Simulation unavailable" }, { status: 503 });
  const userBy = new Map(league.users.map((u) => [u.userId, u]));
  const names = Object.fromEntries(
    league.rosters.map((r) => {
      const u = r.ownerId ? userBy.get(r.ownerId) : undefined;
      return [r.rosterId, u?.teamName || u?.displayName || `Team ${r.rosterId}`];
    }),
  );
  const before = new Map(summarize(base, names).map((t) => [t.rosterId, t]));
  return Response.json({
    runs: after.runs,
    teams: summarize(after, names).map((t) => {
      const b = before.get(t.rosterId)!;
      return { rosterId: t.rosterId, name: t.name, before: { playoff: b.playoff, champ: b.champ, wins: b.expectedWins }, after: { playoff: t.playoff, champ: t.champ, wins: t.expectedWins } };
    }),
  });
}
