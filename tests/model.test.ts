import { describe, expect, it } from "vitest";
import { MODEL_CONFIG as cfg } from "@/config/model";
import { blendedBaseRate, distance, featureScales, findComps, weightedPercentile, type SeasonFeatures, type Trajectory } from "@/lib/model/comps";
import { mergeConfig } from "@/lib/model/config";
import {
  ageFactor,
  availabilityShare,
  baselineRate,
  injuryEffect,
  longevityValue,
  projectPlayer,
  replacementLevel,
  roleMinutes,
  valueOverReplacement,
  weightedValue,
  yearValues,
  type PlayerModelInput,
  type SeasonSample,
} from "@/lib/model/projection";
import { assignTiers, normalize, rankBy } from "@/lib/model/rankings";
import { fantasyPoints, fantasyPointsSql } from "@/lib/model/scoring-sql";
import { currentNbaSeason, previousSeasons } from "@/lib/model/season";
import { primaryPositionOf } from "@/lib/model/run";

const season = (s: string, gp: number, fpg: number, mpg = 32, teamGames = 82): SeasonSample => ({
  season: s, gp, fpg, mpg, usgPct: 0.25, teamGames,
});

const vet = (o: Partial<PlayerModelInput> = {}): PlayerModelInput => ({
  sleeperId: "1", age: 27, draftPick: 10, current: null,
  previous: [season("2025-26", 82, 30), season("2024-25", 82, 20)],
  depthOrder: 1, logjamBlockers: 0, injury: { status: null, bodyPart: null, notes: null },
  trajectory: null, rookiePrior: null, ...o,
});

describe("rate (talent) baseline", () => {
  it("weights the last two seasons 65/35 in per-36 terms", () => {
    // per-36: 30 FP/G at 32 min = 33.75; 20 at 32 = 22.5 → 0.65/0.35 ≈ 29.8, shrunk slightly toward 15
    const r = baselineRate(vet(), 15, cfg);
    expect(r).toBeGreaterThan(28);
    expect(r).toBeLessThan(30);
  });

  it("uses the prior for a player with no minutes", () => {
    expect(baselineRate(vet({ previous: [] }), 18, cfg)).toBe(18);
  });
});

describe("role (minutes)", () => {
  it("uses the current role once enough games are played", () => {
    const p = vet({ current: season("2026-27", 15, 10, 12, 15) });
    expect(roleMinutes(p, cfg)).toBeCloseTo(12, 0);
  });

  it("uses the depth chart for a rookie who hasn't played", () => {
    const starter = vet({ previous: [], depthOrder: 1 });
    const buried = vet({ previous: [], depthOrder: 5 });
    expect(roleMinutes(starter, cfg)).toBeGreaterThan(roleMinutes(buried, cfg));
  });
});

describe("projection", () => {
  it("grows young players, plateaus prime, declines older (steeper 32+)", () => {
    expect(ageFactor(21, cfg)).toBeGreaterThan(1);
    expect(ageFactor(28, cfg)).toBe(1);
    expect(ageFactor(33, cfg)).toBeLessThan(ageFactor(31, cfg));
    const young = projectPlayer(vet({ age: 21 }), 15, cfg);
    const old = projectPlayer(vet({ age: 33 }), 15, cfg);
    expect(young.mid[4]).toBeGreaterThan(young.mid[0]);
    expect(old.mid[4]).toBeLessThan(old.mid[0]);
  });

  it("moves a buried player's minutes toward what his comps earned", () => {
    const traj = { rateGrowth: [1, 1, 1, 1], mpgDelta: [2, 4, 6, 8], mpgLevel: [20, 24, 28, 30], stillPlaying: [1, 1, 1, 1], ceilingRatio: [null, null, null, null], floorRatio: [null, null, null, null], effectiveN: 20, comps: [] };
    const buried = projectPlayer(vet({ current: season("2026-27", 12, 3, 8, 12), trajectory: traj }), 15, cfg);
    expect(buried.mpg[0]).toBeLessThan(10);
    expect(buried.mpg[4]).toBeGreaterThan(20);
  });

  it("a positional logjam slows minutes growth", () => {
    const traj = { rateGrowth: [1, 1, 1, 1], mpgDelta: [4, 6, 8, 8], mpgLevel: [26, 28, 30, 30], stillPlaying: [1, 1, 1, 1], ceilingRatio: [null, null, null, null], floorRatio: [null, null, null, null], effectiveN: 20, comps: [] };
    const base = vet({ current: season("2026-27", 12, 8, 15, 12), trajectory: traj });
    const free = projectPlayer(base, 15, cfg);
    const jammed = projectPlayer({ ...base, logjamBlockers: 2 }, 15, cfg);
    expect(jammed.mpg[1]).toBeLessThan(free.mpg[1]);
  });

  it("a scouting adjustment raises talent", () => {
    const a = projectPlayer(vet(), 15, cfg);
    const b = projectPlayer(vet({ talentMultiplier: 1.2 }), 15, cfg);
    expect(b.mid[0]).toBeCloseTo(a.mid[0] * 1.2, 1);
  });

  it("has low ≤ mid ≤ high with a band that widens over time", () => {
    const p = projectPlayer(vet(), 15, cfg);
    p.mid.forEach((m, i) => {
      expect(p.low[i]).toBeLessThanOrEqual(m);
      expect(p.high[i]).toBeGreaterThanOrEqual(m);
    });
    expect(p.high[4] - p.low[4]).toBeGreaterThan(p.high[0] - p.low[0]);
  });
});

describe("upside (ceiling)", () => {
  const traj = (ceiling: number): Trajectory => ({
    rateGrowth: [1, 1, 1, 1], mpgDelta: [0, 0, 0, 0], mpgLevel: [null, null, null, null], stillPlaying: [1, 1, 1, 1],
    ceilingRatio: [ceiling, ceiling, ceiling, ceiling], floorRatio: [0.7, 0.7, 0.7, 0.7], effectiveN: 20, comps: [],
  });

  it("a high-ceiling young player out-values a same-production player with no upside", () => {
    const young = projectPlayer(vet({ age: 21, trajectory: traj(1.6) }), 15, cfg);
    const capped = projectPlayer(vet({ age: 21, trajectory: traj(1.0) }), 15, cfg);
    const vy = yearValues(young, 15, cfg);
    const vc = yearValues(capped, 15, cfg);
    expect(vy[0]).toBeCloseTo(vc[0], 6); // Redraft / Year 1: no upside credit
    expect(weightedValue(vy, cfg.value.yearWeights)).toBeGreaterThan(weightedValue(vc, cfg.value.yearWeights));
    expect(young.high[2]).toBeGreaterThan(capped.high[2]);
  });

  it("longevity credits prime years after Y5 for young players only", () => {
    const yv = [10, 10, 10, 10, 10];
    expect(longevityValue(yv, 22, cfg)).toBeGreaterThan(0);
    expect(longevityValue(yv, 28, cfg)).toBe(0); // 32 by Y5: no prime years left
    expect(longevityValue(yv, 21, cfg)).toBeGreaterThan(longevityValue(yv, 24, cfg));
  });

  it("weighted percentiles", () => {
    const xs = [{ w: 1, fpg: 0 }, { w: 1, fpg: 1 }, { w: 1, fpg: 2 }, { w: 1, fpg: 3 }, { w: 1, fpg: 4 }];
    expect(weightedPercentile(xs, 0.5)).toBe(2);
    expect(weightedPercentile(xs, 0.8)).toBe(3);
    expect(weightedPercentile(xs, 0.2)).toBe(0);
  });
});

describe("injuries & availability", () => {
  it("discounts players who miss games", () => {
    const hurt = vet({ previous: [season("2025-26", 35, 30), season("2024-25", 40, 20)] });
    expect(availabilityShare(hurt, cfg)).toBeLessThan(availabilityShare(vet(), cfg));
  });

  it("season-ending injuries wipe out most of Y1 and dent Y2", () => {
    const e = injuryEffect({ status: "Out", bodyPart: "Achilles", notes: "Surgery" }, cfg);
    expect(e.y1Games).toBeLessThan(0.2);
    expect(e.y2Rate).toBeLessThan(1);
    expect(injuryEffect({ status: "DTD", bodyPart: "Ankle", notes: "Sprain" }, cfg).y1Games).toBeGreaterThan(0.9);
    expect(injuryEffect({ status: null, bodyPart: null, notes: null }, cfg).y1Games).toBe(1);
  });

  it("an injured player's Y1 value drops but not his Y3", () => {
    const healthy = projectPlayer(vet(), 15, cfg);
    const out = projectPlayer(vet({ injury: { status: "Out", bodyPart: "Knee", notes: "Surgery" } }), 15, cfg);
    const vh = yearValues(healthy, 15, cfg);
    const vo = yearValues(out, 15, cfg);
    expect(vo[0]).toBeLessThan(vh[0]);
    expect(vo[2]).toBeCloseTo(vh[2], 5);
  });
});

describe("value", () => {
  it("dynasty value = Σ year value × 1/.85/.7/.55/.45; redraft = Y1", () => {
    expect(weightedValue([10, 10, 10, 10, 10], cfg.value.yearWeights)).toBeCloseTo(35.5);
    expect(weightedValue([10, 10, 10, 10, 10], cfg.trade.modeYearWeights.redraft)).toBe(10);
  });

  it("value over replacement is ~linear above and decays smoothly below", () => {
    expect(valueOverReplacement(25, 15, 2.5)).toBeCloseTo(10, 0);
    const below = valueOverReplacement(12, 15, 2.5);
    expect(below).toBeGreaterThan(0);
    expect(below).toBeLessThan(valueOverReplacement(14, 15, 2.5));
  });

  it("normalizes the best player to 10,000 and finds the Nth best", () => {
    expect(normalize([50, 25, 0], cfg)).toEqual([10000, 5000, 0]);
    expect(replacementLevel([30, 10, 20, 40], 2)).toBe(30);
  });
});

const feat = (o: Partial<SeasonFeatures>): SeasonFeatures => ({
  nbaId: 1, name: "x", year: 2015, age: 22, minutes: 2000, mpg: 30, fp36: 30, pts36: 20, reb36: 7, ast36: 4,
  stl36: 1, blk36: 1, fg3a36: 5, fta36: 4, tov36: 2, usg: 0.22, ts: 0.56, heightIn: 79, weightLb: 215,
  wingspanPlus: 4, pick: 10, rookie: false, ...o,
});

describe("comparable players", () => {
  it("closer profiles have smaller distance", () => {
    const pool = [feat({ nbaId: 2 }), feat({ nbaId: 3, fp36: 15, heightIn: 72 }), feat({ nbaId: 4, ast36: 10 })];
    const scales = featureScales(pool, Object.keys(cfg.comps.statWeights) as never);
    const target = feat({ nbaId: 9 });
    expect(distance(target, pool[0], cfg.comps.statWeights, scales)).toBeLessThan(distance(target, pool[1], cfg.comps.statWeights, scales));
  });

  it("summarizes comps' future: growth, minutes, and leaving the league", () => {
    const hist = new Map<number, Map<number, SeasonFeatures>>();
    const add = (f: SeasonFeatures) => {
      if (!hist.has(f.nbaId)) hist.set(f.nbaId, new Map());
      hist.get(f.nbaId)!.set(f.year, f);
    };
    // Comp A improves; comp B falls out of the league.
    [feat({ nbaId: 2, year: 2015 }), feat({ nbaId: 2, year: 2016, fp36: 33, mpg: 33 })].forEach(add);
    [feat({ nbaId: 3, year: 2015 })].forEach(add);
    const pool = [hist.get(2)!.get(2015)!, hist.get(3)!.get(2015)!];
    const scales = featureScales(pool, Object.keys(cfg.comps.statWeights) as never);
    const small = { ...cfg.comps, minWeight: 0.1 };
    const t = findComps({ target: feat({ nbaId: 9, year: 2026 }), pool, history: hist, weights: cfg.comps.statWeights, scales, lastCompletedYear: 2025, horizon: 2, cfg: small });
    expect(t.comps.map((c) => c.nbaId).sort()).toEqual([2, 3]);
    expect(t.rateGrowth[0]).toBeCloseTo(1.1, 2); // only comp A still playing: 33/30
    expect(t.mpgDelta[0]).toBeLessThan(0); // comp B went to 0 minutes
    expect(t.stillPlaying[0]).toBeCloseTo(0.5, 2);
  });

  it("measures a comp's growth from a blended base (avoids regression bias)", () => {
    const m = new Map([[2014, feat({ year: 2014, fp36: 20, minutes: 1000 })], [2015, feat({ year: 2015, fp36: 32, minutes: 2000 })]]);
    expect(blendedBaseRate(m, 2015)).toBeCloseTo((4000 * 32 + 1000 * 20) / 5000, 5);
  });
});

describe("rankings", () => {
  it("ranks by value and tiers at the big gap", () => {
    const items = [{ v: 1 }, { v: 3 }, { v: 2 }];
    const r = rankBy(items, (x) => x.v);
    expect(items.map((x) => r.get(x))).toEqual([3, 1, 2]);
    const small = mergeConfig(cfg, { rankings: { tierCount: 2 } });
    expect(assignTiers([10000, 9800, 9700, 3000, 2900, 2800], small)).toEqual([1, 1, 1, 2, 2, 2]);
  });

  it("primary position: ESPN first, then Sleeper", () => {
    expect(primaryPositionOf({ primaryPosition: "C", position: "PF", fantasyPositions: ["PF", "C"] })).toBe("C");
    expect(primaryPositionOf({ primaryPosition: null, position: "SG", fantasyPositions: ["PG", "SG"] })).toBe("SG");
    expect(primaryPositionOf({ primaryPosition: null, position: "G", fantasyPositions: ["PG"] })).toBe("PG");
  });
});

describe("scoring", () => {
  const line = { pts: 41, reb: 10, ast: 5, stl: 2, blk: 1, tov: 3, fg3m: 4, fg3a: 9, fgm: 15, fga: 25, ftm: 7, fta: 8, dd2: 1, td3: 0 };
  it("computes fantasy points incl. bonuses and missed-shot keys", () => {
    const fp = fantasyPoints(line, { pts: 1, reb: 1, ast: 1, stl: 1, blk: 1, to: -1, fga: -1, fgm: 1, fta: -1, ftm: 1, bonus_pt_40p: 2, bonus_pt_50p: 5, dd: 1 });
    expect(fp).toBe(48);
  });
  it("builds SQL and reports keys it can't compute", () => {
    const { sql, ignored } = fantasyPointsSql({ pts: 1, tf: -2, weird: 3, dd: 0 });
    expect(sql).toContain("g.pts");
    expect(ignored).toEqual(["tf", "weird"]);
  });
});

describe("seasons & config", () => {
  it("flips in October", () => {
    expect(currentNbaSeason(new Date(2026, 10, 19))).toBe("2026-27");
    expect(previousSeasons("2026-27", 2)).toEqual(["2025-26", "2024-25"]);
  });
  it("merges nested overrides and ignores unknown keys", () => {
    const merged = mergeConfig(cfg, { value: { yearWeights: [1, 0, 0, 0, 0] }, bogus: 1 });
    expect(merged.value.yearWeights).toEqual([1, 0, 0, 0, 0]);
    expect((merged as Record<string, unknown>).bogus).toBeUndefined();
  });
});
