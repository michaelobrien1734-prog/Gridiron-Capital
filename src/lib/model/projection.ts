/**
 * Pure projection + value math. No DB access, so it's fully unit-testable.
 *
 *   rate (FP per full game of snaps = talent / efficiency)  ×  role (snap share)  =  FP/G
 *
 * Y1 = current rate × current role (how the team uses him now; depth chart for players without a
 * role yet). Y2..Y5 = rate and snap share moved by what happened to historical comparable players at
 * his position (blended with the position's age curve), minus snaps lost to a positional logjam.
 * Availability (games share) comes from games-played history, age and current injury.
 * Year value = value over the position's replacement level × availability.
 */
import type { ModelConfig, Pos } from "@/config/model";
import type { Trajectory } from "./comps";

export interface SeasonSample {
  season: string; // "2025"
  gp: number;
  /** Fantasy points per game under the active scoring. */
  fpg: number;
  /**
   * Typical (median) share of offensive snaps per game played, in percent (0-100): his role.
   * Median, so games he left injured don't read as a smaller role (missed time is availability).
   */
  snap: number;
  /** Fantasy points per full game of snaps (over the snaps he actually played). */
  rate100: number;
  /** Snap-games × 100 actually played (e.g. 8 games at 75% = 600): the rate's sample size. */
  snapTotal: number;
  /** Games the player's team has played this season (17 for completed seasons). */
  teamGames: number;
}

export interface InjuryInfo {
  status: string | null; // Sleeper injury_status: Questionable, Doubtful, Out, IR, PUP, Sus, ...
  bodyPart: string | null;
  notes: string | null;
}

export interface PlayerModelInput {
  sleeperId: string;
  position: Pos;
  age: number;
  draftPick: number | null;
  current: SeasonSample | null;
  previous: SeasonSample[]; // completed seasons, most recent first
  depthOrder: number | null; // Sleeper depth chart order at his position (1 = starter)
  /** On an NFL roster? Free agents get a backup's role until someone signs them. */
  onTeam: boolean;
  logjamBlockers: number;
  injury: InjuryInfo;
  /** Comparable-player trajectory (null if not enough comps). */
  trajectory: Trajectory | null;
  /** Rookie comps' first-season production (for players with a small NFL sample). */
  rookiePrior: { rate100: number; snap: number } | null;
  /** Manual scouting multiplier on talent (1 = none). */
  talentMultiplier?: number;
}

export interface Projection {
  rate100: number[]; // Y1..Y5 fantasy points per full game of snaps
  snap: number[]; // Y1..Y5 snap share (%)
  mid: number[]; // Y1..Y5 projected FP/G
  low: number[];
  high: number[];
  availability: number[]; // Y1..Y5 expected share of games played
  yearValues: number[]; // value over replacement × availability, per year
  injuryNote: string | null;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export function ageFactor(age: number, pos: Pos, cfg: ModelConfig): number {
  return cfg.ageCurve[pos].find((r) => age <= r.maxAge)?.factor ?? 1;
}

/** Cumulative age-curve multiplier from `age` to `age + years`. */
export function ageCurveCumulative(age: number, years: number, pos: Pos, cfg: ModelConfig): number {
  let m = 1;
  for (let i = 1; i <= years; i++) m *= ageFactor(age + i, pos, cfg);
  return m;
}

const rateOf = (s: SeasonSample) => s.rate100;
/** Snap-games × 100 played (e.g. 8 games at 75% = 600). */
export const snapsOf = (s: SeasonSample) => s.snapTotal;

function blendRates(samples: { s: SeasonSample; w: number }[], cfg: ModelConfig): number | null {
  let num = 0;
  let den = 0;
  for (const { s, w } of samples) {
    const m = snapsOf(s);
    if (!s || m <= 0 || w <= 0) continue;
    const rel = m / (m + cfg.baseline.reliabilitySnaps); // reliability of a season's per-snap rate
    num += w * rel * rateOf(s);
    den += w * rel;
  }
  return den ? num / den : null;
}

/**
 * Talent rate (FP per full game of snaps): last two seasons weighted 65/35. While the current
 * season is young it blends from (last, two-ago) toward (current, last); then small samples are
 * shrunk toward a prior rate with `priorSnaps` pseudo snap-games.
 */
export function baselineRate(p: PlayerModelInput, priorRate: number, cfg: ModelConfig): number {
  const [w1, w2] = cfg.baseline.seasonWeights;
  const [prev1, prev2] = p.previous;
  const lambda = p.current ? clamp(p.current.gp / cfg.baseline.currentSeasonFullSampleGames, 0, 1) : 0;
  const recent = blendRates([{ s: p.current!, w: w1 }, { s: prev1, w: w2 }].filter((x) => x.s), cfg);
  const completed = blendRates([{ s: prev1, w: w1 }, { s: prev2, w: w2 }].filter((x) => x.s), cfg);
  let rate = 0;
  if (recent != null && completed != null) rate = lambda * recent + (1 - lambda) * completed;
  else rate = recent ?? completed ?? 0;

  const snaps = [p.current, prev1, prev2].reduce((n, s) => n + (s ? snapsOf(s) : 0), 0);
  const k = cfg.baseline.priorSnaps;
  if (snaps <= 0) return priorRate;
  return (snaps * rate + k * priorRate) / (snaps + k);
}

const HURT = new Set(["out", "ir", "pup", "nfi", "sus", "doubtful"]);

/** Snap share the team gives him now (Y1 role). */
export function roleSnaps(p: PlayerModelInput, cfg: ModelConfig): number {
  const table = cfg.depthChartSnaps[p.position];
  const stats = statsRoleSnaps(p, cfg);
  if (!p.onTeam) return Math.min(stats, table[1]);
  // QB: the depth chart decides for healthy players. A hurt QB drops down the chart while he's out
  // (an IR'd starter can show as #4), so his role comes from his own snaps; the missed games are
  // handled by availability.
  const hurt = HURT.has((p.injury.status ?? "").toLowerCase());
  if (p.position === "QB" && p.depthOrder && !hurt) {
    if (p.depthOrder >= 2) return table[Math.min(p.depthOrder, table.length) - 1];
    return Math.max(stats, cfg.baseline.qbStarterSnap);
  }
  return stats;
}

function statsRoleSnaps(p: PlayerModelInput, cfg: ModelConfig): number {
  const table = cfg.depthChartSnaps[p.position];
  const depthSnap = p.depthOrder ? table[Math.min(p.depthOrder, table.length) - 1] : table[table.length - 2];
  const fallback = p.rookiePrior ? (depthSnap + p.rookiePrior.snap) / 2 : depthSnap;
  const last = p.previous[0];
  if (p.current && p.current.gp > 0) {
    const mu = clamp(p.current.gp / cfg.baseline.roleFullSampleGames, 0, 1);
    return mu * p.current.snap + (1 - mu) * (last ? last.snap : fallback);
  }
  return last ? last.snap : fallback; // hurt so far this season, or a rookie yet to play
}

/** Share of team games played over recent seasons (current season counts by its games so far). */
export function availabilityShare(p: PlayerModelInput, cfg: ModelConfig): number {
  const samples = [p.current, ...p.previous.slice(0, 2)].filter(
    (s): s is SeasonSample => !!s && s.teamGames > 0 && s.snap >= cfg.availability.minSnapForAvailability,
  );
  if (!samples.length) return 1 - (1 - cfg.availability.minShare) / 3;
  let played = 0;
  let possible = 0;
  for (const s of samples) {
    played += Math.min(s.gp, s.teamGames);
    possible += s.teamGames;
  }
  return clamp(played / possible, cfg.availability.minShare, 1);
}

/** Current-injury effect on this season's remaining games, plus a lingering hit after major injuries. */
export function injuryEffect(inj: InjuryInfo, cfg: ModelConfig): { y1Games: number; y2Rate: number; note: string | null } {
  const c = cfg.availability.injury;
  const status = (inj.status ?? "").toLowerCase();
  const text = `${inj.notes ?? ""} ${inj.bodyPart ?? ""}`.toLowerCase();
  const major = /achilles|acl|patellar/.test(text) && /surgery|tear|rupture|torn/.test(text);
  if (!status || status === "active" || status === "na") return { y1Games: 1, y2Rate: 1, note: null };
  const where = [inj.bodyPart, inj.notes].filter(Boolean).join(", ");
  const label = `${inj.status}${where ? ` (${where})` : ""}`;
  if (/season|out for (the )?year/.test(text) || (major && ["out", "ir", "pup"].includes(status))) {
    return { y1Games: c.seasonEnding, y2Rate: major ? c.majorNextYearRate : 1, note: `${label}: likely out for the rest of this season` };
  }
  if (/surgery/.test(text)) return { y1Games: c.surgery, y2Rate: 1, note: `${label}: extended absence expected` };
  if (["ir", "pup", "nfi", "sus"].includes(status)) return { y1Games: c.ir, y2Rate: 1, note: label };
  if (status === "out") return { y1Games: c.out, y2Rate: 1, note: label };
  if (status === "doubtful") return { y1Games: c.doubtful, y2Rate: 1, note: label };
  return { y1Games: c.questionable, y2Rate: 1, note: label };
}

/** Value over replacement for one projected season, smooth below replacement (softplus). */
export function valueOverReplacement(fpg: number, replacementFpg: number, softness: number): number {
  const x = (fpg - replacementFpg) / softness;
  const sp = x > 20 ? x : Math.log1p(Math.exp(x));
  return sp * softness;
}

/** Projection without values (values need the league-wide replacement levels). */
export function projectPlayer(p: PlayerModelInput, priorRate: number, cfg: ModelConfig): Omit<Projection, "yearValues"> {
  const years = cfg.value.yearWeights.length;
  const blend = cfg.comps.blend;
  const injury = injuryEffect(p.injury, cfg);
  const talent = p.talentMultiplier ?? 1;
  const rate1 = baselineRate(p, p.rookiePrior?.rate100 ?? priorRate, cfg) * talent;
  const snap1 = roleSnaps(p, cfg);
  const baseShare = availabilityShare(p, cfg);

  const rate100: number[] = [];
  const snap: number[] = [];
  const availability: number[] = [];
  for (let t = 0; t < years; t++) {
    const age = p.age + t;
    let r = rate1;
    let m = snap1;
    if (t > 0) {
      const ageCum = ageCurveCumulative(p.age, t, p.position, cfg);
      const g = p.trajectory?.rateGrowth[t - 1];
      r = rate1 * (g != null ? blend * g + (1 - blend) * ageCum : ageCum);
      // Own role carried forward with comps' snap-share changes ...
      const d = p.trajectory?.snapDelta[t - 1];
      const own = snap1 + (d != null ? blend * d : 0);
      // ... converging toward the snap share comparable players actually earned.
      const level = p.trajectory?.snapLevel[t - 1];
      const c = level != null ? (cfg.comps.roleConvergence[t] ?? 0) : 0;
      // A scouting bump also means the team should find him more snaps.
      m = (1 - c) * own + c * (level ?? own) * Math.min(1.3, talent);
      const growth = m - snap1;
      if (growth > 0) m = snap1 + Math.max(0, growth - p.logjamBlockers * (cfg.logjam.snapPenaltyPerBlocker[t] ?? 0));
      m = clamp(m, 0, 100);
      if (t === 1) r *= injury.y2Rate;
    }
    let share = clamp(baseShare - cfg.availability.agingDropPerYear * Math.max(0, age - 30), cfg.availability.minShare, 1);
    if (t === 0) share *= injury.y1Games;
    rate100.push(r);
    snap.push(m);
    availability.push(share);
  }

  const mid = rate100.map((r, t) => (r * snap[t]) / 100);
  const b = cfg.band;
  const thin = !p.trajectory || p.trajectory.effectiveN < 8;
  const width = (t: number) =>
    b.base + b.perYear * t + (p.age <= b.youthAge ? b.youthExtra : 0) + (thin && t > 0 ? b.thinCompsExtra : 0);
  // Years 2-5: floor / ceiling from how the comps' futures actually spread out.
  const ceil = (t: number) => {
    const r = t > 0 ? p.trajectory?.ceilingRatio?.[t - 1] : null;
    return r != null ? clamp(r, 1 + width(t) / 2, b.maxCeilingRatio) : 1 + width(t);
  };
  const floor = (t: number) => {
    const r = t > 0 ? p.trajectory?.floorRatio?.[t - 1] : null;
    return r != null ? clamp(r, b.minFloorRatio, 1 - width(t) / 2) : 1 - width(t);
  };
  return {
    rate100,
    snap,
    mid,
    low: mid.map((m, t) => m * floor(t)),
    high: mid.map((m, t) => m * ceil(t)),
    availability,
    injuryNote: injury.note,
  };
}

/**
 * Per-year value against the position's replacement level. Year 1 uses the expected projection
 * (that's also the Redraft value); Years 2-5 credit part of the ceiling (upsideWeight).
 */
export function yearValues(proj: Omit<Projection, "yearValues">, replacementFpg: number, cfg: ModelConfig): number[] {
  const a = cfg.availability;
  return proj.mid.map((m, t) => {
    const fpg = t === 0 ? m : m + cfg.value.upsideWeight * (proj.high[t] - m);
    return valueOverReplacement(fpg, replacementFpg, cfg.value.softness) * (a.valueFloor + (1 - a.valueFloor) * proj.availability[t]);
  });
}

/** Value of prime years remaining after the 5-year window (0 once past the position's prime). */
export function longevityValue(yearVals: number[], ageNow: number, pos: Pos, cfg: ModelConfig): number {
  const { primeEndAge, maxExtraYears, decay } = cfg.value.longevity;
  const last = yearVals.length - 1;
  const ageAtLast = ageNow + last;
  const extra = Math.min(maxExtraYears, Math.max(0, primeEndAge[pos] - ageAtLast));
  const w = cfg.value.yearWeights[last] ?? 0;
  let total = 0;
  for (let k = 1; k <= extra; k++) total += yearVals[last] * w * Math.pow(decay, k);
  return total;
}

export function weightedValue(values: number[], weights: number[]): number {
  return values.reduce((sum, v, i) => sum + v * (weights[i] ?? 0), 0);
}

/** The Nth-best value in a list. */
export function replacementLevel(values: number[], rank: number): number {
  const sorted = [...values].sort((a, b) => b - a);
  return sorted[Math.min(rank, sorted.length) - 1] ?? 0;
}

/** Y1 weight: the rest of this season shrinks as it's played (progress 0 = before week 1, 1 = done). */
export function y1Weight(progress: number, cfg: ModelConfig): number {
  const p = clamp(progress, 0, 1);
  return 1 - p * (1 - cfg.value.y1MinWeight);
}
