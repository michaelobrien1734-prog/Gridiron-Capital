/**
 * Comparable-player engine (similarity scores, in the spirit of PECOTA / CARMELO).
 *
 * Each player-season is a feature vector: age, size/athleticism (height, weight, 40 time),
 * draft slot, and statistical role (fantasy points per full game of snaps, snap share, pass /
 * rush / target volume per full game, efficiency, target share, depth of target).
 * For a target we find the nearest historical player-seasons at the same position and age and
 * look at what actually happened to those players over the following seasons.
 * Pure functions: no DB access.
 */
import type { ModelConfig } from "@/config/model";

export interface SeasonFeatures {
  gsisId: string;
  name: string;
  position: string;
  /** Season year (2025). */
  year: number;
  age: number;
  /** Snap-games × 100 (sum of per-game snap share in percent). */
  snaps: number;
  /** Average snap share per game played (%). */
  snap: number;
  /** Fantasy points per full game of snaps under the active scoring. */
  fp100: number;
  /** Pass attempts / carries / targets per full game of snaps. */
  pass100: number;
  rush100: number;
  tgt100: number;
  ypa: number | null; // passing yards per attempt
  ypc: number | null; // rushing yards per carry
  ypt: number | null; // receiving yards per target
  tgtShare: number | null;
  adot: number | null; // air yards per target
  heightIn: number | null;
  weightLb: number | null;
  forty: number | null; // combine 40-yard dash
  pick: number | null; // overall draft pick; null = undrafted
  /** First NFL season for this player (rookie year). */
  rookie: boolean;
}

export type FeatureKey =
  | "age" | "snap" | "fp100" | "pass100" | "rush100" | "tgt100" | "ypa" | "ypc" | "ypt" | "tgtShare"
  | "adot" | "heightIn" | "weightLb" | "forty" | "pickScore";

export interface Comp {
  gsisId: string;
  name: string;
  year: number;
  age: number;
  distance: number;
  weight: number;
}

export interface Trajectory {
  /** For t = 1..horizon: multiplicative growth of per-snap production vs the base season. */
  rateGrowth: (number | null)[];
  /** For t = 1..horizon: expected change in snap share vs the base season (0 if out of the league). */
  snapDelta: (number | null)[];
  /** For t = 1..horizon: comps' actual snap share (0 if out of the league): the role their talent earned. */
  snapLevel: (number | null)[];
  /**
   * For t = 1..horizon: spread of comps' actual outcomes (FP per game, 0 if out of the league) as
   * ratios to their median: ceiling = 80th percentile / median, floor = 20th percentile / median.
   * Young players with real upside have a high ceiling ratio; settled veterans are bunched near 1.
   */
  ceilingRatio: (number | null)[];
  floorRatio: (number | null)[];
  /** For t = 1..horizon: share of comps still in the league. */
  stillPlaying: (number | null)[];
  /** Effective number of comps (sum of weights)^2 / sum of squared weights. */
  effectiveN: number;
  comps: Comp[];
}

/**
 * A comp's starting rate, blended like the target's (base season 2:1 with the season before,
 * by snaps). Measuring growth from one selected season would bake in regression to the mean.
 */
export function blendedBaseRate(seasons: Map<number, SeasonFeatures>, year: number): number {
  const base = seasons.get(year);
  if (!base) return 0;
  const prev = seasons.get(year - 1);
  if (!prev || prev.snaps <= 0) return base.fp100;
  const wb = 2 * base.snaps;
  const wp = prev.snaps;
  return (wb * base.fp100 + wp * prev.fp100) / (wb + wp);
}

/** Weighted percentile (q in 0..1) of outcomes. */
export function weightedPercentile(xs: { w: number; fpg: number }[], q: number): number {
  const sorted = [...xs].sort((a, b) => a.fpg - b.fpg);
  const total = sorted.reduce((s, x) => s + x.w, 0);
  let acc = 0;
  for (const x of sorted) {
    acc += x.w;
    if (acc >= q * total) return x.fpg;
  }
  return sorted.at(-1)?.fpg ?? 0;
}

/** Log of the overall pick; undrafted counts like pick 300. */
export const pickScore = (pick: number | null) => Math.log(pick ?? 300);

function featureValue(f: SeasonFeatures, k: FeatureKey): number | null {
  if (k === "pickScore") return pickScore(f.pick);
  return f[k] as number | null;
}

/** Population mean/SD per feature (for standardizing distances). */
export function featureScales(pool: SeasonFeatures[], keys: FeatureKey[]) {
  const scales = {} as Record<FeatureKey, { mean: number; sd: number }>;
  for (const k of keys) {
    const xs = pool.map((f) => featureValue(f, k)).filter((v): v is number => v != null && Number.isFinite(v));
    const mean = xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
    const sd = Math.sqrt(xs.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, xs.length - 1)) || 1;
    scales[k] = { mean, sd };
  }
  return scales;
}

/** Weighted, standardized Euclidean distance over the features both seasons have. */
export function distance(
  a: SeasonFeatures,
  b: SeasonFeatures,
  weights: Partial<Record<FeatureKey, number>>,
  scales: Record<FeatureKey, { mean: number; sd: number }>,
): number {
  let sum = 0;
  let wsum = 0;
  for (const [k, w] of Object.entries(weights) as [FeatureKey, number][]) {
    if (!w) continue;
    const va = featureValue(a, k);
    const vb = featureValue(b, k);
    if (va == null || vb == null || !Number.isFinite(va) || !Number.isFinite(vb)) continue;
    const z = (va - vb) / scales[k].sd;
    sum += w * z * z;
    wsum += w;
  }
  return wsum ? Math.sqrt(sum / wsum) : Infinity;
}

/**
 * Find comps for a target and summarize their next `horizon` seasons.
 * `history` maps gsisId -> that player's seasons by start year (to look up the future).
 * `lastCompletedYear` bounds what "future" we can observe.
 */
export function findComps(opts: {
  target: SeasonFeatures;
  pool: SeasonFeatures[];
  history: Map<string, Map<number, SeasonFeatures>>;
  weights: Partial<Record<FeatureKey, number>>;
  scales: Record<FeatureKey, { mean: number; sd: number }>;
  lastCompletedYear: number;
  horizon: number;
  cfg: ModelConfig["comps"];
  /** Cumulative age-curve multiplier from an age over N years; corrects comps for small age gaps. */
  ageCurve?: (age: number, years: number) => number;
}): Trajectory {
  const { target, pool, history, weights, scales, lastCompletedYear, horizon, cfg, ageCurve } = opts;

  const candidates: Comp[] = [];
  for (const c of pool) {
    if (c.gsisId === target.gsisId || c.position !== target.position) continue;
    if (Math.abs(c.age - target.age) > cfg.maxAgeGap) continue;
    if (c.year + 1 > lastCompletedYear) continue; // need at least one observed future season
    const d = distance(target, c, weights, scales);
    if (!Number.isFinite(d)) continue;
    candidates.push({ gsisId: c.gsisId, name: c.name, year: c.year, age: c.age, distance: d, weight: 0 });
  }
  candidates.sort((a, b) => a.distance - b.distance);
  // One season per comp player (their closest), then take the K nearest.
  const seen = new Set<string>();
  const comps: Comp[] = [];
  for (const c of candidates) {
    if (seen.has(c.gsisId)) continue;
    seen.add(c.gsisId);
    comps.push(c);
    if (comps.length >= cfg.k) break;
  }
  const h = Math.max(cfg.minBandwidth, comps[Math.min(comps.length - 1, cfg.bandwidthRank)]?.distance ?? 1);
  for (const c of comps) c.weight = Math.exp(-0.5 * (c.distance / h) ** 2);

  const rateGrowth: (number | null)[] = [];
  const snapDelta: (number | null)[] = [];
  const snapLevel: (number | null)[] = [];
  const ceilingRatio: (number | null)[] = [];
  const floorRatio: (number | null)[] = [];
  const stillPlaying: (number | null)[] = [];
  for (let t = 1; t <= horizon; t++) {
    let gNum = 0, gDen = 0, mNum = 0, mDen = 0, pNum = 0, lNum = 0;
    const outcomes: { w: number; fpg: number }[] = [];
    for (const c of comps) {
      const futureYear = c.year + t;
      if (futureYear > lastCompletedYear) continue; // unobserved future
      const base = history.get(c.gsisId)?.get(c.year);
      if (!base) continue;
      const baseRate = blendedBaseRate(history.get(c.gsisId)!, c.year);
      const fut = history.get(c.gsisId)?.get(futureYear);
      const snapFuture = fut ? fut.snap : 0; // not in the league that season
      mNum += c.weight * (snapFuture - base.snap);
      lNum += c.weight * snapFuture;
      // Outcome relative to where the comp started, so comps at different levels are comparable.
      const baseFpg = (baseRate * base.snap) / 100;
      if (baseFpg > 0) outcomes.push({ w: c.weight, fpg: (fut ? (fut.fp100 * fut.snap) / 100 : 0) / baseFpg });
      mDen += c.weight;
      if (fut) pNum += c.weight;
      if (fut && fut.snaps >= cfg.minFutureSnaps && baseRate > 0 && fut.fp100 > 0) {
        const ageFix = ageCurve ? Math.log(ageCurve(target.age, t) / ageCurve(c.age, t)) : 0;
        gNum += c.weight * (Math.log(fut.fp100 / baseRate) + ageFix);
        gDen += c.weight;
      }
    }
    rateGrowth.push(gDen >= cfg.minWeight ? Math.exp(gNum / gDen) : null);
    snapDelta.push(mDen >= cfg.minWeight ? mNum / mDen : null);
    snapLevel.push(mDen >= cfg.minWeight ? lNum / mDen : null);
    if (mDen >= cfg.minWeight && outcomes.length >= 5) {
      const p20 = weightedPercentile(outcomes, 0.2);
      const p50 = weightedPercentile(outcomes, 0.5);
      const p80 = weightedPercentile(outcomes, 0.8);
      // If most comps washed out (median near 0), measure against the mean instead.
      const mean = outcomes.reduce((s2, o) => s2 + o.w * o.fpg, 0) / outcomes.reduce((s2, o) => s2 + o.w, 0);
      const mid = p50 > 0.2 ? p50 : mean;
      ceilingRatio.push(mid > 0 ? p80 / mid : null);
      floorRatio.push(mid > 0 ? p20 / mid : null);
    } else {
      ceilingRatio.push(null);
      floorRatio.push(null);
    }
    stillPlaying.push(mDen >= cfg.minWeight ? pNum / mDen : null);
  }

  const ws = comps.map((c) => c.weight);
  const s1 = ws.reduce((a, b) => a + b, 0);
  const s2 = ws.reduce((a, b) => a + b * b, 0);
  return { rateGrowth, snapDelta, snapLevel, ceilingRatio, floorRatio, stillPlaying, effectiveN: s2 ? (s1 * s1) / s2 : 0, comps };
}
