import type { SleeperLeague } from "@/lib/sleeper/types";

/** Starting-lineup slots Sleeper NFL uses, and which positions each accepts. */
export const SLOT_ELIGIBILITY: Record<string, string[]> = {
  QB: ["QB"],
  RB: ["RB"],
  WR: ["WR"],
  TE: ["TE"],
  FLEX: ["RB", "WR", "TE"],
  WRRB_FLEX: ["RB", "WR"],
  REC_FLEX: ["WR", "TE"],
  SUPER_FLEX: ["QB", "RB", "WR", "TE"],
  K: ["K"],
  DEF: ["DEF"],
  DL: ["DL", "DE", "DT"],
  LB: ["LB"],
  DB: ["DB", "CB", "S"],
  IDP_FLEX: ["DL", "DE", "DT", "LB", "DB", "CB", "S"],
};

export const STARTER_SLOT_ORDER = [
  "QB", "RB", "WR", "TE", "WRRB_FLEX", "REC_FLEX", "FLEX", "SUPER_FLEX", "K", "DEF", "DL", "LB", "DB", "IDP_FLEX",
] as const;
const NON_STARTER = new Set(["BN", "IR", "TAXI"]);

export const SLOT_LABELS: Record<string, string> = {
  FLEX: "FLEX", WRRB_FLEX: "W/R", REC_FLEX: "W/T", SUPER_FLEX: "SF", IDP_FLEX: "IDP",
};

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

/** True when a lineup can start two quarterbacks (superflex or 2QB). */
export function isSuperflex(counts: SlotCounts): boolean {
  return (counts.SUPER_FLEX ?? 0) > 0 || (counts.QB ?? 0) >= 2;
}

/** Short label like "QB, 2 RB, 3 WR, TE, 2 FLEX, SF · 15 BN · 3 IR · 4 Taxi". */
export function describeSlots(counts: SlotCounts): string {
  const starters = STARTER_SLOT_ORDER.filter((s) => counts[s]).map((s) => {
    const label = SLOT_LABELS[s] ?? s;
    return counts[s] > 1 ? `${counts[s]} ${label}` : label;
  });
  const extras = [
    counts.BN ? `${counts.BN} BN` : null,
    counts.IR ? `${counts.IR} IR` : null,
    counts.TAXI ? `${counts.TAXI} Taxi` : null,
  ].filter(Boolean);
  return [starters.join(", "), ...extras].join(" · ");
}
