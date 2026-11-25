/**
 * Schedule math. Pure functions; dates are "YYYY-MM-DD" strings (US Eastern game dates).
 *
 * Fantasy weeks: Sleeper NBA scoring periods run Monday–Sunday, with week 1 being the week that
 * contains opening night (verified: Sleeper reported week 5 on Thu 2026-11-19 with opening night
 * Tue 2026-10-20). Extended weeks (e.g. around the All-Star break) are not modeled.
 */
import { canFillSlot } from "@/lib/league/roster-slots";

export interface Game {
  date: string;
  home: string;
  away: string;
}

export interface Week {
  week: number;
  start: string; // Monday
  end: string; // Sunday
  days: string[];
}

const DAY = 86_400_000;
export const toDate = (s: string) => new Date(`${s}T00:00:00Z`);
export const fmt = (d: Date) => d.toISOString().slice(0, 10);
export const addDays = (s: string, n: number) => fmt(new Date(toDate(s).getTime() + n * DAY));

/** Monday on or before a date. */
export function mondayOf(s: string): string {
  const d = toDate(s);
  const dow = (d.getUTCDay() + 6) % 7; // Mon=0 .. Sun=6
  return addDays(s, -dow);
}

export function fantasyWeeks(openingNight: string, count: number): Week[] {
  const first = mondayOf(openingNight);
  return Array.from({ length: count }, (_, i) => {
    const start = addDays(first, 7 * i);
    return { week: i + 1, start, end: addDays(start, 6), days: Array.from({ length: 7 }, (_, d) => addDays(start, d)) };
  });
}

export function weekOf(date: string, weeks: Week[]): Week | undefined {
  return weeks.find((w) => date >= w.start && date <= w.end);
}

/** Games per NBA team per day. */
export function teamDays(games: Game[]): Map<string, Set<string>> {
  const m = new Map<string, Set<string>>();
  for (const g of games) {
    for (const t of [g.home, g.away]) {
      if (!m.has(t)) m.set(t, new Set());
      m.get(t)!.add(g.date);
    }
  }
  return m;
}

export function gamesPerDay(games: Game[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const g of games) m.set(g.date, (m.get(g.date) ?? 0) + 1);
  return m;
}

/** Days within [days] on which the team plays the day after another game (second night of a back-to-back). */
export function backToBacks(days: Set<string>, within: string[]): string[] {
  return within.filter((d) => days.has(d) && days.has(addDays(d, -1)));
}

/** Off-nights: days with at most `maxGames` NBA games (fewer lineup conflicts, easier to use every game). */
export function offNights(perDay: Map<string, number>, within: string[], maxGames: number): string[] {
  return within.filter((d) => (perDay.get(d) ?? 0) > 0 && (perDay.get(d) ?? 0) <= maxGames);
}

export interface LineupPlayer {
  id: string;
  eligible: string[]; // fantasy positions
  fpg: number; // projected fantasy points per game (incl. availability)
  days: Set<string>; // days his NBA team plays
}

/**
 * Daily lineup optimizer: on each day, fill the starter slots with players who have a game.
 * Max-cardinality bipartite matching (Kuhn), trying better players first so ties favor them.
 * Returns starts per player and the started list per day.
 */
export function usableStarts(players: LineupPlayer[], slots: string[], days: string[]) {
  const starts = new Map<string, number>(players.map((p) => [p.id, 0]));
  const games = new Map<string, number>(players.map((p) => [p.id, days.filter((d) => p.days.has(d)).length]));
  const byDay: { date: string; started: string[]; benched: string[] }[] = [];
  let projected = 0;

  for (const date of days) {
    const playing = players.filter((p) => p.days.has(date)).sort((a, b) => b.fpg - a.fpg);
    const slotOwner: (LineupPlayer | null)[] = slots.map(() => null);
    const tryAssign = (p: LineupPlayer, seen: Set<number>): boolean => {
      for (let s = 0; s < slots.length; s++) {
        if (seen.has(s) || !canFillSlot(slots[s], p.eligible)) continue;
        seen.add(s);
        if (!slotOwner[s] || tryAssign(slotOwner[s]!, seen)) {
          slotOwner[s] = p;
          return true;
        }
      }
      return false;
    };
    for (const p of playing) tryAssign(p, new Set());
    const started = slotOwner.filter((p): p is LineupPlayer => !!p);
    for (const p of started) {
      starts.set(p.id, (starts.get(p.id) ?? 0) + 1);
      projected += p.fpg;
    }
    const startedIds = new Set(started.map((p) => p.id));
    byDay.push({ date, started: [...startedIds], benched: playing.filter((p) => !startedIds.has(p.id)).map((p) => p.id) });
  }

  const totalStarts = [...starts.values()].reduce((a, b) => a + b, 0);
  const totalGames = [...games.values()].reduce((a, b) => a + b, 0);
  return { starts, games, byDay, totalStarts, totalGames, wasted: totalGames - totalStarts, projected };
}

/** Marginal value of adding a free agent: extra starts and projected points over the given days. */
export function streamerValue(roster: LineupPlayer[], candidate: LineupPlayer, slots: string[], days: string[]) {
  const base = usableStarts(roster, slots, days);
  const withHim = usableStarts([...roster, candidate], slots, days);
  return {
    addedStarts: withHim.totalStarts - base.totalStarts,
    addedPoints: withHim.projected - base.projected,
    hisStarts: withHim.starts.get(candidate.id) ?? 0,
  };
}

export interface LockInPlayer {
  id: string;
  eligible: string[];
  /** Expected points of an average single game (before choosing the best one). */
  perGame: number;
  /** Lock-In multiplier by number of games this week: curve[n-1]. */
  curve: number[];
  /** Chance he plays at least one game this week. */
  weeklyAvailability: number;
  days: Set<string>;
}

/**
 * Lock-In week: each starting slot scores ONE locked game. A player's weekly value is his per-game
 * average × the optimal-stopping boost for his number of games, × the chance he plays at all.
 * The best eligible players fill the slots (games only add chances, not points).
 */
export function lockInWeek(players: LockInPlayer[], slots: string[], days: string[]) {
  const games = new Map(players.map((p) => [p.id, days.filter((d) => p.days.has(d)).length]));
  const weekly = new Map(
    players.map((p) => {
      const n = games.get(p.id)!;
      return [p.id, n > 0 ? p.perGame * (p.curve[Math.min(n, p.curve.length) - 1] ?? 1) * p.weeklyAvailability : 0];
    }),
  );
  const asLineup: LineupPlayer[] = players
    .filter((p) => games.get(p.id)! > 0)
    .map((p) => ({ id: p.id, eligible: p.eligible, fpg: weekly.get(p.id)!, days: new Set(["week"]) }));
  const r = usableStarts(asLineup, slots, ["week"]);
  const starters = new Set(r.byDay[0]?.started ?? []);
  return { games, weekly, starters, projected: r.projected };
}
