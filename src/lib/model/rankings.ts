/** Normalization, overall / positional ranks and tiers. Pure functions. */
import type { ModelConfig } from "@/config/model";

export const POSITIONS = ["PG", "SG", "SF", "PF", "C"] as const;
export type Position = (typeof POSITIONS)[number];

/** Scale raw values to 0..scaleMax (top player = scaleMax). */
export function normalize(raw: number[], cfg: ModelConfig): number[] {
  const max = Math.max(0, ...raw);
  if (max <= 0) return raw.map(() => 0);
  return raw.map((r) => Math.round(cfg.value.scaleMax * Math.pow(Math.max(0, r) / max, cfg.value.curveExponent)));
}

/** 1-based ranks by descending value (ties broken by input order). */
export function rankBy<T>(items: T[], value: (t: T) => number): Map<T, number> {
  const sorted = [...items].sort((a, b) => value(b) - value(a));
  return new Map(sorted.map((t, i) => [t, i + 1]));
}

/** Positional ranks; multi-position players are ranked at each of their positions. */
export function positionalRanks<T>(
  items: T[],
  positions: (t: T) => string[],
  value: (t: T) => number,
): Map<T, Partial<Record<Position, number>>> {
  const out = new Map<T, Partial<Record<Position, number>>>(items.map((t) => [t, {}]));
  for (const pos of POSITIONS) {
    const eligible = items.filter((t) => positions(t).includes(pos));
    const ranks = rankBy(eligible, value);
    for (const [t, r] of ranks) out.get(t)![pos] = r;
  }
  return out;
}

/**
 * Tiers via natural breaks (Fisher-Jenks optimal 1D partition): split the sorted
 * values into tierCount groups minimizing within-tier variance. Values are first
 * transformed by value^tierTransformExponent so the crowded low end still splits.
 * Input must be sorted descending; returns tier numbers (1 = best).
 */
export function assignTiers(sortedValues: number[], cfg: ModelConfig): number[] {
  const n = sortedValues.length;
  if (!n) return [];
  const k = Math.min(cfg.rankings.tierCount, n);
  const x = sortedValues.map((v) => Math.pow(Math.max(0, v), cfg.rankings.tierTransformExponent));

  // Prefix sums for O(1) segment variance.
  const s1 = [0];
  const s2 = [0];
  for (const v of x) {
    s1.push(s1[s1.length - 1] + v);
    s2.push(s2[s2.length - 1] + v * v);
  }
  const cost = (i: number, j: number) => {
    // segment x[i..j] inclusive: sum of squared deviations
    const m = j - i + 1;
    const sum = s1[j + 1] - s1[i];
    return s2[j + 1] - s2[i] - (sum * sum) / m;
  };

  // dp[t][j] = min cost splitting x[0..j] into t+1 groups
  const dp = Array.from({ length: k }, () => new Float64Array(n).fill(Infinity));
  const cut = Array.from({ length: k }, () => new Int32Array(n));
  for (let j = 0; j < n; j++) dp[0][j] = cost(0, j);
  for (let t = 1; t < k; t++) {
    for (let j = t; j < n; j++) {
      for (let i = t; i <= j; i++) {
        const c = dp[t - 1][i - 1] + cost(i, j);
        if (c < dp[t][j]) {
          dp[t][j] = c;
          cut[t][j] = i;
        }
      }
    }
  }

  const tiers = new Array<number>(n);
  let end = n - 1;
  for (let t = k - 1; t >= 0; t--) {
    const start = t === 0 ? 0 : cut[t][end];
    for (let i = start; i <= end; i++) tiers[i] = t + 1;
    end = start - 1;
  }
  return tiers;
}
