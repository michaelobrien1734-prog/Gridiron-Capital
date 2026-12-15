/** Everything the player deep-dive page needs, read from our DB only. */
import { MODEL_CONFIG } from "@/config/model";
import { prisma } from "@/lib/db";
import { ageFrom } from "@/lib/format";
import { buildInsights, type InsightSeason } from "@/lib/model/insights";
import { fantasyPoints } from "@/lib/model/scoring-sql";
import { currentNflSeason, previousSeasons, seasonGames, seasonStartYear } from "@/lib/model/season";
import { getModelConfig } from "@/lib/model/config";
import type { PlayerDetails } from "@/lib/model/run";
import { latestSnapshotDate, playerHistory, type ProjectionJson } from "./queries";

export interface SeasonLine {
  season: string;
  team: string | null;
  gp: number;
  /** Average share of offensive snaps per game (0..1), null without snap data. */
  snapPct: number | null;
  passCmp: number; passAtt: number; passYds: number; passTd: number; passInt: number;
  rushAtt: number; rushYds: number; rushTd: number;
  targets: number; rec: number; recYds: number; recTd: number;
  fumLost: number;
  targetShare: number | null;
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
  const current = currentNflSeason();
  const seasons = [current, ...previousSeasons(current, 3)];

  const [statRows, logs, snapDate, history, rosterSpots, games] = await Promise.all([
    player.gsisId
      ? prisma.playerSeasonStats.findMany({ where: { gsisId: player.gsisId, season: { in: seasons } }, orderBy: { season: "desc" } })
      : Promise.resolve([]),
    player.gsisId
      ? prisma.playerGameLog.findMany({ where: { gsisId: player.gsisId, season: { in: seasons } }, orderBy: { gameDate: "desc" } })
      : Promise.resolve([]),
    latestSnapshotDate(profile),
    playerHistory(profile, sleeperId),
    prisma.rosterPlayer.findMany({
      where: { playerId: sleeperId },
      include: { roster: { include: { league: { select: { id: true, name: true, users: true } } } } },
    }),
    prisma.nflGame.findMany({ where: { season: current } }),
  ]);
  const gameBy = new Map(games.map((g) => [g.gameId, g]));

  // Fantasy points per game per season under this scoring, from game logs.
  const fpBySeason = new Map<string, { fp: number; gp: number }>();
  for (const g of logs) {
    const e = fpBySeason.get(g.season) ?? { fp: 0, gp: 0 };
    e.fp += fantasyPoints(g, scoring);
    e.gp += 1;
    fpBySeason.set(g.season, e);
  }

  const seasonLines: SeasonLine[] = statRows.map((s) => {
    const fp = fpBySeason.get(s.season);
    return {
      season: s.season, team: s.team, gp: s.gp,
      snapPct: s.snapGp ? (s.snapGames ?? 0) / s.snapGp : null,
      passCmp: s.passCmp, passAtt: s.passAtt, passYds: s.passYds, passTd: s.passTd, passInt: s.passInt,
      rushAtt: s.rushAtt, rushYds: s.rushYds, rushTd: s.rushTd,
      targets: s.targets, rec: s.rec, recYds: s.recYds, recTd: s.recTd, fumLost: s.fumLost,
      targetShare: s.targetShare,
      fpg: fp && fp.gp ? fp.fp / fp.gp : null,
    };
  });

  const gameLog = logs
    .filter((g) => g.season === current)
    .map((g) => {
      const game = gameBy.get(g.gameId);
      const home = game ? game.home === g.team : null;
      const us = game ? (home ? game.homeScore : game.awayScore) : null;
      const them = game ? (home ? game.awayScore : game.homeScore) : null;
      const result = us != null && them != null ? `${us > them ? "W" : us < them ? "L" : "T"} ${us}-${them}` : "";
      return { ...g, matchup: `${home === false ? "@" : "vs"} ${g.opponent}`, result, fp: fantasyPoints(g, scoring) };
    });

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
      select: { sleeperId: true, baselineFpg: true, dynastyValue: true, position: true },
    });
    baselineRank = all.filter((r) => r.position === snapshot.position && r.baselineFpg > snapshot.baselineFpg).length + 1;
    const others = await prisma.player.findMany({
      where: { sleeperId: { in: all.map((a) => a.sleeperId).filter((id) => id !== sleeperId) } },
      select: { sleeperId: true, fullName: true, birthDate: true, team: true },
    });
    const info = new Map(others.map((o) => [o.sleeperId, o]));
    comps = all
      .filter((r) => r.sleeperId !== sleeperId && info.has(r.sleeperId) && r.position === snapshot.position)
      .map((r) => {
        const o = info.get(r.sleeperId)!;
        return { sleeperId: r.sleeperId, name: o.fullName, age: ageFrom(o.birthDate), team: o.team, value: r.dynastyValue, baselineFpg: r.baselineFpg };
      })
      .filter((c) => age == null || (c.age != null && Math.abs(c.age - age) <= 1))
      .sort((a, b) => Math.abs(a.baselineFpg - snapshot.baselineFpg) - Math.abs(b.baselineFpg - snapshot.baselineFpg))
      .slice(0, 5);
  }

  const projection = snapshot?.projection as unknown as ProjectionJson | undefined;
  const teamGamesNow = new Set(games.filter((g) => g.gameType === "REG" && g.homeScore != null && (g.home === player.team || g.away === player.team)).map((g) => g.gameId)).size;
  const insightSeasons: InsightSeason[] = seasonLines.map((s) => ({
    season: s.season,
    team: s.team,
    gp: s.gp,
    teamGames: s.season === current ? Math.max(s.gp, teamGamesNow, 1) : seasonGames(s.season),
    snapPct: s.snapPct,
    fpg: s.fpg ?? 0,
    targetShare: s.targetShare,
    ypc: s.rushAtt >= 50 ? s.rushYds / s.rushAtt : null,
    ypa: s.passAtt >= 100 ? s.passYds / s.passAtt : null,
  }));
  const isRookie = (player.draftYear ?? 0) >= seasonStartYear(current) || player.yearsExp === 0;
  const details = snapshot?.details as unknown as PlayerDetails | undefined;
  const insights = projection
    ? buildInsights({
        position: snapshot?.position ?? player.position ?? "WR",
        role: details?.role ?? null,
        compNames: details?.comps.map((c) => c.name) ?? [],
        injuryNote: details?.injuryNote ?? null,
        projectedSnap: projection.snap,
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
        select: { sleeperId: true, fullName: true, depthChartOrder: true, injuryStatus: true },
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
