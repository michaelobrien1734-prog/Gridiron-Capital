/**
 * Team outlook / power rankings and pick values for a league. Pure functions.
 *
 *  Overall  = star-weighted dynasty value of all assets (players + picks)
 *  Current  = best Year-1 starting lineup (projected FP/G × availability) for the league's slots
 *  Future   = star-weighted value of Years 2-5 + picks
 *  PG..C    = dynasty value of the best players at each primary position
 *  Picks    = total value of owned picks
 */
import type { ModelConfig } from "@/config/model";
import { nextDraftSlotSd, pickLabel, pickValue, slotDistribution } from "@/lib/model/picks";
import { POSITIONS } from "@/lib/model/rankings";
import { canFillSlot, starterSlots, type SlotCounts } from "./roster-slots";

export interface OutlookPlayer {
  sleeperId: string;
  name: string;
  age: number | null;
  position: string; // primary
  eligible: string[];
  dynastyValue: number;
  redraftValue: number;
  yearValues: number[]; // Y1..Y5 raw value over replacement
  y1Fpg: number;
  y1Availability: number;
}

export interface OutlookTeamInput {
  rosterId: number;
  wins: number;
  losses: number;
  ties: number;
  fpts: number;
  players: OutlookPlayer[];
}

export interface OwnedPick {
  season: string;
  round: number;
  originalRosterId: number;
  ownerRosterId: number;
}

export interface ValuedPick extends OwnedPick {
  value: number;
  projectedSlot: number;
  /** P(slot = k+1) used to value the pick */
  dist: number[];
  label: string; // "2027 1.03" or "2028 1st (early)"
  basis: "simulation" | "standings" | "team strength";
}

export type Label =
  | "GOAT"
  | "Powerhouse"
  | "Elite Contender"
  | "Fringe Contender"
  | "No Man's Land"
  | "Rebuilding"
  | "Elite Rebuilder"
  | "Runt";

/**
 * Outlook label from the Current (contending) rank and the Future rank, out of n teams.
 * Bands: top 2 | rest of top half | rest of bottom half | bottom 2.
 *
 *   GOAT              #1 Current and #1 Future
 *   Powerhouse        top 2 in both
 *   Runt              bottom 2 in both
 *   Elite Rebuilder   #1 Future, bottom-half Current
 *   Rebuilding        bottom-half Current, top-half Future
 *   Elite Contender   top-2 Current (Future outside the top 2)
 *   Fringe Contender  top-half Current (outside the top 2)
 *   No Man's Land     everything in between
 */
export function outlookLabel(current: number, future: number, n: number): Label {
  const top2 = (r: number) => r <= 2;
  const bottom2 = (r: number) => r >= n - 1;
  const topHalf = (r: number) => r <= n / 2;
  if (current === 1 && future === 1) return "GOAT";
  if (top2(current) && top2(future)) return "Powerhouse";
  if (bottom2(current) && bottom2(future)) return "Runt";
  if (future === 1 && !topHalf(current)) return "Elite Rebuilder";
  if (!topHalf(current) && topHalf(future)) return "Rebuilding";
  if (top2(current)) return "Elite Contender";
  if (topHalf(current)) return "Fringe Contender";
  return "No Man's Land";
}

export interface TeamOutlook {
  rosterId: number;
  overall: number;
  current: number; // lineup FP/G
  future: number;
  positions: Record<string, number>;
  picks: number;
  playerValue: number;
  ranks: Record<"overall" | "current" | "future" | "picks" | (typeof POSITIONS)[number], number>;
  label: Label;
  lineup: { slot: string; sleeperId: string | null; fpg: number }[];
  valuedPicks: ValuedPick[];
  avgAge: number | null; // value-weighted
}

/** Star-weighted sum: sort desc, weight i-th asset by decay^(i-1). */
export function starWeighted(values: number[], decay: number): number {
  return [...values].sort((a, b) => b - a).reduce((sum, v, i) => sum + v * Math.pow(decay, i), 0);
}

/**
 * Best starting lineup for the league's starter slots. Greedy: best players first, each
 * into the most restrictive open slot he can fill (PG/SG/SF/PF/C, then G/F, then UTIL).
 */
export function bestLineup(players: OutlookPlayer[], counts: SlotCounts) {
  const slots = starterSlots(counts);
  const restrictiveness = (s: string) => (["PG", "SG", "SF", "PF", "C"].includes(s) ? 0 : s === "UTIL" ? 2 : 1);
  const open = slots.map((slot, i) => ({ slot, i, filled: null as OutlookPlayer | null }));
  const ordered = [...players].sort((a, b) => b.y1Fpg * b.y1Availability - a.y1Fpg * a.y1Availability);
  for (const p of ordered) {
    const fits = open
      .filter((o) => !o.filled && canFillSlot(o.slot, p.eligible.length ? p.eligible : [p.position]))
      .sort((a, b) => restrictiveness(a.slot) - restrictiveness(b.slot));
    if (fits[0]) fits[0].filled = p;
  }
  return open.map((o) => ({ slot: o.slot, sleeperId: o.filled?.sleeperId ?? null, fpg: o.filled ? o.filled.y1Fpg * o.filled.y1Availability : 0 }));
}

/** Standings order, best first: wins, then ties, then points for. */
export function standings(teams: OutlookTeamInput[]): number[] {
  return [...teams]
    .sort((a, b) => b.wins - a.wins || b.ties - a.ties || b.fpts - a.fpts)
    .map((t) => t.rosterId);
}

export function rankDesc(entries: [number, number][]): Map<number, number> {
  const sorted = [...entries].sort((a, b) => b[1] - a[1]);
  return new Map(sorted.map(([id], i) => [id, i + 1]));
}

export function buildOutlook(opts: {
  teams: OutlookTeamInput[];
  picks: OwnedPick[];
  slotCounts: SlotCounts;
  pickCurves: Record<string, number[]>;
  currentSeasonStartYear: number;
  seasonProgress: number; // 0..1 share of the fantasy regular season played
  cfg: ModelConfig;
  /** Simulated next-draft slot distribution by original roster (overrides the standings estimate). */
  nextDraftDist?: Map<number, number[]>;
}): TeamOutlook[] {
  const { teams, picks, slotCounts, pickCurves, currentSeasonStartYear, seasonProgress, cfg, nextDraftDist } = opts;
  const n = teams.length;
  const decay = cfg.team.assetDecay;
  const futureWeights = cfg.value.yearWeights.slice(1);

  // Player-only future strength (for projecting later drafts' slots).
  const futurePlayers = new Map(
    teams.map((t) => [t.rosterId, starWeighted(t.players.map((p) => p.yearValues.slice(1).reduce((s, v, i) => s + v * (futureWeights[i] ?? 0), 0)), decay)]),
  );
  const futureOrderWorstFirst = [...futurePlayers.entries()].sort((a, b) => a[1] - b[1]).map(([id]) => id);
  const standingWorstFirst = standings(teams).reverse(); // "if the season ended today"

  const valued: ValuedPick[] = picks.map((pk) => {
    const offset = Number(pk.season) - currentSeasonStartYear;
    const curve = pickCurves[pk.season] ?? pickCurves[String(Object.keys(pickCurves).sort().at(-1))] ?? [];
    const next = offset === 1;
    const order = next ? standingWorstFirst : futureOrderWorstFirst;
    const simDist = next ? nextDraftDist?.get(pk.originalRosterId) : undefined;
    const standingSlot = order.indexOf(pk.originalRosterId) + 1 || Math.ceil(n / 2);
    const sd = next ? nextDraftSlotSd(seasonProgress, cfg) : cfg.picks.laterDraftSlotSdShare * n;
    const dist = simDist && simDist.length === n ? simDist : slotDistribution(standingSlot, sd, n);
    // Label: today's standings slot for next year's pick ("if the season ended today").
    const slot = standingSlot;
    const value = pickValue(curve, pk.round, dist);
    const third = slot <= n / 3 ? "early" : slot > (2 * n) / 3 ? "late" : "mid";
    const roundName = pk.round === 1 ? "1st" : pk.round === 2 ? "2nd" : pk.round === 3 ? "3rd" : `${pk.round}th`;
    return {
      ...pk,
      value,
      projectedSlot: slot,
      dist,
      label: next ? `${pk.season} ${pickLabel(pk.round, slot)}` : `${pk.season} ${roundName} (${third})`,
      basis: next ? (simDist ? "simulation" : "standings") : "team strength",
    };
  });

  const rows = teams.map((t) => {
    const teamPicks = valued.filter((p) => p.ownerRosterId === t.rosterId).sort((a, b) => b.value - a.value);
    const pickTotal = teamPicks.reduce((s, p) => s + p.value, 0);
    const lineup = bestLineup(t.players, slotCounts);
    const current = lineup.reduce((s, l) => s + l.fpg, 0);
    // Future: Years 2-5 value, scaled to the dynasty value scale via each player's dynasty/raw ratio.
    const futureAssets = t.players.map((p) => {
      const rawAll = p.yearValues.reduce((s, v, i) => s + v * (cfg.value.yearWeights[i] ?? 0), 0);
      const rawFuture = p.yearValues.slice(1).reduce((s, v, i) => s + v * (futureWeights[i] ?? 0), 0);
      return rawAll > 0 ? (p.dynastyValue * rawFuture) / rawAll : 0;
    });
    const positions: Record<string, number> = {};
    for (const pos of POSITIONS) {
      positions[pos] = t.players
        .filter((p) => p.position === pos)
        .map((p) => p.dynastyValue)
        .sort((a, b) => b - a)
        .slice(0, cfg.team.positionDepth)
        .reduce((s, v) => s + v, 0);
    }
    const valueSum = t.players.reduce((s, p) => s + p.dynastyValue, 0);
    const ageNum = t.players.reduce((s, p) => s + (p.age ?? 0) * p.dynastyValue, 0);
    const ageDen = t.players.reduce((s, p) => s + (p.age != null ? p.dynastyValue : 0), 0);
    return {
      rosterId: t.rosterId,
      overall: Math.round(starWeighted([...t.players.map((p) => p.dynastyValue), ...teamPicks.map((p) => p.value)], decay)),
      current: Math.round(current * 10) / 10,
      future: Math.round(starWeighted([...futureAssets, ...teamPicks.map((p) => p.value)], decay)),
      positions,
      picks: pickTotal,
      playerValue: valueSum,
      lineup,
      valuedPicks: teamPicks,
      avgAge: ageDen ? Math.round((ageNum / ageDen) * 10) / 10 : null,
    };
  });

  const rank = (f: (r: (typeof rows)[number]) => number) => rankDesc(rows.map((r) => [r.rosterId, f(r)]));
  const rOverall = rank((r) => r.overall);
  const rCurrent = rank((r) => r.current);
  const rFuture = rank((r) => r.future);
  const rPicks = rank((r) => r.picks);
  const rPos = Object.fromEntries(POSITIONS.map((p) => [p, rank((r) => r.positions[p])]));

  return rows.map((r) => {
    const current = rCurrent.get(r.rosterId)!;
    const label = outlookLabel(current, rFuture.get(r.rosterId)!, n);
    return {
      ...r,
      ranks: {
        overall: rOverall.get(r.rosterId)!,
        current,
        future: rFuture.get(r.rosterId)!,
        picks: rPicks.get(r.rosterId)!,
        ...(Object.fromEntries(POSITIONS.map((p) => [p, rPos[p].get(r.rosterId)!])) as Record<(typeof POSITIONS)[number], number>),
      },
      label,
    };
  });
}
