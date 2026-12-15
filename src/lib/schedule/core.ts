/**
 * NFL schedule math. Pure functions.
 *
 * Fantasy weeks are NFL weeks (Sleeper NFL week = NFL regular-season week). Each player plays at
 * most one game a week (none on his bye), so a week's projection is: projected FP/G × availability
 * × his opponent's matchup multiplier for his position.
 *
 * Matchup multiplier: fantasy points a defense allows per game to a position, relative to the league
 * average, shrunk toward 1.0 by `priorGames` (a few games say little).
 */
import { canFillSlot } from "@/lib/league/roster-slots";

export interface Game {
  gameId: string;
  week: number;
  date: string; // "YYYY-MM-DD" (US Eastern)
  home: string;
  away: string;
  final: boolean;
}

export interface TeamWeek {
  opponent: string;
  home: boolean;
  date: string;
  final: boolean;
}

/** team -> week -> game (absent = bye). */
export function teamWeeks(games: Game[]): Map<string, Map<number, TeamWeek>> {
  const m = new Map<string, Map<number, TeamWeek>>();
  const add = (team: string, week: number, tw: TeamWeek) => {
    if (!m.has(team)) m.set(team, new Map());
    m.get(team)!.set(week, tw);
  };
  for (const g of games) {
    add(g.home, g.week, { opponent: g.away, home: true, date: g.date, final: g.final });
    add(g.away, g.week, { opponent: g.home, home: false, date: g.date, final: g.final });
  }
  return m;
}

/** Bye week of each team (the regular-season week it doesn't play). */
export function byeWeeks(byTeam: Map<string, Map<number, TeamWeek>>, weeks: number[]): Map<string, number | null> {
  return new Map([...byTeam.entries()].map(([team, w]) => [team, weeks.find((n) => !w.has(n)) ?? null]));
}

export interface AllowedRow {
  defense: string;
  position: string;
  gameId: string;
  fp: number;
}

/**
 * Matchup multipliers by defense and position: FP allowed per game ÷ league average, shrunk toward
 * 1.0 with `priorGames` pseudo-games. Returns key `${defense}|${position}`.
 */
export function defenseMultipliers(rows: AllowedRow[], priorGames = 4) {
  const perGame = new Map<string, Map<string, number>>(); // key -> gameId -> fp
  for (const r of rows) {
    const key = `${r.defense}|${r.position}`;
    if (!perGame.has(key)) perGame.set(key, new Map());
    const g = perGame.get(key)!;
    g.set(r.gameId, (g.get(r.gameId) ?? 0) + r.fp);
  }
  const byPos = new Map<string, { total: number; games: number }>();
  const allowed = new Map<string, { avg: number; games: number }>();
  for (const [key, games] of perGame) {
    const pos = key.split("|")[1];
    const total = [...games.values()].reduce((a, b) => a + b, 0);
    allowed.set(key, { avg: total / games.size, games: games.size });
    const e = byPos.get(pos) ?? { total: 0, games: 0 };
    e.total += total;
    e.games += games.size;
    byPos.set(pos, e);
  }
  const out = new Map<string, { mult: number; allowedPg: number; games: number }>();
  for (const [key, a] of allowed) {
    const pos = key.split("|")[1];
    const p = byPos.get(pos)!;
    const leagueAvg = p.games ? p.total / p.games : 0;
    const raw = leagueAvg > 0 ? a.avg / leagueAvg : 1;
    out.set(key, { mult: (a.games * raw + priorGames) / (a.games + priorGames), allowedPg: a.avg, games: a.games });
  }
  return out;
}

/** Plain-language matchup grade from a multiplier. */
export function matchupGrade(mult: number): "great" | "good" | "neutral" | "tough" | "brutal" {
  if (mult >= 1.15) return "great";
  if (mult >= 1.05) return "good";
  if (mult > 0.95) return "neutral";
  if (mult > 0.85) return "tough";
  return "brutal";
}

export interface WeekPlayer {
  id: string;
  eligible: string[]; // fantasy positions
  /** Projected points this week (0 on a bye). */
  pts: number;
}

/**
 * Best lineup for one week: fill the starter slots with the highest-projected eligible players.
 * Max-cardinality bipartite matching (Kuhn), trying better players first so ties favor them.
 */
export function bestLineup(players: WeekPlayer[], slots: string[]) {
  const ordered = players.filter((p) => p.pts > 0).sort((a, b) => b.pts - a.pts);
  const slotOwner: (WeekPlayer | null)[] = slots.map(() => null);
  const tryAssign = (p: WeekPlayer, seen: Set<number>): boolean => {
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
  for (const p of ordered) tryAssign(p, new Set());
  const starters = slotOwner.filter((p): p is WeekPlayer => !!p);
  return {
    starters: new Set(starters.map((p) => p.id)),
    bySlot: slots.map((slot, i) => ({ slot, id: slotOwner[i]?.id ?? null })),
    projected: starters.reduce((s, p) => s + p.pts, 0),
    emptySlots: slotOwner.filter((p) => !p).length,
  };
}

/** Points a free agent adds to a roster's best lineup this week. */
export function streamerValue(roster: WeekPlayer[], candidate: WeekPlayer, slots: string[]) {
  const base = bestLineup(roster, slots);
  const withHim = bestLineup([...roster, candidate], slots);
  return { addedPoints: withHim.projected - base.projected, wouldStart: withHim.starters.has(candidate.id) };
}
