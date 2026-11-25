import { describe, expect, it } from "vitest";
import { calibrateWeeklyK, leagueFormat, lockInCurve, lockInMultiplier, shrinkMultiplier, weeklyAvailability } from "@/lib/model/lockin";
import { lockInWeek } from "@/lib/schedule/core";

describe("Lock-In format detection", () => {
  it("game_mode 1 = Lock-In, otherwise standard", () => {
    expect(leagueFormat({ game_mode: 1 })).toBe("lockin");
    expect(leagueFormat({ game_mode: 0 })).toBe("standard");
    expect(leagueFormat({})).toBe("standard");
  });
});

describe("optimal-stopping value", () => {
  const steady = [0.95, 1, 1.05, 1, 0.98, 1.02];
  const boom = [0.4, 0.6, 1.0, 1.0, 1.4, 1.6];

  it("one game = the average; more games = more upside", () => {
    expect(lockInMultiplier(boom, 1)).toBeCloseTo(1, 6);
    expect(lockInMultiplier(boom, 3)).toBeGreaterThan(lockInMultiplier(boom, 2));
    expect(lockInMultiplier(boom, 2)).toBeGreaterThan(1);
  });

  it("boom-or-bust players gain more than steady ones", () => {
    expect(lockInMultiplier(boom, 3.4)).toBeGreaterThan(lockInMultiplier(steady, 3.4));
    expect(lockInMultiplier(steady, 3.4)).toBeLessThan(1.05);
  });

  it("matches the hand-computed DP: V2 = E[max(X, V1)]", () => {
    // V1 = 1; V2 = mean(max(x,1)) = (1+1+1+1+1.4+1.6)/6 = 7/6
    expect(lockInMultiplier(boom, 2)).toBeCloseTo(7 / 6, 6);
  });

  it("interpolates fractional games and builds a curve", () => {
    const v3 = lockInMultiplier(boom, 3);
    const v4 = lockInMultiplier(boom, 4);
    expect(lockInMultiplier(boom, 3.5)).toBeCloseTo((v3 + v4) / 2, 6);
    const curve = lockInCurve(boom, 5);
    expect(curve).toHaveLength(5);
    for (let i = 1; i < 5; i++) expect(curve[i]).toBeGreaterThanOrEqual(curve[i - 1]);
  });

  it("shrinks small samples toward the typical boost", () => {
    expect(shrinkMultiplier(1.6, 1.27, 0, 20)).toBeCloseTo(1.27, 6);
    expect(shrinkMultiplier(1.6, 1.27, 1000, 20)).toBeGreaterThan(1.59);
  });
});

describe("weekly availability", () => {
  it("playing at least one game a week is likelier than any single game", () => {
    expect(weeklyAvailability(0.6, 2)).toBeCloseTo(0.84, 6);
    expect(weeklyAvailability(1, 2)).toBe(1);
    expect(weeklyAvailability(0, 3)).toBe(0);
  });

  it("calibrates k to match observed weekly shares", () => {
    const k = 1.8;
    const pairs = [0.5, 0.7, 0.9, 0.95].map((g) => ({ gameShare: g, weekShare: weeklyAvailability(g, k) }));
    expect(calibrateWeeklyK(pairs)).toBeCloseTo(k, 3);
  });
});

describe("Lock-In week", () => {
  const p = (id: string, eligible: string[], perGame: number, days: string[], curve = [1, 1.2, 1.3, 1.35, 1.4]) => ({
    id, eligible, perGame, curve, weeklyAvailability: 1, days: new Set(days),
  });

  it("each starter counts once; extra games only raise the boost", () => {
    const players = [p("a", ["C"], 30, ["d1", "d2", "d3"]), p("b", ["C"], 30, ["d1"]), p("c", ["PG"], 20, [])];
    const w = lockInWeek(players, ["C", "PG"], ["d1", "d2", "d3"]);
    expect(w.starters.has("a")).toBe(true); // 3 games → 30 × 1.3 beats b's 30 × 1.0
    expect(w.starters.has("b")).toBe(false); // only one C slot
    expect(w.starters.has("c")).toBe(false); // no games this week
    expect(w.projected).toBeCloseTo(39, 6);
  });
});
