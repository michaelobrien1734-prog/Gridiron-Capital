/** Breakout Player Detector data (reads our DB only). */
import { MODEL_CONFIG } from "@/config/model";
import { prisma } from "@/lib/db";
import { ageFrom } from "@/lib/format";
import { fantasyPoints } from "@/lib/model/scoring-sql";
import { currentNflSeason, previousSeasons } from "@/lib/model/season";
import { resolveProfile, valueMap } from "@/lib/values/queries";
import { aggregate, breakoutScore, type Line } from "./score";

/** Window in weeks. */
export type Window = 2 | 4 | 6;
const MIN_BASELINE_GAMES = 3;
const LAST_SEASON_WEIGHT = 0.5; // a game last season counts half as much as one this season

export async function breakouts(opts: { leagueId: string | null; window: Window; mode: "dynasty" | "redraft" }) {
  const season = currentNflSeason();
  const [lastSeason] = previousSeasons(season, 1);
  const profile = await resolveProfile(opts.leagueId);
  const [values, league] = await Promise.all([
    valueMap(profile),
    opts.leagueId ? prisma.league.findUnique({ where: { id: opts.leagueId }, include: { users: true, rosters: { include: { players: true } } } }) : null,
  ]);
  const scoring = league && league.scoringType === "POINTS" ? (league.scoringSettings as Record<string, number>) : MODEL_CONFIG.defaultScoring;

  const players = await prisma.player.findMany({ where: { active: true, gsisId: { not: null } } });
  const byGsis = new Map(players.map((p) => [p.gsisId!, p]));
  const logs = await prisma.playerGameLog.findMany({
    where: { season: { in: [season, lastSeason] } },
    orderBy: [{ season: "asc" }, { week: "asc" }],
  });
  const cur = logs.filter((l) => l.season === season);
  const latestWeek = cur.reduce((m, l) => Math.max(m, l.week), 0);
  const latestGame = cur.reduce((m, l) => (l.gameDate > m ? l.gameDate : m), new Date(0));
  const firstWeek = Math.max(1, latestWeek - opts.window + 1);
  const windowStart = cur.filter((l) => l.week >= firstWeek).reduce((m, l) => (l.gameDate < m ? l.gameDate : m), latestGame);

  // Opportunity: snap share of currently Out/IR players, by team + position.
  const curSnap = new Map<string, { snap: number; n: number }>();
  for (const l of cur) {
    const e = curSnap.get(l.gsisId) ?? { snap: 0, n: 0 };
    e.snap += (l.snapPct ?? 0) * 100;
    e.n += 1;
    curSnap.set(l.gsisId, e);
  }
  const freed = new Map<string, { snaps: number; names: string[] }>();
  for (const p of players) {
    const st = (p.injuryStatus ?? "").toLowerCase();
    if (!p.team || !["out", "ir", "pup", "doubtful"].includes(st)) continue;
    const m = curSnap.get(p.gsisId!);
    if (!m || m.n < 2) continue;
    const pos = values.get(p.sleeperId)?.position ?? p.position ?? "";
    const key = `${p.team}|${pos}`;
    const e = freed.get(key) ?? { snaps: 0, names: [] };
    e.snaps += m.snap / m.n;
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

  const byPlayer = new Map<string, typeof logs>();
  for (const l of logs) {
    if (!byPlayer.has(l.gsisId)) byPlayer.set(l.gsisId, []);
    byPlayer.get(l.gsisId)!.push(l);
  }

  const toLine = (l: (typeof logs)[number]): Line => ({
    snap: (l.snapPct ?? 0) * 100,
    fp: fantasyPoints(l, scoring),
    opps: l.rushAtt + l.targets + (l.position === "QB" ? l.passAtt / 3 : 0),
  });
  const inWindow = (l: (typeof logs)[number], w: number) => l.season === season && l.week >= Math.max(1, latestWeek - w + 1);
  const rows = [];
  for (const [gsisId, pl] of byPlayer) {
    const p = byGsis.get(gsisId);
    if (!p) continue;
    const recentLogs = pl.filter((l) => inWindow(l, opts.window));
    if (!recentLogs.length) continue;
    const base = pl.filter((l) => !inWindow(l, opts.window));
    const baseWeights = base.map((l) => (l.season === lastSeason ? LAST_SEASON_WEIGHT : 1));
    if (base.length < MIN_BASELINE_GAMES) continue;
    const recent = aggregate(recentLogs.map(toLine));
    if (recent.snap < 25) continue;
    const baseline = aggregate(base.map(toLine), baseWeights);
    const v = values.get(p.sleeperId);
    const position = v?.position ?? p.position ?? "";
    if (!["QB", "RB", "WR", "TE"].includes(position)) continue;
    const opp = p.team ? freed.get(`${p.team}|${position}`) : undefined;
    const age = ageFrom(p.birthDate);
    const s = breakoutScore(recent, baseline, {
      freedSnaps: opp ? opp.snaps : 0,
      age,
      mode: opts.mode,
      opportunityNames: opp?.names.filter((n) => n !== p.fullName),
    });
    // All three windows' snap-share deltas for the trend columns.
    const trend = ([2, 4, 6] as const).map((w) => {
      const lines = pl.filter((l) => inWindow(l, w)).map(toLine);
      const a = aggregate(lines);
      return { window: w, games: a.games, snapDelta: lines.length ? a.snap - baseline.snap : null, fpgDelta: lines.length ? a.fpg - baseline.fpg : null };
    });
    rows.push({
      sleeperId: p.sleeperId,
      gsisId: p.gsisId,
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
    latestGame,
    latestWeek,
    firstWeek,
    windowStart,
    rows,
  };
}
