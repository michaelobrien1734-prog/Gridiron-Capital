/** Championship Simulator page data. */
import { prisma } from "@/lib/db";
import { getLeagueView } from "@/lib/league/queries";
import { simulateLeague, type LeagueSim } from "./league";
import { simError, winProbability } from "./matchup";

export function summarize(sim: LeagueSim, names: Record<number, string>) {
  return sim.results
    .map((r) => ({
      rosterId: r.rosterId,
      name: names[r.rosterId] ?? `Team ${r.rosterId}`,
      expectedWins: r.expectedWins,
      expectedRank: r.expectedRank,
      playoff: r.playoffOdds,
      bye: r.byeOdds,
      finals: r.finalsOdds,
      champ: r.champOdds,
      champErr: simError(r.champOdds, sim.runs),
      finish: r.finish,
    }))
    .sort((a, b) => b.champ - a.champ || a.expectedRank - b.expectedRank);
}

export async function simulatorView(leagueId: string) {
  const league = await getLeagueView(leagueId);
  if (!league) return null;
  const sim = league.sim ?? (await simulateLeague(leagueId));
  if (!sim) return null;
  const byRoster = new Map(league.teams.map((t) => [t.rosterId, t]));
  const teams = summarize(sim, league.nameByRoster).map((t) => ({
    ...t,
    record: byRoster.get(t.rosterId)?.record,
    avatar: byRoster.get(t.rosterId)?.avatar ?? null,
    owner: byRoster.get(t.rosterId)?.ownerName ?? null,
  }));
  const avatarOf = (rid: number) => byRoster.get(rid)?.avatar ?? null;

  // This week's matchups with closed-form win probabilities (banked points + rest-of-week projection).
  const ms = await prisma.matchup.findMany({ where: { leagueId, week: sim.currentWeek } });
  const groups = new Map<number, number[]>();
  for (const m of ms) if (m.matchupId != null) groups.set(m.matchupId, [...(groups.get(m.matchupId) ?? []), m.rosterId]);
  const matchups = [...groups.values()]
    .filter((g) => g.length === 2)
    .map(([a, b]) => {
      const muA = sim.projectedWeekly[a]?.[sim.currentWeek] ?? 0;
      const muB = sim.projectedWeekly[b]?.[sim.currentWeek] ?? 0;
      const bankA = sim.banked?.[a] ?? 0;
      const bankB = sim.banked?.[b] ?? 0;
      return {
        a: { rosterId: a, name: league.nameByRoster[a], avatar: avatarOf(a), record: byRoster.get(a)?.record, banked: bankA, projectedFinal: bankA + muA },
        b: { rosterId: b, name: league.nameByRoster[b], avatar: avatarOf(b), record: byRoster.get(b)?.record, banked: bankB, projectedFinal: bankB + muB },
        pA: winProbability(muA, muB, sim.currentWeekCv, sim.currentWeekCv, bankA, bankB),
      };
    });

  return {
    league: { id: league.id, name: league.name, scoringType: league.scoringType, lastSyncedAt: league.lastSyncedAt },
    sim,
    teams,
    matchups,
    rosters: league.teams.map((t) => ({
      rosterId: t.rosterId,
      name: t.teamName,
      avatar: t.avatar,
      players: t.players.filter((p) => p.slot !== "TAXI").map((p) => ({ sleeperId: p.sleeperId, gsisId: p.gsisId, team: p.team, name: p.name, position: p.position, value: p.redraftValue ?? 0 })),
    })),
  };
}
