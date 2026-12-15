/**
 * Trade evaluation. Pure functions, shared by the client calculator and tests.
 *
 * - Mode value: Dynasty (5-yr), Redraft (this season only), Contender (front-loaded years),
 *   Rebuilding (back-loaded years). Picks are scaled per mode and worth nothing in redraft.
 * - Stud adjustment: each asset counts v × (1 + studBonus × (v / scaleMax)^studExponent), so a
 *   star is worth more than the same total spread over several mid players. This is the common
 *   "consolidation premium" idea used by public trade calculators, with our own parameters.
 * - Roster-spot cost: receiving more pieces than you send costs a roster spot per extra piece.
 */
import type { ModelConfig } from "@/config/model";

export type TradeMode = "dynasty" | "redraft" | "contender" | "rebuilding";

export interface TradeAsset {
  id: string; // "p:<sleeperId>" or "k:<season>:<round>:<originalRosterId>"
  kind: "player" | "pick";
  name: string;
  gsisId?: string | null;
  team?: string | null;
  sub: string;
  ownerRosterId: number | null;
  dynastyValue: number;
  redraftValue: number;
  yearValues: number[] | null; // players only
}

export interface SideResult {
  index: number;
  receives: TradeAsset[];
  sends: TradeAsset[];
  rawIn: number;
  rawOut: number;
  adjustedIn: number; // after stud adjustment and roster-spot cost
  adjustedOut: number;
  net: number; // adjustedIn - adjustedOut
}

export interface Verdict {
  kind: "fair" | "slight" | "big";
  winner: number | null; // side index
  pctGap: number;
  text: string;
}

export function modeValue(a: TradeAsset, mode: TradeMode, cfg: ModelConfig): number {
  if (a.kind === "pick") return Math.round(a.dynastyValue * (cfg.trade.modePickMultiplier[mode] ?? 1));
  if (mode === "dynasty") return a.dynastyValue;
  if (mode === "redraft") return a.redraftValue;
  // Re-weight the player's own year values, keeping the dynasty scale.
  const wd = cfg.trade.modeYearWeights.dynasty;
  const wm = cfg.trade.modeYearWeights[mode];
  const yv = a.yearValues ?? [];
  const rawD = yv.reduce((s, v, i) => s + v * (wd[i] ?? 0), 0);
  const rawM = yv.reduce((s, v, i) => s + v * (wm[i] ?? 0), 0);
  if (rawD <= 0) return 0;
  const sumD = wd.reduce((a2, b) => a2 + b, 0);
  const sumM = wm.reduce((a2, b) => a2 + b, 0);
  return Math.round(a.dynastyValue * (rawM / rawD) * (sumD / sumM));
}

/** Stud-adjusted value of one asset. */
export function studAdjusted(v: number, cfg: ModelConfig): number {
  const x = Math.max(0, v) / cfg.value.scaleMax;
  return v * (1 + cfg.trade.studBonus * Math.pow(x, cfg.trade.studExponent));
}

/**
 * Evaluate an N-team trade. `receives[i]` = assets team i receives. What team i sends is
 * every asset received by other teams that team i currently owns (or, without a league,
 * for 2 sides: what the other side receives).
 */
export function evaluateTrade(receives: TradeAsset[][], mode: TradeMode, cfg: ModelConfig, owners?: (a: TradeAsset) => number | null) {
  const n = receives.length;
  const all = receives.flat();
  const sendsOf = (i: number) =>
    owners
      ? all.filter((a) => owners(a) === i && !receives[i].includes(a))
      : n === 2
        ? receives[1 - i]
        : [];
  const sides: SideResult[] = receives.map((rec, i) => {
    const sends = sendsOf(i);
    const vin = rec.map((a) => modeValue(a, mode, cfg));
    const vout = sends.map((a) => modeValue(a, mode, cfg));
    const extra = Math.max(0, rec.length - sends.length);
    const adjustedIn = vin.reduce((s, v) => s + studAdjusted(v, cfg), 0) - extra * cfg.trade.rosterSpotValue;
    const adjustedOut = vout.reduce((s, v) => s + studAdjusted(v, cfg), 0) - Math.max(0, sends.length - rec.length) * cfg.trade.rosterSpotValue;
    return {
      index: i,
      receives: rec,
      sends,
      rawIn: vin.reduce((s, v) => s + v, 0),
      rawOut: vout.reduce((s, v) => s + v, 0),
      adjustedIn: Math.round(adjustedIn),
      adjustedOut: Math.round(adjustedOut),
      net: Math.round(adjustedIn - adjustedOut),
    };
  });
  return { sides, verdict: verdictOf(sides, cfg) };
}

export function verdictOf(sides: SideResult[], cfg: ModelConfig): Verdict {
  const best = [...sides].sort((a, b) => b.net - a.net)[0];
  const scale = Math.max(1, ...sides.map((s) => Math.max(s.adjustedIn, s.adjustedOut)));
  const pctGap = best ? Math.max(0, best.net) / scale : 0;
  if (!best || sides.every((s) => s.receives.length === 0)) return { kind: "fair", winner: null, pctGap: 0, text: "Add assets to both sides" };
  if (pctGap < cfg.trade.fairPct) return { kind: "fair", winner: null, pctGap, text: "Fair trade" };
  const kind = pctGap < cfg.trade.slightPct ? "slight" : "big";
  return { kind, winner: best.index, pctGap, text: kind === "slight" ? "Slight win" : "Big win" };
}

/**
 * "To even it up, add...": assets the winning side could add (sending to the losing side)
 * that bring the trade closest to even. Only for 2-sided trades.
 */
export function evenItUp(
  receives: TradeAsset[][],
  mode: TradeMode,
  cfg: ModelConfig,
  pool: TradeAsset[],
  limit = 5,
  owners?: (a: TradeAsset) => number | null,
): { asset: TradeAsset; gapAfter: number }[] {
  if (receives.length !== 2) return [];
  const { sides, verdict } = evaluateTrade(receives, mode, cfg, owners);
  if (verdict.winner == null) return [];
  const winner = verdict.winner;
  const loser = 1 - winner;
  const used = new Set(receives.flat().map((a) => a.id));
  const winnerOwned = owners ? (a: TradeAsset) => owners(a) === winner : () => true;
  const candidates = pool.filter((a) => !used.has(a.id) && winnerOwned(a) && modeValue(a, mode, cfg) > 0);
  const scored = candidates.map((asset) => {
    const next = receives.map((r, i) => (i === loser ? [...r, asset] : r));
    const after = evaluateTrade(next, mode, cfg, owners).sides;
    return { asset, gapAfter: Math.abs(after[winner].net) };
  });
  const current = Math.abs(sides[winner].net);
  return scored.filter((s) => s.gapAfter < current).sort((a, b) => a.gapAfter - b.gapAfter).slice(0, limit);
}
