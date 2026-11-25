/** Everything the player deep-dive page needs, read from our DB only. */
import { MODEL_CONFIG } from "@/config/model";
import { prisma } from "@/lib/db";
import { ageFrom } from "@/lib/format";
import { buildInsights, type InsightSeason } from "@/lib/model/insights";
import { fantasyPoints } from "@/lib/model/scoring-sql";
import { currentNbaSeason, previousSeasons, seasonStartYear } from "@/lib/model/season";
import { getModelConfig } from "@/lib/model/config";
import type { PlayerDetails } from "@/lib/model/run";
import { latestSnapshotDate, playerHistory, type ProjectionJson } from "./queries";

export interface SeasonLine {
  season: string;
  team: string | null;
  gp: number;
  min: number;
  pts: number; reb: number; ast: number; stl: number; blk: number; tov: number;
  fg3m: number; fgm: number; fga: number; ftm: number; fta: number;
  tsPct: number | null;
  usgPct: number | null;
  fpg: number | null;
}

async function scoringFor(profile: string): Promise<Record<string, number>> {
  if (profile === "default") return (await getModelConfig()).defaultScoring;
  const league = await prisma.league.findUnique({ where: { id: profile }, select: { scoringType: true, scoringSettings: true } });
  if (!league || league.scoringType !== "POINTS") return MODEL_CONFIG.defaultScoring;
  return league.scoringSettings as Record<string, number>;
}

export async function getPlayerPage(sleeperId: string, profile: string) {
  const player = await prisma.player.findUnique({ where: { sleeperId } });
  if (!player) return null;

  const scoring = await scoringFor(profile);
  const current = currentNbaSeason();
  const seasons = [current, ...previousSeasons(current, 3)];

  const [statRows, logs, snapDate, history, rosterSpots] = await Promise.all([
    player.nbaId
      ? prisma.playerSeasonStats.findMany({ where: { nbaId: player.nbaId, season: { in: seasons } }, orderBy: { season: "desc" } })
      : Promise.resolve([]),
    player.nbaId
      ? prisma.playerGameLog.findMany({ where: { nbaId: player.nbaId, season: { in: seasons } }, orderBy: { gameDate: "desc" } })
      : Promise.resolve([]),
    latestSnapshotDate(profile),
    playerHistory(profile, sleeperId),
    prisma.rosterPlayer.findMany({
      where: { playerId: sleeperId },
      include: { roster: { include: { league: { select: { id: true, name: true, users: true } } } } },
    }),
  ]);

  // Fantasy points per game per season under this scoring, from game logs.
  const fpBySeason = new Map<string, { fp: number; gp: number }>();
  for (const g of logs) {
    if (g.min <= 0) continue;
    const e = fpBySeason.get(g.season) ?? { fp: 0, gp: 0 };
    e.fp += fantasyPoints(g, scoring);
    e.gp += 1;
    fpBySeason.set(g.season, e);
  }

  const seasonLines: SeasonLine[] = statRows.map((s) => {
    const fp = fpBySeason.get(s.season);
    return {
      season: s.season, team: s.team, gp: s.gp, min: s.min,
      pts: s.pts, reb: s.reb, ast: s.ast, stl: s.stl, blk: s.blk, tov: s.tov,
      fg3m: s.fg3m, fgm: s.fgm, fga: s.fga, ftm: s.ftm, fta: s.fta,
      tsPct: s.tsPct, usgPct: s.usgPct,
      fpg: fp && fp.gp ? fp.fp / fp.gp : null,
    };
  });

  const gameLog = logs
    .filter((g) => g.season === current)
    .map((g) => ({ ...g, fp: fantasyPoints(g, scoring) }));

  const snapshot = snapDate
    ? await prisma.valueSnapshot.findUnique({ where: { date_profile_sleeperId: { date: snapDate, profile, sleeperId } } })
    : null;

  // Comparable players: similar age, closest baseline production, in the same snapshot.
  const age = ageFrom(player.birthDate);
  let comps: { sleeperId: string; name: string; age: number | null; team: string | null; value: number; baselineFpg: number }[] = [];
  let baselineRank: number | null = null;
  if (snapshot && snapDate) {
    const all = await prisma.valueSnapshot.findMany({
      where: { profile, date: snapDate },
      select: { sleeperId: true, baselineFpg: true, dynastyValue: true },
    });
    baselineRank = all.filter((r) => r.baselineFpg > snapshot.baselineFpg).length + 1;
    const others = await prisma.player.findMany({
      where: { sleeperId: { in: all.map((a) => a.sleeperId).filter((id) => id !== sleeperId) } },
      select: { sleeperId: true, fullName: true, birthDate: true, team: true },
    });
    const info = new Map(others.map((o) => [o.sleeperId, o]));
    comps = all
      .filter((r) => r.sleeperId !== sleeperId && info.has(r.sleeperId))
      .map((r) => {
        const o = info.get(r.sleeperId)!;
        return { sleeperId: r.sleeperId, name: o.fullName, age: ageFrom(o.birthDate), team: o.team, value: r.dynastyValue, baselineFpg: r.baselineFpg };
      })
      .filter((c) => age == null || (c.age != null && Math.abs(c.age - age) <= 1))
      .sort((a, b) => Math.abs(a.baselineFpg - snapshot.baselineFpg) - Math.abs(b.baselineFpg - snapshot.baselineFpg))
      .slice(0, 5);
  }

  const projection = snapshot?.projection as unknown as ProjectionJson | undefined;
  const insightSeasons: InsightSeason[] = seasonLines.map((s) => ({
    season: s.season,
    team: s.team,
    gp: s.gp,
    teamGames: s.season === current ? Math.max(s.gp, 1) : 82,
    mpg: s.gp ? s.min / s.gp : 0,
    fpg: s.fpg ?? 0,
    usgPct: s.usgPct,
    tsPct: s.tsPct,
  }));
  const isRookie = (player.draftYear ?? 0) >= seasonStartYear(current) || player.yearsExp === 0;
  const details = snapshot?.details as unknown as PlayerDetails | undefined;
  const insights = projection
    ? buildInsights({
        role: details?.role ?? null,
        compNames: details?.comps.map((c) => c.name) ?? [],
        injuryNote: details?.injuryNote ?? null,
        projectedMpg: projection.mpg,
        age,
        seasons: insightSeasons,
        projectionMid: projection.mid,
        availability: projection.availability[0] ?? 1,
        baselineRank,
        injuryStatus: player.injuryStatus,
        draftPick: player.draftRound ? player.draftPick : null,
        isRookie,
      })
    : { strengths: [], risks: [] };

  // Team depth chart at his position (Sleeper), so you can see who's ahead of him.
  const depthChart = player.team && player.depthChartPosition
    ? await prisma.player.findMany({
        where: { team: player.team, depthChartPosition: player.depthChartPosition, active: true },
        orderBy: { depthChartOrder: "asc" },
        select: { sleeperId: true, nbaId: true, fullName: true, depthChartOrder: true, injuryStatus: true },
      })
    : [];

  const rosteredBy = rosterSpots.map((rp) => {
    const owner = rp.roster.league.users.find((u) => u.userId === rp.roster.ownerId);
    return {
      leagueId: rp.roster.league.id,
      leagueName: rp.roster.league.name,
      rosterId: rp.rosterId,
      teamName: owner?.teamName || owner?.displayName || `Team ${rp.rosterId}`,
      slot: rp.slot,
    };
  });

  return {
    player: { ...player, age, isRookie },
    profile,
    snapshot: snapshot ? { ...snapshot, projection: projection!, details: details! } : null,
    depthChart,
    seasonLines,
    gameLog,
    history: history.map((h) => ({ date: h.date.toISOString().slice(0, 10), rank: h.overallRank, value: h.dynastyValue, redraftRank: h.redraftRank, reconstructed: h.reconstructed })),
    comps,
    insights,
    rosteredBy,
    currentSeason: current,
  };
}

export type PlayerPageData = NonNullable<Awaited<ReturnType<typeof getPlayerPage>>>;
