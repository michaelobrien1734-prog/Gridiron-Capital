import { describe, expect, it } from "vitest";
import { aggregate, ageFactor, breakoutScore } from "@/lib/breakouts/score";
import { depthChartBeneficiaries, severity, withWithoutSplits } from "@/lib/injuries/impact";
import {
  backToBacks,
  fantasyWeeks,
  gamesPerDay,
  mondayOf,
  offNights,
  streamerValue,
  teamDays,
  usableStarts,
  weekOf,
  type LineupPlayer,
} from "@/lib/schedule/core";
import { playoffWeeks } from "@/lib/schedule/service";

describe("fantasy weeks", () => {
  it("run Monday–Sunday with week 1 containing opening night (matches Sleeper: week 5 on 2026-11-19)", () => {
    expect(mondayOf("2026-10-20")).toBe("2026-10-19");
    const weeks = fantasyWeeks("2026-10-20", 10);
    expect(weeks[0]).toMatchObject({ week: 1, start: "2026-10-19", end: "2026-10-25" });
    expect(weekOf("2026-11-19", weeks)?.week).toBe(5);
  });

  it("playoff weeks: one week per round", () => {
    expect(playoffWeeks({ playoff_week_start: 18, playoff_teams: 6 })).toEqual([18, 19, 20]);
    expect(playoffWeeks({ playoff_week_start: 20, playoff_teams: 4 })).toEqual([20, 21]);
  });
});

describe("schedule features", () => {
  const games = [
    { date: "2026-11-16", home: "BOS", away: "NYK" },
    { date: "2026-11-17", home: "BOS", away: "MIA" },
    { date: "2026-11-19", home: "LAL", away: "BOS" },
    { date: "2026-11-19", home: "DEN", away: "PHX" },
  ];
  const week = fantasyWeeks("2026-10-20", 6)[4];

  it("counts back-to-backs and off-nights", () => {
    const byTeam = teamDays(games);
    expect(backToBacks(byTeam.get("BOS")!, week.days)).toEqual(["2026-11-17"]);
    expect(offNights(gamesPerDay(games), week.days, 1)).toEqual(["2026-11-16", "2026-11-17"]);
  });
});

const lp = (id: string, eligible: string[], fpg: number, days: string[]): LineupPlayer => ({ id, eligible, fpg, days: new Set(days) });

describe("usable starts (daily lineup optimizer)", () => {
  it("fills slots by eligibility and counts wasted games", () => {
    const players = [lp("c1", ["C"], 30, ["d1", "d2"]), lp("c2", ["C"], 20, ["d1"]), lp("g1", ["PG"], 25, ["d1"])];
    const r = usableStarts(players, ["C", "PG"], ["d1", "d2"]);
    expect(r.starts.get("c1")).toBe(2);
    expect(r.starts.get("c2")).toBe(0); // only one C slot; better C starts
    expect(r.wasted).toBe(1);
    expect(r.projected).toBe(30 * 2 + 25);
  });

  it("uses flex slots to start more players (max matching)", () => {
    // G can go to PG or SG; the optimizer must place the SG-only player in SG.
    const players = [lp("a", ["PG", "SG"], 30, ["d"]), lp("b", ["SG"], 20, ["d"])];
    expect(usableStarts(players, ["PG", "SG"], ["d"]).totalStarts).toBe(2);
  });

  it("values a streamer by the starts he adds on open days", () => {
    const roster = [lp("c1", ["C"], 30, ["d1"])];
    const sv = streamerValue(roster, lp("s", ["C"], 15, ["d1", "d2"]), ["C"], ["d1", "d2"]);
    expect(sv.addedStarts).toBe(1); // only d2 is open
    expect(sv.addedPoints).toBe(15);
  });
});

describe("injury impact", () => {
  const lines = [
    // game g1: star plays 34, bench 10; g2/g3: star out, bench 28
    { gameId: "g1", playerId: "star", min: 34, fp: 40 },
    { gameId: "g1", playerId: "bench", min: 10, fp: 6 },
    { gameId: "g2", playerId: "bench", min: 28, fp: 22 },
    { gameId: "g3", playerId: "bench", min: 30, fp: 24 },
  ];
  it("compares teammates with vs without the injured player", () => {
    const [s] = withWithoutSplits(["g1", "g2", "g3"], lines, "star", ["star", "bench"]);
    expect(s.playerId).toBe("bench");
    expect(s.gamesWith).toBe(1);
    expect(s.gamesWithout).toBe(2);
    expect(s.mpgDelta).toBeCloseTo(19, 5);
    expect(s.fpgDelta).toBeCloseTo(17, 5);
  });

  it("projects the next men up on the depth chart", () => {
    const out = depthChartBeneficiaries(
      { playerId: "x", depthPosition: "PG", depthOrder: 1, mpg: 30 },
      [
        { playerId: "y", depthPosition: "PG", depthOrder: 2 },
        { playerId: "z", depthPosition: "PG", depthOrder: 3 },
        { playerId: "w", depthPosition: "C", depthOrder: 1 },
      ],
    );
    expect(out.map((o) => o.playerId)).toEqual(["y", "z"]);
    expect(out[0].projectedExtraMinutes).toBe(18);
  });

  it("orders statuses by severity", () => {
    expect(severity("Out")).toBeGreaterThan(severity("DTD"));
    expect(severity(null)).toBe(0);
  });
});

describe("breakout score", () => {
  const base = aggregate([{ min: 20, fp: 15, fga: 8, fta: 2, tov: 1 }, { min: 20, fp: 15, fga: 8, fta: 2, tov: 1 }]);
  const hot = aggregate([
    { min: 30, fp: 25, fga: 14, fta: 4, tov: 2 },
    { min: 30, fp: 25, fga: 14, fta: 4, tov: 2 },
    { min: 30, fp: 25, fga: 14, fta: 4, tov: 2 },
  ]);

  it("rewards rising minutes, production and usage, and explains why", () => {
    const s = breakoutScore(hot, base, { freedMinutes: 0, age: 22, mode: "redraft" });
    expect(s.score).toBeGreaterThan(70);
    expect(s.components.minutes).toBe(35);
    expect(s.reasons.some((r) => r.startsWith("Minutes up"))).toBe(true);
  });

  it("is 0 for a flat player and scales down tiny samples", () => {
    expect(breakoutScore(base, base, { freedMinutes: 0, age: 22, mode: "redraft" }).score).toBe(0);
    const oneGame = aggregate([{ min: 30, fp: 25, fga: 14, fta: 4, tov: 2 }]);
    const s1 = breakoutScore(oneGame, base, { freedMinutes: 0, age: 22, mode: "redraft" }).score;
    const s3 = breakoutScore(hot, base, { freedMinutes: 0, age: 22, mode: "redraft" }).score;
    expect(s1).toBeLessThan(s3);
  });

  it("dynasty mode discounts older breakouts; opportunity counts", () => {
    const young = breakoutScore(hot, base, { freedMinutes: 0, age: 22, mode: "dynasty" }).score;
    const old = breakoutScore(hot, base, { freedMinutes: 0, age: 31, mode: "dynasty" }).score;
    expect(old).toBeLessThan(young);
    expect(ageFactor(31)).toBeLessThan(ageFactor(22));
    const withOpp = breakoutScore(base, base, { freedMinutes: 30, age: 22, mode: "redraft" });
    expect(withOpp.components.opportunity).toBe(10);
  });
});
