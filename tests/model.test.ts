import { describe, expect, it } from "vitest";
import { MODEL_CONFIG as cfg } from "@/config/model";
import { blendedBaseRate, distance, featureScales, findComps, weightedPercentile, type SeasonFeatures, type Trajectory } from "@/lib/model/comps";
import { mergeConfig } from "@/lib/model/config";
import { defaultLineup, lineupFormat, replacementLevels, startersByPosition } from "@/lib/model/format";
import {
  ageFactor,
  availabilityShare,
  baselineRate,
  injuryEffect,
  longevityValue,
  projectPlayer,
  replacementLevel,
  roleSnaps,
  valueOverReplacement,
  weightedValue,
  y1Weight,
  yearValues,
  type PlayerModelInput,
  type SeasonSample,
} from "@/lib/model/projection";
import { assignTiers, normalize, rankBy } from "@/lib/model/rankings";
import { modelPosition } from "@/lib/model/run";
import { fantasyPoints, fantasyPointsSql, seasonLine } from "@/lib/model/scoring-sql";
import { currentNflSeason, nextDraftSeason, previousSeasons, seasonGames } from "@/lib/model/season";

/** A season: games played, FP/G, typical snap share (%). Rate and snap total follow from those. */
const season = (s: string, gp: number, fpg: number, snap = 80, teamGames = 17): SeasonSample => ({
  season: s, gp, fpg, snap, rate100: snap ? (fpg / snap) * 100 : 0, snapTotal: gp * snap, teamGames,
});

const vet = (o: Partial<PlayerModelInput> = {}): PlayerModelInput => ({
  sleeperId: "1", position: "WR", age: 26, draftPick: 20, current: null,
  previous: [season("2025", 17, 18), season("2024", 17, 12)],
  depthOrder: 1, onTeam: true, logjamBlockers: 0, injury: { status: null, bodyPart: null, notes: null },
  trajectory: null, rookiePrior: null, ...o,
});

const flatTraj = (o: Partial<Trajectory> = {}): Trajectory => ({
  rateGrowth: [1, 1, 1, 1], snapDelta: [0, 0, 0, 0], snapLevel: [null, null, null, null], stillPlaying: [1, 1, 1, 1],
  ceilingRatio: [null, null, null, null], floorRatio: [null, null, null, null], effectiveN: 20, comps: [], ...o,
});

describe("rate (talent) baseline", () => {
  it("weights the last two seasons 65/35 per full game of snaps", () => {
    // 18 FP/G at 80% = 22.5 per full game; 12 at 80% = 15 → ≈ 19.9, shrunk a little toward the prior 15
    const r = baselineRate(vet(), 15, cfg);
    expect(r).toBeGreaterThan(19);
    expect(r).toBeLessThan(20.5);
  });

  it("uses the prior for a player with no snaps", () => {
    expect(baselineRate(vet({ previous: [] }), 18, cfg)).toBe(18);
  });
});

describe("role (snap share)", () => {
  it("uses the current role once enough games are played", () => {
    const p = vet({ current: season("2026", 8, 6, 40, 8) });
    expect(roleSnaps(p, cfg)).toBeCloseTo(40, 0);
  });

  it("uses the depth chart for a rookie who hasn't played", () => {
    const starter = vet({ previous: [], depthOrder: 1 });
    const buried = vet({ previous: [], depthOrder: 4 });
    expect(roleSnaps(starter, cfg)).toBeGreaterThan(roleSnaps(buried, cfg));
  });

  it("a healthy backup QB gets a backup's snaps, the listed starter a full game", () => {
    const qb = (depthOrder: number) => vet({ position: "QB", depthOrder, previous: [season("2025", 17, 20, 99)] });
    expect(roleSnaps(qb(2), cfg)).toBeLessThan(10);
    expect(roleSnaps(qb(1), cfg)).toBeGreaterThanOrEqual(cfg.baseline.qbStarterSnap);
    // An injured starter drops down the depth chart while he's out (even to #4): he keeps his role.
    expect(roleSnaps({ ...qb(2), injury: { status: "IR", bodyPart: "Ankle", notes: null } }, cfg)).toBeGreaterThan(90);
    expect(roleSnaps({ ...qb(4), injury: { status: "IR", bodyPart: "Knee", notes: "Surgery" } }, cfg)).toBeGreaterThan(90);
  });

  it("a free agent gets no more than a backup's role", () => {
    expect(roleSnaps(vet({ onTeam: false }), cfg)).toBeLessThanOrEqual(cfg.depthChartSnaps.WR[1]);
  });
});

describe("projection", () => {
  it("ages by position: running backs decline earliest", () => {
    expect(ageFactor(22, "RB", cfg)).toBeGreaterThan(1);
    expect(ageFactor(28, "RB", cfg)).toBeLessThan(1);
    expect(ageFactor(28, "QB", cfg)).toBe(1);
    expect(ageFactor(36, "QB", cfg)).toBeLessThan(ageFactor(33, "QB", cfg));
    const young = projectPlayer(vet({ age: 22 }), 15, cfg);
    const old = projectPlayer(vet({ age: 31 }), 15, cfg);
    expect(young.mid[4]).toBeGreaterThan(young.mid[0]);
    expect(old.mid[4]).toBeLessThan(old.mid[0]);
  });

  it("moves a buried player's snap share toward what his comps earned", () => {
    const traj = flatTraj({ snapDelta: [5, 10, 15, 20], snapLevel: [50, 60, 70, 75] });
    const buried = projectPlayer(vet({ current: season("2026", 8, 3, 20, 8), trajectory: traj }), 15, cfg);
    expect(buried.snap[0]).toBeLessThan(30);
    expect(buried.snap[4]).toBeGreaterThan(50);
  });

  it("a positional logjam slows snap growth", () => {
    const traj = flatTraj({ snapDelta: [10, 15, 20, 20], snapLevel: [60, 70, 75, 75] });
    const base = vet({ current: season("2026", 8, 8, 40, 8), trajectory: traj });
    const free = projectPlayer(base, 15, cfg);
    const jammed = projectPlayer({ ...base, logjamBlockers: 2 }, 15, cfg);
    expect(jammed.snap[1]).toBeLessThan(free.snap[1]);
  });

  it("a scouting adjustment raises talent", () => {
    const a = projectPlayer(vet(), 15, cfg);
    const b = projectPlayer(vet({ talentMultiplier: 1.2 }), 15, cfg);
    expect(b.mid[0]).toBeCloseTo(a.mid[0] * 1.2, 1);
  });

  it("FP/G = rate × snap share", () => {
    const p = projectPlayer(vet(), 15, cfg);
    p.mid.forEach((m, i) => expect(m).toBeCloseTo((p.rate100[i] * p.snap[i]) / 100, 6));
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
  const traj = (ceiling: number) => flatTraj({ ceilingRatio: [ceiling, ceiling, ceiling, ceiling], floorRatio: [0.7, 0.7, 0.7, 0.7] });

  it("a high-ceiling young player out-values a same-production player with no upside", () => {
    const young = projectPlayer(vet({ age: 21, trajectory: traj(1.6) }), 15, cfg);
    const capped = projectPlayer(vet({ age: 21, trajectory: traj(1.0) }), 15, cfg);
    const vy = yearValues(young, 10, cfg);
    const vc = yearValues(capped, 10, cfg);
    expect(vy[0]).toBeCloseTo(vc[0], 6); // Redraft / Year 1: no upside credit
    expect(weightedValue(vy, cfg.value.yearWeights)).toBeGreaterThan(weightedValue(vc, cfg.value.yearWeights));
    expect(young.high[2]).toBeGreaterThan(capped.high[2]);
  });

  it("longevity credits prime years after Y5, longer for QBs than RBs", () => {
    const yv = [10, 10, 10, 10, 10];
    expect(longevityValue(yv, 21, "WR", cfg)).toBeGreaterThan(0);
    expect(longevityValue(yv, 26, "WR", cfg)).toBe(0); // 30 by Y5: no prime years left
    expect(longevityValue(yv, 23, "RB", cfg)).toBe(0); // 27 by Y5: RB prime is over
    expect(longevityValue(yv, 24, "QB", cfg)).toBeGreaterThan(longevityValue(yv, 24, "WR", cfg));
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
    const hurt = vet({ previous: [season("2025", 7, 18), season("2024", 9, 12)] });
    expect(availabilityShare(hurt, cfg)).toBeLessThan(availabilityShare(vet(), cfg));
  });

  it("season-ending injuries wipe out most of Y1 and dent Y2", () => {
    const e = injuryEffect({ status: "IR", bodyPart: "Knee", notes: "Torn ACL" }, cfg);
    expect(e.y1Games).toBeLessThan(0.2);
    expect(e.y2Rate).toBeLessThan(1);
    expect(injuryEffect({ status: "Questionable", bodyPart: "Ankle", notes: null }, cfg).y1Games).toBeGreaterThan(0.9);
    expect(injuryEffect({ status: null, bodyPart: null, notes: null }, cfg).y1Games).toBe(1);
  });

  it("an injured player's Y1 value drops but not his Y3", () => {
    const healthy = projectPlayer(vet(), 15, cfg);
    const out = projectPlayer(vet({ injury: { status: "Out", bodyPart: "Hamstring", notes: null } }), 15, cfg);
    const vh = yearValues(healthy, 10, cfg);
    const vo = yearValues(out, 10, cfg);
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
    expect(valueOverReplacement(25, 15, 1.5)).toBeCloseTo(10, 0);
    const below = valueOverReplacement(12, 15, 1.5);
    expect(below).toBeGreaterThan(0);
    expect(below).toBeLessThan(valueOverReplacement(14, 15, 1.5));
  });

  it("normalizes the best player to 10,000 and finds the Nth best", () => {
    expect(normalize([50, 25, 0], cfg)).toEqual([10000, 5000, 0]);
    expect(replacementLevel([30, 10, 20, 40], 2)).toBe(30);
  });

  it("Y1 counts less as the season is played", () => {
    expect(y1Weight(0, cfg)).toBe(1);
    expect(y1Weight(1, cfg)).toBeCloseTo(cfg.value.y1MinWeight);
  });
});

describe("formats & replacement level", () => {
  const pool = (["QB", "RB", "WR", "TE"] as const).flatMap((position, k) =>
    Array.from({ length: 80 }, (_, i) => ({ position, fpg: 24 - k * 3 - i * 0.25 })),
  );

  it("detects superflex lineups", () => {
    expect(lineupFormat(["QB", "RB", "WR", "SUPER_FLEX"])).toBe("superflex");
    expect(lineupFormat(["QB", "RB", "WR", "FLEX"])).toBe("1qb");
  });

  it("superflex starts more QBs and lowers the QB replacement level", () => {
    const one = defaultLineup("1qb", cfg);
    const sf = defaultLineup("superflex", cfg);
    expect(startersByPosition(pool, sf).QB).toBeGreaterThan(startersByPosition(pool, one).QB);
    expect(replacementLevels(pool, sf, cfg).QB).toBeLessThan(replacementLevels(pool, one, cfg).QB);
  });
});

const feat = (o: Partial<SeasonFeatures>): SeasonFeatures => ({
  gsisId: "00-1", name: "x", position: "WR", year: 2015, age: 23, snaps: 1200, snap: 80, fp100: 18, pass100: 0, rush100: 0.5,
  tgt100: 8, ypa: null, ypc: null, ypt: 8.5, tgtShare: 0.22, adot: 11, heightIn: 73, weightLb: 200, forty: 4.5, pick: 40, rookie: false, ...o,
});

describe("comparable players", () => {
  it("closer profiles have smaller distance", () => {
    const pool = [feat({ gsisId: "a" }), feat({ gsisId: "b", fp100: 8, heightIn: 68 }), feat({ gsisId: "c", tgt100: 3 })];
    const scales = featureScales(pool, Object.keys(cfg.comps.statWeights) as never);
    const target = feat({ gsisId: "t" });
    expect(distance(target, pool[0], cfg.comps.statWeights, scales)).toBeLessThan(distance(target, pool[1], cfg.comps.statWeights, scales));
  });

  it("summarizes comps' future: growth, snaps, and leaving the league; same position only", () => {
    const hist = new Map<string, Map<number, SeasonFeatures>>();
    const add = (f: SeasonFeatures) => {
      if (!hist.has(f.gsisId)) hist.set(f.gsisId, new Map());
      hist.get(f.gsisId)!.set(f.year, f);
    };
    // Comp A improves; comp B falls out of the league; C is a running back (never a comp for a WR).
    [feat({ gsisId: "a", year: 2015 }), feat({ gsisId: "a", year: 2016, fp100: 19.8, snap: 85 })].forEach(add);
    [feat({ gsisId: "b", year: 2015 })].forEach(add);
    [feat({ gsisId: "c", year: 2015, position: "RB" })].forEach(add);
    const pool = ["a", "b", "c"].map((id) => hist.get(id)!.get(2015)!);
    const scales = featureScales(pool, Object.keys(cfg.comps.statWeights) as never);
    const small = { ...cfg.comps, minWeight: 0.1 };
    const t = findComps({ target: feat({ gsisId: "t", year: 2026 }), pool, history: hist, weights: cfg.comps.statWeights, scales, lastCompletedYear: 2025, horizon: 2, cfg: small });
    expect(t.comps.map((c) => c.gsisId).sort()).toEqual(["a", "b"]);
    expect(t.rateGrowth[0]).toBeCloseTo(1.1, 2); // only comp A still playing: 19.8/18
    expect(t.snapDelta[0]).toBeLessThan(0); // comp B went to 0 snaps
    expect(t.stillPlaying[0]).toBeCloseTo(0.5, 2);
  });

  it("measures a comp's growth from a blended base (avoids regression bias)", () => {
    const m = new Map([[2014, feat({ year: 2014, fp100: 10, snaps: 600 })], [2015, feat({ year: 2015, fp100: 20, snaps: 1200 })]]);
    expect(blendedBaseRate(m, 2015)).toBeCloseTo((2400 * 20 + 600 * 10) / 3000, 5);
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

  it("model position: Sleeper position, FB counts as RB, K/DEF aren't modeled", () => {
    expect(modelPosition({ position: "WR", fantasyPositions: ["WR"] })).toBe("WR");
    expect(modelPosition({ position: "FB", fantasyPositions: ["RB"] })).toBe("RB");
    expect(modelPosition({ position: "K", fantasyPositions: ["K"] })).toBeNull();
  });
});

describe("scoring", () => {
  const line = seasonLine({
    position: "TE", passAtt: 0, rushAtt: 2, rushYds: 15, targets: 10, rec: 8, recYds: 110, recTd: 1, rec40: 1, fumLost: 1,
  });
  it("computes fantasy points incl. TE premium and yardage bonuses", () => {
    // 1.5 rush + 8 rec + 11 rec yd + 6 TD − 2 fumble + 4 TE premium (0.5 × 8) + 3 (100-yd bonus) = 31.5
    const fp = fantasyPoints(line, { rush_yd: 0.1, rec: 1, rec_yd: 0.1, rec_td: 6, fum_lost: -2, bonus_rec_te: 0.5, bonus_rec_yd_100: 3 });
    expect(fp).toBeCloseTo(31.5, 6);
  });
  it("builds SQL, skips kicker/defense keys and reports unknown offensive ones", () => {
    const { sql, ignored } = fantasyPointsSql({ rec: 1, fgm_50p: 5, def_td: 6, pass_td: 0, bonus_weird: 3 });
    expect(sql).toContain('g."rec"');
    expect(ignored).toEqual(["bonus_weird"]);
  });
});

describe("seasons & config", () => {
  it("the NFL season label flips in March; picks for the next draft", () => {
    expect(currentNflSeason(new Date(2026, 11, 15))).toBe("2026");
    expect(currentNflSeason(new Date(2027, 1, 10))).toBe("2026"); // Super Bowl month
    expect(currentNflSeason(new Date(2027, 3, 1))).toBe("2027");
    expect(previousSeasons("2026", 2)).toEqual(["2025", "2024"]);
    expect(seasonGames(2026)).toBe(17);
    expect(seasonGames(2019)).toBe(16);
    expect(nextDraftSeason(new Date(2026, 11, 15))).toBe("2027");
  });
  it("merges nested overrides and ignores unknown keys", () => {
    const merged = mergeConfig(cfg, { value: { yearWeights: [1, 0, 0, 0, 0] }, bogus: 1 });
    expect(merged.value.yearWeights).toEqual([1, 0, 0, 0, 0]);
    expect((merged as Record<string, unknown>).bogus).toBeUndefined();
  });
});
