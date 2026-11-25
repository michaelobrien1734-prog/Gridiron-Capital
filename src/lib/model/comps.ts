/**
 * Comparable-player engine (similarity scores, in the spirit of PECOTA / CARMELO).
 *
 * Each player-season is a feature vector: age, size/athleticism (height, weight,
 * wingspan minus height), draft slot, and statistical play style (per-36 scoring,
 * rebounding, playmaking, defense stats, 3PA/FTA rates, usage, efficiency, minutes).
 * For a target we find the nearest historical player-seasons at the same age and
 * look at what actually happened to those players over the following seasons.
 * Pure functions: no DB access.
 */
import type { ModelConfig } from "@/config/model";

export interface SeasonFeatures {
  nbaId: number;
  name: string;
  /** Start year of the season (2019 for 2019-20). */
  year: number;
  age: number;
  minutes: number;
  mpg: number;
  /** Fantasy points per 36 minutes under the active scoring (box-score totals). */
  fp36: number;
  pts36: number;
  reb36: number;
  ast36: number;
  stl36: number;
  blk36: number;
  fg3a36: number;
  fta36: number;
  tov36: number;
  usg: number | null;
  ts: number | null;
  heightIn: number | null;
  weightLb: number | null;
  wingspanPlus: number | null; // wingspan − height (in), from the draft combine
  pick: number | null; // overall draft pick; null = undrafted
  /** First NBA season for this player (rookie year). */
  rookie: boolean;
}

export type FeatureKey =
  | "age" | "mpg" | "fp36" | "pts36" | "reb36" | "ast36" | "stl36" | "blk36" | "fg3a36" | "fta36"
  | "tov36" | "usg" | "ts" | "heightIn" | "weightLb" | "wingspanPlus" | "pickScore";

export interface Comp {
  nbaId: number;
  name: string;
  year: number;
  age: number;
  distance: number;
  weight: number;
}

export interface Trajectory {
  /** For t = 1..horizon: multiplicative growth of per-36 production vs the base season. */
  rateGrowth: (number | null)[];
  /** For t = 1..horizon: expected change in minutes per game vs the base season (0 mpg if out of the league). */
  mpgDelta: (number | null)[];
  /** For t = 1..horizon: comps' actual minutes per game (0 if out of the league): the role their talent earned. */
  mpgLevel: (number | null)[];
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
 * by minutes). Measuring growth from one selected season would bake in regression to the mean.
 */
export function blendedBaseRate(seasons: Map<number, SeasonFeatures>, year: number): number {
  const base = seasons.get(year);
  if (!base) return 0;
  const prev = seasons.get(year - 1);
  if (!prev || prev.minutes <= 0) return base.fp36;
  const wb = 2 * base.minutes;
  const wp = prev.minutes;
  return (wb * base.fp36 + wp * prev.fp36) / (wb + wp);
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

export const pickScore = (pick: number | null) => Math.log(pick ?? 75);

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
 * `history` maps nbaId -> that player's seasons by start year (to look up the future).
 * `lastCompletedYear` bounds what "future" we can observe.
 */
export function findComps(opts: {
  target: SeasonFeatures;
  pool: SeasonFeatures[];
  history: Map<number, Map<number, SeasonFeatures>>;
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
    if (c.nbaId === target.nbaId) continue;
    if (Math.abs(c.age - target.age) > cfg.maxAgeGap) continue;
    if (c.year + 1 > lastCompletedYear) continue; // need at least one observed future season
    const d = distance(target, c, weights, scales);
    if (!Number.isFinite(d)) continue;
    candidates.push({ nbaId: c.nbaId, name: c.name, year: c.year, age: c.age, distance: d, weight: 0 });
  }
  candidates.sort((a, b) => a.distance - b.distance);
  // One season per comp player (their closest), then take the K nearest.
  const seen = new Set<number>();
  const comps: Comp[] = [];
  for (const c of candidates) {
    if (seen.has(c.nbaId)) continue;
    seen.add(c.nbaId);
    comps.push(c);
    if (comps.length >= cfg.k) break;
  }
  const h = Math.max(cfg.minBandwidth, comps[Math.min(comps.length - 1, cfg.bandwidthRank)]?.distance ?? 1);
  for (const c of comps) c.weight = Math.exp(-0.5 * (c.distance / h) ** 2);

  const rateGrowth: (number | null)[] = [];
  const mpgDelta: (number | null)[] = [];
  const mpgLevel: (number | null)[] = [];
  const ceilingRatio: (number | null)[] = [];
  const floorRatio: (number | null)[] = [];
  const stillPlaying: (number | null)[] = [];
  for (let t = 1; t <= horizon; t++) {
    let gNum = 0, gDen = 0, mNum = 0, mDen = 0, pNum = 0, lNum = 0;
    const outcomes: { w: number; fpg: number }[] = [];
    for (const c of comps) {
      const futureYear = c.year + t;
      if (futureYear > lastCompletedYear) continue; // unobserved future
      const base = history.get(c.nbaId)?.get(c.year);
      if (!base) continue;
      const baseRate = blendedBaseRate(history.get(c.nbaId)!, c.year);
      const fut = history.get(c.nbaId)?.get(futureYear);
      const mpgFuture = fut ? fut.mpg : 0; // not in the league that season
      mNum += c.weight * (mpgFuture - base.mpg);
      lNum += c.weight * mpgFuture;
      // Outcome relative to where the comp started, so comps at different levels are comparable.
      const baseFpg = (baseRate * base.mpg) / 36;
      if (baseFpg > 0) outcomes.push({ w: c.weight, fpg: (fut ? (fut.fp36 * fut.mpg) / 36 : 0) / baseFpg });
      mDen += c.weight;
      if (fut) pNum += c.weight;
      if (fut && fut.minutes >= cfg.minFutureMinutes && baseRate > 0 && fut.fp36 > 0) {
        const ageFix = ageCurve ? Math.log(ageCurve(target.age, t) / ageCurve(c.age, t)) : 0;
        gNum += c.weight * (Math.log(fut.fp36 / baseRate) + ageFix);
        gDen += c.weight;
      }
    }
    rateGrowth.push(gDen >= cfg.minWeight ? Math.exp(gNum / gDen) : null);
    mpgDelta.push(mDen >= cfg.minWeight ? mNum / mDen : null);
    mpgLevel.push(mDen >= cfg.minWeight ? lNum / mDen : null);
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
  return { rateGrowth, mpgDelta, mpgLevel, ceilingRatio, floorRatio, stillPlaying, effectiveN: s2 ? (s1 * s1) / s2 : 0, comps };
}
