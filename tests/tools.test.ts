import { describe, expect, it } from "vitest";
import { aggregate, ageFactor, breakoutScore } from "@/lib/breakouts/score";
import { depthChartBeneficiaries, severity, withWithoutSplits } from "@/lib/injuries/impact";
import {
  bestLineup,
  byeWeeks,
  defenseMultipliers,
  matchupGrade,
  streamerValue,
  teamWeeks,
  type Game,
  type WeekPlayer,
} from "@/lib/schedule/core";
import { playoffWeeks } from "@/lib/schedule/service";

const game = (week: number, away: string, home: string, final = false): Game => ({
  gameId: `${week}_${away}_${home}`, week, date: `2026-09-${String(6 + week).padStart(2, "0")}`, home, away, final,
});

describe("NFL weeks", () => {
  const games = [game(1, "BUF", "KC"), game(1, "DAL", "PHI"), game(2, "KC", "DAL"), game(2, "PHI", "BUF"), game(3, "KC", "PHI")];
  const byTeam = teamWeeks(games);

  it("maps each team's opponent by week and finds its bye", () => {
    expect(byTeam.get("KC")!.get(2)).toMatchObject({ opponent: "DAL", home: false });
    const byes = byeWeeks(byTeam, [1, 2, 3]);
    expect(byes.get("KC")).toBeNull();
    expect(byes.get("BUF")).toBe(3);
  });

  it("playoff weeks: one week per round", () => {
    expect(playoffWeeks({ playoff_week_start: 15, playoff_teams: 6 })).toEqual([15, 16, 17]);
    expect(playoffWeeks({ playoff_week_start: 15, playoff_teams: 4 })).toEqual([15, 16]);
  });
});

describe("matchup multipliers", () => {
  // Two WR defenses: SOFT allows 40 FP a game to WRs, HARD 20; league average 30.
  const rows = [1, 2, 3, 4].flatMap((g) => [
    { defense: "SOFT", position: "WR", gameId: `s${g}`, fp: 40 },
    { defense: "HARD", position: "WR", gameId: `h${g}`, fp: 20 },
  ]);
  it("compares FP allowed with the league average, shrunk toward 1", () => {
    const m = defenseMultipliers(rows, 4);
    // raw 40/30 = 1.333, 4 games + 4 prior games → 1.167
    expect(m.get("SOFT|WR")!.mult).toBeCloseTo(1 + 1 / 6, 3);
    expect(m.get("HARD|WR")!.mult).toBeCloseTo(1 - 1 / 6, 3);
    expect(m.get("SOFT|WR")!.allowedPg).toBe(40);
  });
  it("grades matchups", () => {
    expect(matchupGrade(1.2)).toBe("great");
    expect(matchupGrade(1)).toBe("neutral");
    expect(matchupGrade(0.8)).toBe("brutal");
  });
});

describe("weekly lineup optimizer", () => {
  const slots = ["QB", "RB", "WR", "FLEX", "SUPER_FLEX"];
  const p = (id: string, pos: string, pts: number): WeekPlayer => ({ id, eligible: [pos], pts });

  it("fills dedicated slots, then flexes, with the best players", () => {
    const r = bestLineup([p("q1", "QB", 20), p("q2", "QB", 18), p("r1", "RB", 15), p("r2", "RB", 12), p("w1", "WR", 14), p("w2", "WR", 5)], slots);
    expect([...r.starters].sort()).toEqual(["q1", "q2", "r1", "r2", "w1"]);
    expect(r.projected).toBe(79);
    expect(r.emptySlots).toBe(0);
  });

  it("players on bye (0 points) don't start, leaving a hole", () => {
    const r = bestLineup([p("q1", "QB", 0), p("r1", "RB", 15), p("w1", "WR", 14)], slots);
    expect(r.starters.has("q1")).toBe(false);
    expect(r.emptySlots).toBe(3); // QB, FLEX and SUPER_FLEX
  });

  it("values a pickup by the points he adds to the lineup", () => {
    const roster = [p("q1", "QB", 20), p("r1", "RB", 15), p("w1", "WR", 14), p("w2", "WR", 6)];
    const v = streamerValue(roster, p("q2", "QB", 16), slots);
    expect(v.wouldStart).toBe(true);
    expect(v.addedPoints).toBe(16); // fills the empty superflex
    const full = [...roster, p("q2", "QB", 16)];
    expect(streamerValue(full, p("w3", "WR", 3), slots).wouldStart).toBe(false);
  });
});

describe("injury impact", () => {
  // Snap share (%) per game: g1 the starter plays 90 and the backup 15; g2/g3 the starter is out.
  const lines = [
    { gameId: "g1", playerId: "star", min: 90, fp: 20 },
    { gameId: "g1", playerId: "bench", min: 15, fp: 2 },
    { gameId: "g2", playerId: "bench", min: 70, fp: 14 },
    { gameId: "g3", playerId: "bench", min: 80, fp: 16 },
  ];
  it("compares teammates with vs without the injured player", () => {
    const [s] = withWithoutSplits(["g1", "g2", "g3"], lines, "star", ["star", "bench"]);
    expect(s.playerId).toBe("bench");
    expect(s.gamesWith).toBe(1);
    expect(s.gamesWithout).toBe(2);
    expect(s.mpgDelta).toBeCloseTo(60, 5);
    expect(s.fpgDelta).toBeCloseTo(13, 5);
  });

  it("projects the next men up on the depth chart", () => {
    const out = depthChartBeneficiaries(
      { playerId: "x", depthPosition: "RB", depthOrder: 1, mpg: 70 },
      [
        { playerId: "y", depthPosition: "RB", depthOrder: 2 },
        { playerId: "z", depthPosition: "RB", depthOrder: 3 },
        { playerId: "w", depthPosition: "WR", depthOrder: 1 },
      ],
    );
    expect(out.map((o) => o.playerId)).toEqual(["y", "z"]);
    expect(out[0].projectedExtraMinutes).toBe(49);
  });

  it("orders statuses by severity", () => {
    expect(severity("IR")).toBeGreaterThan(severity("Questionable"));
    expect(severity("Doubtful")).toBeGreaterThan(severity("Questionable"));
    expect(severity(null)).toBe(0);
  });
});

describe("breakout score", () => {
  const line = (snap: number, fp: number, opps: number) => ({ snap, fp, opps });
  const base = aggregate([line(45, 7, 5), line(45, 7, 5), line(45, 7, 5)]);
  const hot = aggregate([line(80, 16, 12), line(80, 16, 12), line(80, 16, 12)]);

  it("rewards a rising snap share, production and volume, and explains why", () => {
    const s = breakoutScore(hot, base, { freedSnaps: 0, age: 22, mode: "redraft" });
    expect(s.score).toBeGreaterThan(75);
    expect(s.components.snaps).toBe(30);
    expect(s.reasons.some((r) => r.startsWith("Snap share up"))).toBe(true);
  });

  it("is 0 for a flat player and scales down one-game samples", () => {
    expect(breakoutScore(base, base, { freedSnaps: 0, age: 22, mode: "redraft" }).score).toBe(0);
    const oneGame = aggregate([line(80, 16, 12)]);
    const s1 = breakoutScore(oneGame, base, { freedSnaps: 0, age: 22, mode: "redraft" }).score;
    const s3 = breakoutScore(hot, base, { freedSnaps: 0, age: 22, mode: "redraft" }).score;
    expect(s1).toBeLessThan(s3);
  });

  it("dynasty mode discounts older breakouts; opportunity counts", () => {
    const young = breakoutScore(hot, base, { freedSnaps: 0, age: 22, mode: "dynasty" }).score;
    const old = breakoutScore(hot, base, { freedSnaps: 0, age: 30, mode: "dynasty" }).score;
    expect(old).toBeLessThan(young);
    expect(ageFactor(30)).toBeLessThan(ageFactor(22));
    const withOpp = breakoutScore(base, base, { freedSnaps: 70, age: 22, mode: "redraft" });
    expect(withOpp.components.opportunity).toBe(10);
  });
});
