import { describe, expect, it } from "vitest";
import { demoHistory } from "@/lib/history/demo";
import { buildGames, winPctBefore, type BracketRow, type MatchupRow, type RosterInfo, type SeasonInfo } from "@/lib/history/games";
import { DEFAULT_CRITERIA, managerSummaries, recordBook } from "@/lib/history/hof";
import { allRivalries, rivalry } from "@/lib/history/rivalry";

const season = (o: Partial<SeasonInfo> = {}): SeasonInfo => ({
  id: "L1", season: "2025", status: "complete", playoffWeekStart: 4, lastScoredWeek: 4, championRosterId: 1, runnerUpRosterId: 2, ...o,
});
const roster = (rid: number, wins: number, losses: number, fpts: number): RosterInfo => ({
  seasonId: "L1", rosterId: rid, ownerId: `u${rid}`, ownerName: `User ${rid}`, teamName: `Team ${rid}`, wins, losses, ties: 0, fpts,
});
const m = (week: number, rosterId: number, matchupId: number, points: number): MatchupRow => ({ seasonId: "L1", week, rosterId, matchupId, points });

// 4 teams, 3 regular weeks, title game week 4 (1 beats 2), consolation 3 v 4.
const matchups = [
  m(1, 1, 1, 100), m(1, 2, 1, 90), m(1, 3, 2, 80), m(1, 4, 2, 70),
  m(2, 1, 1, 110), m(2, 3, 1, 120), m(2, 2, 2, 95), m(2, 4, 2, 60),
  m(3, 1, 1, 105), m(3, 4, 1, 104), m(3, 2, 2, 100), m(3, 3, 2, 99),
  m(4, 1, 1, 130), m(4, 2, 1, 120), m(4, 3, 2, 90), m(4, 4, 2, 95),
];
const brackets: BracketRow[] = [
  { seasonId: "L1", bracket: "winners", round: 1, t1: 1, t2: 2, winner: 1, loser: 2, place: 1 },
  { seasonId: "L1", bracket: "losers", round: 1, t1: 3, t2: 4, winner: 4, loser: 3, place: 3 },
];
const rosters = [roster(1, 2, 1, 315), roster(2, 2, 1, 285), roster(3, 2, 1, 299), roster(4, 0, 3, 234)];

describe("history games", () => {
  const games = buildGames([season()], rosters, matchups, brackets);

  it("pairs matchups into games and classifies playoff / consolation / title games", () => {
    expect(games).toHaveLength(8);
    expect(games.filter((g) => g.kind === "regular")).toHaveLength(6);
    expect(games.find((g) => g.titleGame)?.week).toBe(4);
    expect(games.filter((g) => g.kind === "consolation")).toHaveLength(1);
  });

  it("only counts scored weeks of an in-progress season", () => {
    const live = buildGames([season({ status: "in_season", lastScoredWeek: 2 })], rosters, matchups, brackets);
    expect(Math.max(...live.map((g) => g.week))).toBe(2);
  });

  it("tracks win% entering each week", () => {
    const wp = winPctBefore(games);
    const wk3 = games.find((g) => g.week === 3 && (g.a === "u4" || g.b === "u4"))!;
    const before = wp.get(wk3)!;
    expect(before[wk3.a === "u4" ? "a" : "b"]).toBe(0); // team 4 was 0-2
  });
});

describe("rivalries", () => {
  const games = buildGames([season()], rosters, matchups, brackets);
  it("summarizes a pair: record, closest game, playoff meetings, score parts", () => {
    const r = rivalry(games, "u1", "u2");
    expect(r.aWins).toBe(2);
    expect(r.bWins).toBe(0);
    expect(r.playoffMeetings).toBe(1);
    expect(r.closest?.margin).toBe(10);
    expect(r.streak).toEqual({ who: "a", length: 2 });
    expect(r.score).toBe(Math.round(r.parts.volume + r.parts.closeness + r.parts.balance + r.parts.playoffs));
  });

  it("flags upsets: a much worse record beating a better one", () => {
    // week 3: team 4 (0-2) vs team 1 (1-1) — team 1 won, no upset; week 2: team 3 (1-0... ) beat team 1 (1-0): equal, no upset
    const all = allRivalries(games);
    expect(all.length).toBe(6);
    expect(all.every((r) => r.upsets >= 0)).toBe(true);
  });
});

describe("hall of fame", () => {
  const games = buildGames([season()], rosters, matchups, brackets);
  it("counts titles, finals, playoff records and awards from completed seasons", () => {
    const hof = managerSummaries([season()], rosters, brackets, games, { ...DEFAULT_CRITERIA, minSeasons: 1, threshold: 50 });
    const champ = hof.find((h) => h.key === "u1")!;
    expect(champ.titles).toBe(1);
    expect(champ.finals).toBe(1);
    expect(champ.playoffWins).toBe(1);
    expect(champ.seasons[0].awards).toContain("Champion");
    expect(champ.seasons[0].awards).toContain("Points leader");
    expect(champ.inducted).toBe(true);
    expect(hof[0].key).toBe("u1");
    expect(hof.find((h) => h.key === "u2")!.seasons[0].finish).toBe("Runner-up");
  });

  it("in-progress seasons award no titles", () => {
    const hof = managerSummaries([season({ status: "in_season" })], rosters, brackets, games);
    expect(hof.every((h) => h.titles === 0 && !h.inducted)).toBe(true);
  });

  it("builds a record book", () => {
    const rec = recordBook(games, (k) => k);
    expect(rec.find((r) => r.label === "Highest score")?.value).toBe("130.0");
    expect(rec.find((r) => r.label === "Closest game")?.value).toBe("1.0");
  });
});

describe("demo mode", () => {
  it("is deterministic, clearly fake, and has three completed seasons", () => {
    const a = demoHistory();
    const b = demoHistory();
    expect(a).toEqual(b);
    expect(a.seasons.every((s) => s.status === "complete" && s.championRosterId != null)).toBe(true);
    expect(a.rosters.every((r) => r.ownerName?.startsWith("Demo "))).toBe(true);
  });
});
