import { describe, expect, it } from "vitest";
import { explainChange, pointAtOrBefore, price, signal, type SnapPoint } from "@/lib/market/signals";
import { nearestByValue, predictPick } from "@/lib/picks/predict";
import { estimateCv } from "@/lib/sim/league";
import { draftSlotDistribution, mulberry32, playBracket, rankTeams, simulateSeason } from "@/lib/sim/season";

const snap = (o: Partial<SnapPoint>): SnapPoint => ({
  date: "2026-11-01", value: 3000, rate100: 25, snap: 70, availability: 0.9, longTerm: 25, reconstructed: false, ...o,
});

describe("stock market", () => {
  it("prices values on 0-100", () => {
    expect(price(10000)).toBe(100);
    expect(price(4321)).toBeCloseTo(43.21);
  });

  it("explains a move by its biggest driver", () => {
    const d = explainChange(snap({}), snap({ value: 3600, snap: 84 }));
    expect(d[0].key).toBe("opportunity");
    expect(d[0].pct).toBeCloseTo(0.2);
  });

  it("buy low when value drops but per-snap production holds", () => {
    const s = signal(snap({}), snap({ value: 2400, availability: 0.6 }), 25);
    expect(s?.kind).toBe("buy-low");
    expect(s?.reason).toContain("injury");
  });

  it("sell high on a snap-share spike without better play, or for older risers", () => {
    expect(signal(snap({}), snap({ value: 3900, snap: 89 }), 24)?.kind).toBe("sell-high");
    expect(signal(snap({}), snap({ value: 3900, rate100: 25.8 }), 31)?.kind).toBe("sell-high");
    expect(signal(snap({}), snap({ value: 3100 }), 24)).toBeNull();
    // a small starting value is the model learning about a new player, not a spike
    expect(signal(snap({ value: 300 }), snap({ value: 3000, rate100: 37.5 }), 20)).toBeNull();
  });

  it("finds the snapshot at or before a date", () => {
    const series = [snap({ date: "2026-11-01" }), snap({ date: "2026-11-05", value: 1 }), snap({ date: "2026-11-09", value: 2 })];
    expect(pointAtOrBefore(series, "2026-11-07")?.value).toBe(1);
    expect(pointAtOrBefore(series, "2026-10-01")).toBeUndefined();
  });
});

describe("season simulator", () => {
  it("is reproducible and favors the stronger team", () => {
    const input = {
      teams: [1, 2].map((id) => ({ rosterId: id, wins: 0, losses: 0, ties: 0, pointsFor: 0 })),
      games: Array.from({ length: 10 }, (_, w) => ({ week: w + 1, a: 1, b: 2 })),
      mu: (id: number) => (id === 1 ? 600 : 500),
      cv: 0.12,
      playoffTeams: 2,
      playoffWeeks: [11],
      n: 2000,
      seed: 7,
    };
    const a = simulateSeason(input);
    const b = simulateSeason(input);
    expect(a).toEqual(b);
    const strong = a.find((r) => r.rosterId === 1)!;
    expect(strong.expectedWins).toBeGreaterThan(8);
    expect(strong.champOdds).toBeGreaterThan(0.8);
    expect(strong.finish[0]).toBeGreaterThan(0.9);
    expect(a.reduce((s, r) => s + r.champOdds, 0)).toBeCloseTo(1, 5);
  });

  it("current standings matter when nothing is left to play", () => {
    const r = simulateSeason({
      teams: [
        { rosterId: 1, wins: 9, losses: 1, ties: 0, pointsFor: 6000 },
        { rosterId: 2, wins: 1, losses: 9, ties: 0, pointsFor: 5000 },
      ],
      games: [],
      mu: () => 500,
      cv: 0.1,
      playoffTeams: 1,
      playoffWeeks: [],
      n: 100,
    });
    expect(r.find((x) => x.rosterId === 1)!.finish[0]).toBe(1);
    // reverse standings: the last-place team picks first
    expect(draftSlotDistribution(r.find((x) => x.rosterId === 2)!.finish)[0]).toBe(1);
  });

  it("ranks by wins then points, and gives the top seeds byes", () => {
    expect(rankTeams([{ rosterId: 1, wins: 5, ties: 0, pointsFor: 10 }, { rosterId: 2, wins: 5, ties: 0, pointsFor: 20 }])).toEqual([2, 1]);
    // 6 teams: seeds 1 and 2 have byes and the higher score always wins → seed 1 champion
    const seeds = [1, 2, 3, 4, 5, 6];
    const { champion, finalists } = playBracket(seeds, [18, 19, 20], (id) => 100 - id);
    expect(champion).toBe(1);
    expect(finalists.sort()).toEqual([1, 2]);
  });

  it("estimates week-to-week variance, shrunk toward the default early", () => {
    expect(estimateCv(new Map())).toBeCloseTo(0.12);
    const cv = estimateCv(new Map([[1, [500, 600, 550, 450]], [2, [600, 610, 590, 605]]]));
    expect(cv).toBeGreaterThan(0.07);
    expect(cv).toBeLessThan(0.25);
    expect(mulberry32(1)()).toBe(mulberry32(1)());
  });
});

describe("draft pick predictor", () => {
  const curve = [3000, 2500, 2000, 1500, 1200, 1000, 800, 600, 500, 400, 300, 250, 200, 150, 120, 100, 80, 60, 50, 40];

  it("values a pick over its slot distribution with upside/downside", () => {
    const certain = predictPick(curve, 1, [0, 0, 1, 0, 0, 0, 0, 0, 0, 0]);
    expect(certain.expectedValue).toBe(2000);
    expect(certain.sd).toBe(0);
    const unsure = predictPick(curve, 1, [0.5, 0, 0, 0, 0, 0, 0, 0, 0, 0.5]);
    expect(unsure.expectedValue).toBe(1700);
    expect(unsure.upside).toBeGreaterThan(unsure.downside);
    expect(unsure.topThreeOdds).toBeCloseTo(0.5);
    expect(unsure.slotRange).toEqual([1, 10]);
  });

  it("second-round picks read further down the curve", () => {
    expect(predictPick(curve, 2, [1, 0, 0, 0, 0, 0, 0, 0, 0, 0]).expectedValue).toBe(300);
  });

  it("finds players worth about the same", () => {
    const players = [{ value: 100 }, { value: 2100 }, { value: 1900 }, { value: 5000 }];
    expect(nearestByValue(players, 2000, 2).map((p) => p.value).sort()).toEqual([1900, 2100]);
  });
});

import { normCdf, simError, winProbability } from "@/lib/sim/matchup";

describe("matchup odds", () => {
  it("normal CDF", () => {
    expect(normCdf(0)).toBeCloseTo(0.5, 6);
    expect(normCdf(1.96)).toBeCloseTo(0.975, 3);
    expect(normCdf(-1.96)).toBeCloseTo(0.025, 3);
  });

  it("win probability from projections and banked points", () => {
    expect(winProbability(600, 600, 0.12)).toBeCloseTo(0.5, 6);
    expect(winProbability(700, 600, 0.12)).toBeGreaterThan(0.75);
    // a big lead with little left to play is nearly safe
    expect(winProbability(50, 50, 0.3, 0.3, 500, 300)).toBeGreaterThan(0.99);
  });

  it("simulation error shrinks with more runs", () => {
    expect(simError(0.5, 10000)).toBeCloseTo(0.005, 6);
    expect(simError(0.5, 100)).toBeGreaterThan(simError(0.5, 10000));
  });
});
