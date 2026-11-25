/** Draft Pick Value Predictor data (reads our DB + the cached season simulation). */
import { MODEL_CONFIG } from "@/config/model";
import { prisma } from "@/lib/db";
import { getLeagueView } from "@/lib/league/queries";
import { currentNbaSeason, seasonStartYear } from "@/lib/model/season";
import { pickCurves, valueMap } from "@/lib/values/queries";
import { nearestByValue, predictPick } from "./predict";

export async function pickPredictor(leagueId: string) {
  const league = await getLeagueView(leagueId);
  if (!league) return null;
  const [curves, values] = await Promise.all([pickCurves(league.valueProfile), valueMap(league.valueProfile)]);
  const n = league.teams.length;
  const nextSeason = String(seasonStartYear(currentNbaSeason()) + 1);

  // Ranked players for "worth about the same as…" comparisons.
  const ranked = [...values.values()].filter((v) => v.overallRank <= MODEL_CONFIG.rankings.rankedPlayerCount);
  const names = new Map(
    (await prisma.player.findMany({ where: { sleeperId: { in: ranked.map((r) => r.sleeperId) } }, select: { sleeperId: true, nbaId: true, fullName: true, team: true } }))
      .map((p) => [p.sleeperId, p]),
  );
  const comparables = ranked.map((r) => ({ sleeperId: r.sleeperId, nbaId: names.get(r.sleeperId)?.nbaId ?? null, team: names.get(r.sleeperId)?.team ?? null, name: names.get(r.sleeperId)?.fullName ?? r.sleeperId, value: r.dynastyValue }));

  const picks = league.teams.flatMap((t) =>
    t.picks.map((p) => {
      const curve = curves[p.season] ?? [];
      const pred = predictPick(curve, p.round, p.dist);
      return {
        key: `${p.season}-${p.round}-${p.originalRosterId}`,
        season: p.season,
        round: p.round,
        label: p.label,
        basis: p.basis,
        owner: t.teamName,
        ownerRosterId: t.rosterId,
        original: league.nameByRoster[p.originalRosterId],
        originalRosterId: p.originalRosterId,
        dist: p.dist,
        ...pred,
        equivalents: nearestByValue(comparables, pred.expectedValue, 3),
      };
    }),
  );
  picks.sort((a, b) => b.expectedValue - a.expectedValue);

  const portfolio = league.teams
    .map((t) => {
      const mine = picks.filter((p) => p.ownerRosterId === t.rosterId);
      return {
        rosterId: t.rosterId,
        name: t.teamName,
        label: t.outlook.label,
        count: mine.length,
        firsts: mine.filter((p) => p.round === 1).length,
        expected: mine.reduce((s, p) => s + p.expectedValue, 0),
        upside: mine.reduce((s, p) => s + p.upside, 0),
        downside: mine.reduce((s, p) => s + p.downside, 0),
        picks: mine,
        playerValue: t.playerValue,
      };
    })
    .sort((a, b) => b.expected - a.expected);

  // Projected next-draft order (simulated): P(slot) per original team.
  const order = league.sim
    ? league.teams
        .map((t) => {
          const r = league.sim!.results.find((x) => x.rosterId === t.rosterId)!;
          const dist = [...r.finish].reverse();
          return { rosterId: t.rosterId, name: t.teamName, record: t.record, dist, expectedSlot: dist.reduce((s, p, i) => s + p * (i + 1), 0) };
        })
        .sort((a, b) => a.expectedSlot - b.expectedSlot)
    : null;

  return {
    league: { id: league.id, name: league.name, teams: n },
    nextSeason,
    curves,
    picks,
    portfolio,
    order,
    sim: league.sim ? { runs: league.sim.runs, generatedAt: league.sim.generatedAt, assumptions: league.sim.assumptions } : null,
    classStrength: MODEL_CONFIG.picks.classStrength,
    yearDiscount: MODEL_CONFIG.picks.yearDiscount,
  };
}
