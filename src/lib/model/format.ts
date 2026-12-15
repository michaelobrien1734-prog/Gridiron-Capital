/**
 * League format: lineup → positional replacement levels. Pure functions.
 *
 * Value is measured over replacement at each position. Replacement = the best player at that
 * position who would NOT start if every team in the league filled its lineup with the best
 * available players (dedicated slots first, then the flex slots), pushed a little deeper
 * (replacementDepth) because benches matter in dynasty. Superflex lineups start ~2 QBs per team,
 * which pushes QB replacement way down and QB values up.
 */
import type { ModelConfig, Pos } from "@/config/model";
import { SLOT_ELIGIBILITY } from "@/lib/league/roster-slots";

export type GameFormat = "1qb" | "superflex";

export interface Lineup {
  slots: string[]; // starting slots of one team
  teams: number;
}

const SKILL: Pos[] = ["QB", "RB", "WR", "TE"];

/** Format of a league's lineup. */
export function lineupFormat(slots: string[]): GameFormat {
  return slots.includes("SUPER_FLEX") || slots.filter((s) => s === "QB").length >= 2 ? "superflex" : "1qb";
}

export function defaultLineup(format: GameFormat, cfg: ModelConfig): Lineup {
  return { slots: format === "superflex" ? cfg.formats.superflex : cfg.formats.oneQb, teams: cfg.formats.teams };
}

/** Number of starters each position supplies league-wide (greedy fill by Y1 FP/G). */
export function startersByPosition(players: { position: string; fpg: number }[], lineup: Lineup): Record<Pos, number> {
  const pools = new Map<Pos, number[]>(SKILL.map((p) => [p, []]));
  for (const pl of players) pools.get(pl.position as Pos)?.push(pl.fpg);
  for (const list of pools.values()) list.sort((a, b) => b - a);
  const taken: Record<Pos, number> = { QB: 0, RB: 0, WR: 0, TE: 0 };
  const skillSlots = lineup.slots.filter((s) => (SLOT_ELIGIBILITY[s] ?? []).some((p) => (SKILL as string[]).includes(p)));
  // Dedicated slots first, then flex slots from the most restrictive to the most open.
  const order = [...skillSlots].sort(
    (a, b) => (SLOT_ELIGIBILITY[a]?.length ?? 9) - (SLOT_ELIGIBILITY[b]?.length ?? 9),
  );
  for (const slot of order) {
    const eligible = (SLOT_ELIGIBILITY[slot] ?? []).filter((p): p is Pos => (SKILL as string[]).includes(p));
    for (let t = 0; t < lineup.teams; t++) {
      let best: Pos | null = null;
      for (const pos of eligible) {
        const next = pools.get(pos)![taken[pos]];
        if (next == null) continue;
        if (best == null || next > pools.get(best)![taken[best]]) best = pos;
      }
      if (best) taken[best]++;
    }
  }
  return taken;
}

/** Replacement FP/G at each position for a lineup. */
export function replacementLevels(players: { position: string; fpg: number }[], lineup: Lineup, cfg: ModelConfig): Record<Pos, number> {
  const starters = startersByPosition(players, lineup);
  const out = {} as Record<Pos, number>;
  for (const pos of SKILL) {
    const list = players.filter((p) => p.position === pos).map((p) => p.fpg).sort((a, b) => b - a);
    const n = Math.max(1, Math.round(starters[pos] * cfg.formats.replacementDepth[pos]));
    out[pos] = list[Math.min(n, list.length) - 1] ?? 0;
  }
  return out;
}
