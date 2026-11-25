/**
 * Draft pick valuation. Pure functions.
 *
 * 1. Curve: the expected value of overall rookie-draft pick k, built from the real
 *    dynasty values of the current rookie class (sorted best → worst). Drafters miss,
 *    so pick k lands the j-th best rookie with probability ~ Normal(j; k, sd(k)).
 * 2. Each future draft scales the curve by class strength × a years-out discount.
 * 3. A specific pick's value = expected curve value over its projected slot distribution.
 */
import type { ModelConfig } from "@/config/model";

function normalPdf(x: number, mu: number, sd: number) {
  return Math.exp(-0.5 * ((x - mu) / sd) ** 2);
}

/** Value of overall picks 1..n given the anchor class's rookie values. */
export function pickValueCurve(rookieValues: number[], n: number, cfg: ModelConfig): number[] {
  const sorted = [...rookieValues].sort((a, b) => b - a);
  while (sorted.length < n + 10) sorted.push(0); // the class runs out: later picks find nothing
  const out: number[] = [];
  for (let k = 1; k <= n; k++) {
    const sd = cfg.picks.slotSd + cfg.picks.slotSdPerPick * k;
    let num = 0;
    let den = 0;
    for (let j = 1; j <= sorted.length; j++) {
      const w = normalPdf(j, k, sd);
      num += w * sorted[j - 1];
      den += w;
    }
    out.push(den ? num / den : 0);
  }
  // Monotone non-increasing.
  for (let i = 1; i < out.length; i++) out[i] = Math.min(out[i], out[i - 1]);
  return out.map((v) => Math.round(v));
}

/** Overall pick number for a round + slot in a linear rookie draft. */
export const overallPick = (round: number, slot: number, teams: number) => (round - 1) * teams + slot;

/** Probability of each draft slot 1..teams around a projected slot. */
export function slotDistribution(projectedSlot: number, sd: number, teams: number): number[] {
  if (sd <= 0.05) return Array.from({ length: teams }, (_, i) => (i + 1 === Math.round(projectedSlot) ? 1 : 0));
  const w = Array.from({ length: teams }, (_, i) => normalPdf(i + 1, projectedSlot, sd));
  const s = w.reduce((a, b) => a + b, 0);
  return w.map((x) => x / s);
}

/** Expected value of a pick in `round` given its slot distribution and that draft's curve. */
export function pickValue(curve: number[], round: number, dist: number[]): number {
  const teams = dist.length;
  return Math.round(dist.reduce((sum, p, i) => sum + p * (curve[overallPick(round, i + 1, teams) - 1] ?? 0), 0));
}

/** Slot sd for the next draft: shrinks from seasonStart to seasonEnd as the season is played. */
export function nextDraftSlotSd(seasonProgress: number, cfg: ModelConfig): number {
  const { seasonStart, seasonEnd } = cfg.picks.nextDraftSlotSd;
  const t = Math.min(1, Math.max(0, seasonProgress));
  return seasonStart + (seasonEnd - seasonStart) * t;
}

/** "1.03" style label. */
export const pickLabel = (round: number, slot: number) => `${round}.${String(Math.round(slot)).padStart(2, "0")}`;
