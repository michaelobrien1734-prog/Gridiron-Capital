/**
 * Rivalries from imported head-to-head games. Pure functions.
 *
 * Rivalry score (0-100), every part shown:
 *   Volume     35 — number of meetings (full at 8)
 *   Closeness  30 — average margin relative to a typical score (full when margin → 0, none at ≥ 20%)
 *   Balance    20 — how even the series is
 *   Playoffs   15 — playoff meetings (full at 2)
 *
 * Upset: the winner entered the week with a season win% at least 0.250 lower than the loser
 * (both with 2+ games played).
 */
import { winPctBefore, type Game } from "./games";

export interface Meeting {
  season: string;
  week: number;
  kind: Game["kind"];
  titleGame: boolean;
  aPts: number; // from the perspective of manager A
  bPts: number;
  winner: "a" | "b" | "tie";
  margin: number;
  upset: boolean;
}

export interface Rivalry {
  a: string;
  b: string;
  meetings: Meeting[];
  aWins: number;
  bWins: number;
  ties: number;
  aPoints: number;
  bPoints: number;
  avgMargin: number;
  closest: Meeting | null;
  blowout: Meeting | null;
  upsets: number;
  playoffMeetings: number;
  streak: { who: "a" | "b" | null; length: number };
  score: number;
  parts: { volume: number; closeness: number; balance: number; playoffs: number };
}

const UPSET_GAP = 0.25;

export function rivalry(games: Game[], a: string, b: string, pctBefore = winPctBefore(games)): Rivalry {
  const meetings: Meeting[] = games
    .filter((g) => (g.a === a && g.b === b) || (g.a === b && g.b === a))
    .map((g) => {
      const flip = g.a !== a;
      const aPts = flip ? g.bPts : g.aPts;
      const bPts = flip ? g.aPts : g.bPts;
      const wp = pctBefore.get(g);
      const pa = flip ? wp?.b : wp?.a;
      const pb = flip ? wp?.a : wp?.b;
      const winner = aPts > bPts ? "a" : bPts > aPts ? "b" : "tie";
      const upset =
        pa != null && pb != null &&
        ((winner === "a" && pb - pa >= UPSET_GAP) || (winner === "b" && pa - pb >= UPSET_GAP));
      return { season: g.season, week: g.week, kind: g.kind, titleGame: g.titleGame, aPts, bPts, winner, margin: Math.abs(aPts - bPts), upset } as Meeting;
    });

  const aWins = meetings.filter((m) => m.winner === "a").length;
  const bWins = meetings.filter((m) => m.winner === "b").length;
  const ties = meetings.length - aWins - bWins;
  const aPoints = meetings.reduce((s, m) => s + m.aPts, 0);
  const bPoints = meetings.reduce((s, m) => s + m.bPts, 0);
  const avgMargin = meetings.length ? meetings.reduce((s, m) => s + m.margin, 0) / meetings.length : 0;
  const avgScore = meetings.length ? (aPoints + bPoints) / (2 * meetings.length) : 0;
  const byMargin = [...meetings].sort((x, y) => x.margin - y.margin);

  let streak: Rivalry["streak"] = { who: null, length: 0 };
  for (let i = meetings.length - 1; i >= 0; i--) {
    const w = meetings[i].winner;
    if (w === "tie") break;
    if (streak.who == null) streak = { who: w, length: 1 };
    else if (streak.who === w) streak.length++;
    else break;
  }

  const n = meetings.length;
  const playoffMeetings = meetings.filter((m) => m.kind === "playoff").length;
  const parts = {
    volume: 35 * Math.min(1, n / 8),
    closeness: n && avgScore ? 30 * Math.max(0, 1 - avgMargin / (0.2 * avgScore)) : 0,
    balance: n ? 20 * (1 - Math.abs(aWins - bWins) / n) : 0,
    playoffs: 15 * Math.min(1, playoffMeetings / 2),
  };
  return {
    a, b, meetings, aWins, bWins, ties, aPoints, bPoints, avgMargin,
    closest: byMargin[0] ?? null,
    blowout: byMargin[byMargin.length - 1] ?? null,
    upsets: meetings.filter((m) => m.upset).length,
    playoffMeetings,
    streak,
    score: Math.round(parts.volume + parts.closeness + parts.balance + parts.playoffs),
    parts,
  };
}

/** Every pair of managers who have played each other, best rivalries first. */
export function allRivalries(games: Game[]): Rivalry[] {
  const pct = winPctBefore(games);
  const pairs = new Set<string>();
  for (const g of games) pairs.add([g.a, g.b].sort().join("|"));
  return [...pairs]
    .map((p) => {
      const [a, b] = p.split("|");
      return rivalry(games, a, b, pct);
    })
    .sort((x, y) => y.score - x.score || x.avgMargin - y.avgMargin);
}
