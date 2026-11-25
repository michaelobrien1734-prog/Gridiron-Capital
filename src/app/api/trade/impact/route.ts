import { isLeagueId } from "@/lib/league/ids";
import { z } from "zod";
import { getLeagueView } from "@/lib/league/queries";

const Body = z.object({
  leagueId: z.string().refine(isLeagueId),
  moves: z.array(z.object({ assetId: z.string().max(80), toRosterId: z.number().int() })).max(40),
});

/** Power-ranking ranks for every team before and after a proposed trade. */
export async function POST(request: Request) {
  const parsed = Body.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return Response.json({ error: "Bad request" }, { status: 400 });
  const { leagueId, moves } = parsed.data;
  const [before, after] = await Promise.all([getLeagueView(leagueId), getLeagueView(leagueId, moves)]);
  if (!before || !after) return Response.json({ error: "League not found" }, { status: 404 });
  const afterBy = new Map(after.teams.map((t) => [t.rosterId, t]));
  return Response.json({
    teams: before.teams.map((t) => ({
      rosterId: t.rosterId,
      name: t.teamName,
      before: { ...t.outlook.ranks, label: t.outlook.label },
      after: { ...afterBy.get(t.rosterId)!.outlook.ranks, label: afterBy.get(t.rosterId)!.outlook.label },
    })),
  });
}
