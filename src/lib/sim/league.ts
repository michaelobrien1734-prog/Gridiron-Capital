/** Builds simulator inputs for a league from our DB and runs the season simulation (cached). */
import { prisma } from "@/lib/db";
import { starterSlots, type SlotCounts } from "@/lib/league/roster-slots";
import { leagueFormat } from "@/lib/model/lockin";
import { lockInWeek, usableStarts, type LineupPlayer, type LockInPlayer } from "@/lib/schedule/core";
import { loadSchedule, playoffWeeks, todayEastern } from "@/lib/schedule/service";
import { resolveProfile, valueMap } from "@/lib/values/queries";
import { simulateSeason, type SimGame, type TeamResult } from "./season";

export const SIM_RUNS = 10_000;
const CV_DEFAULT = 0.12;
const CV_MIN = 0.07;
const CV_MAX = 0.25;

/** Within-team week-to-week coefficient of variation from completed weeks (shrunk toward the default). */
export function estimateCv(weekly: Map<number, number[]>): number {
  const cvs: number[] = [];
  for (const pts of weekly.values()) {
    const xs = pts.filter((p) => p > 0);
    if (xs.length < 2) continue;
    const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
    const sd = Math.sqrt(xs.reduce((a, b) => a + (b - mean) ** 2, 0) / (xs.length - 1));
    cvs.push(sd / mean);
  }
  if (!cvs.length) return CV_DEFAULT;
  const observed = cvs.reduce((a, b) => a + b, 0) / cvs.length;
  const weeks = Math.max(...[...weekly.values()].map((v) => v.length));
  const w = Math.min(1, weeks / 10); // trust observed variance more as weeks accumulate
  return Math.min(CV_MAX, Math.max(CV_MIN, w * observed + (1 - w) * CV_DEFAULT));
}

export interface LeagueSim {
  leagueId: string;
  runs: number;
  generatedAt: string;
  lastScoredWeek: number;
  currentWeek: number;
  remainingGames: number;
  cv: number;
  /** cv for the rest of the current week (fewer days left → relatively noisier remainder) */
  currentWeekCv: number;
  /** points already scored this week, by roster */
  banked: Record<number, number>;
  /** days left in the current week (0 = the week's games are over) */
  currentWeekDaysLeft: number;
  playoffTeams: number;
  playoffWeeks: number[];
  results: TeamResult[];
  projectedWeekly: Record<number, Record<number, number>>; // rosterId -> week -> points
  assumptions: string[];
}

const cache = new Map<string, { at: number; sim: LeagueSim }>();
const TTL_MS = 10 * 60 * 1000;

/**
 * @param rosterOverrides optional what-if rosters (rosterId -> player ids) for trade scenarios
 */
export async function simulateLeague(
  leagueId: string,
  opts: { rosterOverrides?: Map<number, string[]>; runs?: number } = {},
): Promise<LeagueSim | null> {
  const key = `${leagueId}|${opts.rosterOverrides ? JSON.stringify([...opts.rosterOverrides]) : ""}|${opts.runs ?? SIM_RUNS}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.sim;

  const [league, schedule] = await Promise.all([
    prisma.league.findUnique({ where: { id: leagueId }, include: { rosters: { include: { players: { include: { player: true } } } } } }),
    loadSchedule(),
  ]);
  if (!league || !schedule) return null;
  const settings = league.settings as Record<string, unknown>;
  const lastScored = Number(settings.last_scored_leg ?? 0);
  const currentWeek = Number(settings.leg ?? lastScored + 1);
  const playoffStart = Number(settings.playoff_week_start ?? 0);
  const pWeeks = playoffWeeks(settings);
  const playoffTeams = Number(settings.playoff_teams ?? 0);
  const slots = starterSlots(league.slotCounts as SlotCounts);
  const values = await valueMap(await resolveProfile(leagueId));
  const today = todayEastern();

  const playerById = new Map(league.rosters.flatMap((r) => r.players.map((rp) => [rp.playerId, rp.player])));
  const lineupOf = (ids: string[]): LineupPlayer[] =>
    ids.map((id) => {
      const p = playerById.get(id);
      const v = values.get(id);
      return {
        id,
        eligible: p?.fantasyPositions ?? [],
        fpg: (v?.mid[0] ?? 0) * (v?.availability[0] ?? 1),
        days: (p?.team && schedule.byTeam.get(p.team)) || new Set<string>(),
      };
    });
  const format = leagueFormat(settings);
  /** Lock-In: per-game average = weekly (3.4-game) projection ÷ the player's Lock-In multiplier. */
  const lockInOf = (ids: string[]): LockInPlayer[] =>
    ids.map((id) => {
      const p = playerById.get(id);
      const v = values.get(id);
      const mult = v?.lockIn?.multiplier ?? 1;
      return {
        id,
        eligible: p?.fantasyPositions ?? [],
        perGame: (v?.mid[0] ?? 0) / mult,
        curve: v?.lockIn?.curve ?? [1, 1, 1, 1, 1],
        weeklyAvailability: v?.availability[0] ?? 1,
        days: (p?.team && schedule.byTeam.get(p.team)) || new Set<string>(),
      };
    });
  const rosterIds = new Map(
    league.rosters.map((r) => [
      r.rosterId,
      opts.rosterOverrides?.get(r.rosterId) ?? r.players.filter((p) => p.slot === "STARTER" || p.slot === "BENCH").map((p) => p.playerId),
    ]),
  );

  // Projected weekly points per team (whole week, or the rest of the current week).
  const projectedWeekly: Record<number, Record<number, number>> = {};
  const neededWeeks = new Set<number>([...pWeeks]);
  for (let w = currentWeek; w < (playoffStart || 99) && w <= schedule.weeks.length; w++) neededWeeks.add(w);
  for (const [rid, ids] of rosterIds) {
    const lp = lineupOf(ids);
    const li = lockInOf(ids);
    projectedWeekly[rid] = {};
    for (const w of neededWeeks) {
      const wk = schedule.weeks.find((x) => x.week === w);
      if (!wk) continue;
      if (format === "lockin") {
        // Full-week Lock-In score; the current week is adjusted for points already locked below.
        projectedWeekly[rid][w] = lockInWeek(li, slots, wk.days).projected;
      } else {
        const days = w === currentWeek ? wk.days.filter((d) => d >= today) : wk.days;
        projectedWeekly[rid][w] = usableStarts(lp, slots, days).projected;
      }
    }
  }

  const matchups = await prisma.matchup.findMany({ where: { leagueId } });
  const weekly = new Map<number, number[]>();
  for (const m of matchups) {
    if (m.week > lastScored || m.points == null) continue;
    if (!weekly.has(m.rosterId)) weekly.set(m.rosterId, []);
    weekly.get(m.rosterId)!.push(m.points);
  }
  const cv = estimateCv(weekly);
  const banked = new Map(matchups.filter((m) => m.week === currentWeek).map((m) => [m.rosterId, m.points ?? 0]));
  const curWk = schedule.weeks.find((x) => x.week === currentWeek);
  const currentWeekDaysLeft = curWk ? curWk.days.filter((d) => d >= today).length : 7;
  const remainingShare = currentWeekDaysLeft / 7;
  const currentWeekCv = cv / Math.sqrt(Math.max(0.15, remainingShare));
  if (format === "lockin") {
    // Lock-In current week: the remaining upside is the gap between the full-week projection and
    // what's already on the board, scaled by how much of the week is left.
    for (const [rid] of rosterIds) {
      const full = projectedWeekly[rid][currentWeek] ?? 0;
      projectedWeekly[rid][currentWeek] = Math.max(0, full - (banked.get(rid) ?? 0)) * remainingShare;
    }
  }

  // Remaining regular-season games from Sleeper's schedule (pairs sharing a matchup_id).
  const games: SimGame[] = [];
  const byWeek = new Map<number, typeof matchups>();
  for (const m of matchups) {
    if (m.week <= lastScored || (playoffStart && m.week >= playoffStart) || m.matchupId == null) continue;
    if (!byWeek.has(m.week)) byWeek.set(m.week, []);
    byWeek.get(m.week)!.push(m);
  }
  for (const [week, ms] of byWeek) {
    const groups = new Map<number, number[]>();
    for (const m of ms) groups.set(m.matchupId!, [...(groups.get(m.matchupId!) ?? []), m.rosterId]);
    for (const pair of groups.values()) if (pair.length === 2) games.push({ week, a: pair[0], b: pair[1] });
  }

  const results = simulateSeason({
    teams: league.rosters.map((r) => ({ rosterId: r.rosterId, wins: r.wins, losses: r.losses, ties: r.ties, pointsFor: r.fpts ?? 0 })),
    games,
    mu: (rid, w) => projectedWeekly[rid]?.[w] ?? 0,
    banked: (rid, w) => (w === currentWeek ? banked.get(rid) ?? 0 : 0),
    cv: (rid, w) => (w === currentWeek ? currentWeekCv : cv), // fewer days left: relatively noisier remainder
    playoffTeams,
    playoffWeeks: pWeeks,
    n: opts.runs ?? SIM_RUNS,
  });

  const sim: LeagueSim = {
    leagueId,
    runs: opts.runs ?? SIM_RUNS,
    generatedAt: new Date().toISOString(),
    lastScoredWeek: lastScored,
    currentWeek,
    remainingGames: games.length,
    cv,
    currentWeekCv,
    banked: Object.fromEntries(banked),
    currentWeekDaysLeft,
    playoffTeams,
    playoffWeeks: pWeeks,
    results,
    projectedWeekly,
    assumptions: [
      format === "lockin"
        ? `Lock-In league: each starter scores one game a week. A team's weekly points = its best lineup of players' Lock-In values (average game × the boost from picking the best of that week's games × the chance he plays). IR/taxi excluded.`
        : `Each team's weekly points = projected FP/G × availability for every start its best daily lineup can make (current rosters; IR/taxi excluded).`,
      `Week-to-week randomness: normal with a ${Math.round(cv * 100)}% coefficient of variation, measured from this league's completed weeks (shrunk toward 12% while few weeks are played).`,
      `Standings tiebreak: points for. Playoffs: top ${playoffTeams}, single elimination, byes to the top seeds, one week per round (weeks ${pWeeks.join(", ")}).`,
      `The current week adds the points already scored to a projection of the remaining days.`,
      `Trades, waiver pickups and new injuries after today are not simulated.`,
      `Weeks follow Monday–Sunday. Games not yet scheduled (e.g. NBA Cup knockout rounds) are missing, so those weeks project low for every team.`,
      league.scoringType !== "POINTS" ? "This is a category league: points are a proxy for category strength." : "",
    ].filter(Boolean),
  };
  cache.set(key, { at: Date.now(), sim });
  return sim;
}
