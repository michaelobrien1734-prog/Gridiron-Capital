import type { SleeperLeague } from "@/lib/sleeper/types";

/** Starting-lineup slots Sleeper NBA uses, and which positions each accepts. */
export const SLOT_ELIGIBILITY: Record<string, string[]> = {
  PG: ["PG"],
  SG: ["SG"],
  SF: ["SF"],
  PF: ["PF"],
  C: ["C"],
  G: ["PG", "SG"],
  F: ["SF", "PF"],
  UTIL: ["PG", "SG", "SF", "PF", "C"],
  // ESPN combo slots
  "SG/SF": ["SG", "SF"],
  "G/F": ["PG", "SG", "SF", "PF"],
  "PF/C": ["PF", "C"],
  "F/C": ["SF", "PF", "C"],
};

export const STARTER_SLOT_ORDER = ["PG", "SG", "G", "SF", "PF", "F", "C", "SG/SF", "PF/C", "G/F", "F/C", "UTIL"] as const;
const NON_STARTER = new Set(["BN", "IR", "TAXI"]);

export type SlotCounts = Record<string, number>;

/**
 * Count roster slots. Sleeper lists starters + BN in roster_positions;
 * IR ("reserve") and TAXI counts live in settings.
 */
export function parseSlotCounts(
  league: Pick<SleeperLeague, "roster_positions" | "settings">,
): SlotCounts {
  const counts: SlotCounts = {};
  for (const pos of league.roster_positions ?? []) {
    counts[pos] = (counts[pos] ?? 0) + 1;
  }
  const ir = Number(league.settings?.reserve_slots ?? 0);
  if (ir > 0) counts.IR = Math.max(counts.IR ?? 0, ir);
  const taxi = Number(league.settings?.taxi_slots ?? 0);
  if (taxi > 0) counts.TAXI = taxi;
  return counts;
}

/** Starting slots only (excludes BN / IR / TAXI), expanded in lineup order. */
export function starterSlots(counts: SlotCounts): string[] {
  const out: string[] = [];
  const known = new Set<string>(STARTER_SLOT_ORDER);
  for (const slot of STARTER_SLOT_ORDER) {
    for (let i = 0; i < (counts[slot] ?? 0); i++) out.push(slot);
  }
  // Unexpected starter slot types are appended so nothing is silently dropped.
  for (const [slot, n] of Object.entries(counts)) {
    if (known.has(slot) || NON_STARTER.has(slot)) continue;
    for (let i = 0; i < n; i++) out.push(slot);
  }
  return out;
}

export function canFillSlot(slot: string, fantasyPositions: string[]): boolean {
  const eligible = SLOT_ELIGIBILITY[slot];
  if (!eligible) return false;
  return fantasyPositions.some((p) => eligible.includes(p));
}

/** Short label like "PG, SG, G, SF, PF, F, C, 2 UTIL · 10 BN · 4 IR · 3 Taxi". */
export function describeSlots(counts: SlotCounts): string {
  const starters = STARTER_SLOT_ORDER.filter((s) => counts[s]).map((s) =>
    counts[s] > 1 ? `${counts[s]} ${s}` : s,
  );
  const extras = [
    counts.BN ? `${counts.BN} BN` : null,
    counts.IR ? `${counts.IR} IR` : null,
    counts.TAXI ? `${counts.TAXI} Taxi` : null,
  ].filter(Boolean);
  return [starters.join(", "), ...extras].join(" · ");
}
