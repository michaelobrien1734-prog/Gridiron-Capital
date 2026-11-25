/** Breakout Player Detector data (reads our DB only). */
import { MODEL_CONFIG } from "@/config/model";
import { prisma } from "@/lib/db";
import { ageFrom } from "@/lib/format";
import { fantasyPoints } from "@/lib/model/scoring-sql";
import { currentNbaSeason, previousSeasons } from "@/lib/model/season";
import { resolveProfile, valueMap } from "@/lib/values/queries";
import { aggregate, breakoutScore, type Line } from "./score";

export type Window = 7 | 14 | 30;
const DAY = 86_400_000;
const MIN_BASELINE_GAMES = 3;
const LAST_SEASON_WEIGHT = 0.5; // a game last season counts half as much as one this season

export async function breakouts(opts: { leagueId: string | null; window: Window; mode: "dynasty" | "redraft" }) {
  const season = currentNbaSeason();
  const [lastSeason] = previousSeasons(season, 1);
  const profile = await resolveProfile(opts.leagueId);
  const [values, league] = await Promise.all([
    valueMap(profile),
    opts.leagueId ? prisma.league.findUnique({ where: { id: opts.leagueId }, include: { users: true, rosters: { include: { players: true } } } }) : null,
  ]);
  const scoring = league && league.scoringType === "POINTS" ? (league.scoringSettings as Record<string, number>) : MODEL_CONFIG.defaultScoring;

  const players = await prisma.player.findMany({ where: { active: true, nbaId: { not: null } } });
  const byNba = new Map(players.map((p) => [p.nbaId!, p]));
  const logs = await prisma.playerGameLog.findMany({
    where: { season: { in: [season, lastSeason] }, min: { gt: 0 } },
    orderBy: { gameDate: "asc" },
  });
  const latest = logs.filter((l) => l.season === season).reduce((m, l) => (l.gameDate > m ? l.gameDate : m), new Date(0));
  const windowStart = new Date(latest.getTime() - (opts.window - 1) * DAY);
  const starts = { 7: new Date(latest.getTime() - 6 * DAY), 14: new Date(latest.getTime() - 13 * DAY), 30: new Date(latest.getTime() - 29 * DAY) };

  // Opportunity: minutes per game of currently Out/IR players, by team + primary position.
  const curMpg = new Map<number, { min: number; n: number }>();
  for (const l of logs) {
    if (l.season !== season) continue;
    const e = curMpg.get(l.nbaId) ?? { min: 0, n: 0 };
    e.min += l.min;
    e.n += 1;
    curMpg.set(l.nbaId, e);
  }
  const freed = new Map<string, { minutes: number; names: string[] }>();
  for (const p of players) {
    const st = (p.injuryStatus ?? "").toLowerCase();
    if (!p.team || !(st === "out" || st === "ir")) continue;
    const m = curMpg.get(p.nbaId!);
    if (!m || m.n < 2) continue;
    const pos = values.get(p.sleeperId)?.position ?? p.primaryPosition ?? p.position ?? "";
    const key = `${p.team}|${pos}`;
    const e = freed.get(key) ?? { minutes: 0, names: [] };
    e.minutes += m.min / m.n;
    e.names.push(p.fullName);
    freed.set(key, e);
  }

  const ownerOf = new Map<string, string>();
  if (league) {
    const userBy = new Map(league.users.map((u) => [u.userId, u]));
    for (const r of league.rosters) {
      const u = r.ownerId ? userBy.get(r.ownerId) : undefined;
      for (const p of r.players) ownerOf.set(p.playerId, u?.teamName || u?.displayName || `Team ${r.rosterId}`);
    }
  }

  const byPlayer = new Map<number, typeof logs>();
  for (const l of logs) {
    if (!byPlayer.has(l.nbaId)) byPlayer.set(l.nbaId, []);
    byPlayer.get(l.nbaId)!.push(l);
  }

  const toLine = (l: (typeof logs)[number]): Line => ({ min: l.min, fp: fantasyPoints(l, scoring), fga: l.fga, fta: l.fta, tov: l.tov });
  const rows = [];
  for (const [nbaId, pl] of byPlayer) {
    const p = byNba.get(nbaId);
    if (!p) continue;
    const recentLogs = pl.filter((l) => l.season === season && l.gameDate >= windowStart);
    if (!recentLogs.length) continue;
    const base = pl.filter((l) => l.season === lastSeason || l.gameDate < windowStart);
    const baseWeights = base.map((l) => (l.season === lastSeason ? LAST_SEASON_WEIGHT : 1));
    if (base.length < MIN_BASELINE_GAMES) continue;
    const recent = aggregate(recentLogs.map(toLine));
    if (recent.mpg < 10) continue;
    const baseline = aggregate(base.map(toLine), baseWeights);
    const v = values.get(p.sleeperId);
    const position = v?.position ?? p.primaryPosition ?? p.position ?? "";
    const opp = p.team ? freed.get(`${p.team}|${position}`) : undefined;
    const age = ageFrom(p.birthDate);
    const s = breakoutScore(recent, baseline, {
      freedMinutes: opp ? opp.minutes : 0,
      age,
      mode: opts.mode,
      opportunityNames: opp?.names.filter((n) => n !== p.fullName),
    });
    // All three windows' minutes deltas for the trend columns.
    const trend = ([7, 14, 30] as const).map((w) => {
      const lines = pl.filter((l) => l.season === season && l.gameDate >= starts[w]).map(toLine);
      const a = aggregate(lines);
      return { window: w, games: a.games, mpgDelta: lines.length ? a.mpg - baseline.mpg : null, fpgDelta: lines.length ? a.fpg - baseline.fpg : null };
    });
    rows.push({
      sleeperId: p.sleeperId,
      nbaId: p.nbaId,
      name: p.fullName,
      team: p.team,
      position,
      age,
      injuryStatus: p.injuryStatus,
      dynastyValue: v?.dynastyValue ?? 0,
      redraftValue: v?.redraftValue ?? 0,
      rosteredBy: league ? ownerOf.get(p.sleeperId) ?? null : undefined,
      recent,
      baseline,
      trend,
      ...s,
    });
  }
  rows.sort((a, b) => b.score - a.score || b.deltas.fpg - a.deltas.fpg);
  return {
    league: league ? { id: league.id, name: league.name, scoringType: league.scoringType } : null,
    latestGame: latest,
    windowStart,
    rows,
  };
}
