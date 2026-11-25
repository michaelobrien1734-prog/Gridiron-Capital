/**
 * Draft pick value prediction. Pure functions.
 * A pick's value is a distribution: P(slot) × curve value at that slot (for its round).
 */
import { overallPick } from "@/lib/model/picks";

export interface PickPrediction {
  expectedValue: number;
  expectedSlot: number;
  /** Value if it lands at the 20th-percentile (better) slot / 80th-percentile (worse) slot. */
  upside: number;
  downside: number;
  sd: number; // standard deviation of value
  slotRange: [number, number]; // 10th–90th percentile slots
  topThreeOdds: number; // P(slot ≤ 3)
}

/** Slot at a cumulative probability (slots are 1-based). */
function slotAt(dist: number[], q: number): number {
  let acc = 0;
  for (let i = 0; i < dist.length; i++) {
    acc += dist[i];
    if (acc >= q - 1e-9) return i + 1;
  }
  return dist.length;
}

export function predictPick(curve: number[], round: number, dist: number[]): PickPrediction {
  const teams = dist.length;
  const valueAt = (slot: number) => curve[overallPick(round, slot, teams) - 1] ?? 0;
  const ev = dist.reduce((s, p, i) => s + p * valueAt(i + 1), 0);
  const varr = dist.reduce((s, p, i) => s + p * (valueAt(i + 1) - ev) ** 2, 0);
  return {
    expectedValue: Math.round(ev),
    expectedSlot: dist.reduce((s, p, i) => s + p * (i + 1), 0),
    upside: valueAt(slotAt(dist, 0.2)),
    downside: valueAt(slotAt(dist, 0.8)),
    sd: Math.round(Math.sqrt(varr)),
    slotRange: [slotAt(dist, 0.1), slotAt(dist, 0.9)],
    topThreeOdds: dist.slice(0, 3).reduce((a, b) => a + b, 0),
  };
}

/** The players whose dynasty value is closest to a value (for "worth about the same as…"). */
export function nearestByValue<T extends { value: number }>(items: T[], value: number, k = 3): T[] {
  return [...items].sort((a, b) => Math.abs(a.value - value) - Math.abs(b.value - value)).slice(0, k);
}
