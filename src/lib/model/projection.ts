/**
 * Pure projection + value math. No DB access, so it's fully unit-testable.
 *
 *   rate (FP per 36 min = talent)  ×  role (minutes per game)  =  FP/G
 *
 * Y1 = current rate × current role (how the team uses him now; depth chart for
 * players without a role yet). Y2..Y5 = rate and minutes moved by what happened to
 * historical comparable players (blended with the age curve), minus minutes lost to a
 * positional logjam. Availability (games share) comes from games-played history,
 * age and current injury. Year value = value over replacement × availability.
 */
import type { ModelConfig } from "@/config/model";
import type { Trajectory } from "./comps";

export interface SeasonSample {
  season: string; // "2025-26"
  gp: number;
  /** Fantasy points per game under the active scoring. */
  fpg: number;
  mpg: number;
  usgPct: number | null;
  /** Games the player's team has played this season (82 for completed seasons). */
  teamGames: number;
}

export interface InjuryInfo {
  status: string | null; // Sleeper injury_status: Out, DTD, IR, Questionable, ...
  bodyPart: string | null;
  notes: string | null;
}

export interface PlayerModelInput {
  sleeperId: string;
  age: number;
  draftPick: number | null;
  current: SeasonSample | null;
  previous: SeasonSample[]; // completed seasons, most recent first
  depthOrder: number | null; // Sleeper depth chart order at his position (1 = starter)
  logjamBlockers: number;
  injury: InjuryInfo;
  /** Comparable-player trajectory (null if not enough comps). */
  trajectory: Trajectory | null;
  /** Rookie comps' first-season production (for players with a small NBA sample). */
  rookiePrior: { rate36: number; mpg: number } | null;
  /** Manual scouting multiplier on talent (1 = none). */
  talentMultiplier?: number;
}

export interface Projection {
  rate36: number[]; // Y1..Y5 fantasy points per 36
  mpg: number[]; // Y1..Y5 minutes per game
  mid: number[]; // Y1..Y5 projected FP/G
  low: number[];
  high: number[];
  availability: number[]; // Y1..Y5 expected share of games played
  yearValues: number[]; // value over replacement × availability, per year
  injuryNote: string | null;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export function ageFactor(age: number, cfg: ModelConfig): number {
  return cfg.ageCurve.find((r) => age <= r.maxAge)?.factor ?? 1;
}

/** Cumulative age-curve multiplier from `age` to `age + years`. */
export function ageCurveCumulative(age: number, years: number, cfg: ModelConfig): number {
  let m = 1;
  for (let i = 1; i <= years; i++) m *= ageFactor(age + i, cfg);
  return m;
}

const rateOf = (s: SeasonSample) => (s.mpg > 0 ? (s.fpg * 36) / s.mpg : 0);
const minutesOf = (s: SeasonSample) => s.gp * s.mpg;

function blendRates(samples: { s: SeasonSample; w: number }[]): number | null {
  let num = 0;
  let den = 0;
  for (const { s, w } of samples) {
    const m = minutesOf(s);
    if (!s || m <= 0 || w <= 0) continue;
    const rel = m / (m + 300); // reliability of a season's per-minute rate
    num += w * rel * rateOf(s);
    den += w * rel;
  }
  return den ? num / den : null;
}

/**
 * Talent rate (FP/36): last two seasons weighted 65/35. While the current season is
 * young it blends from (last, two-ago) toward (current, last); then small samples are
 * shrunk toward a prior rate with `priorMinutes` pseudo-minutes.
 */
export function baselineRate(p: PlayerModelInput, priorRate: number, cfg: ModelConfig): number {
  const [w1, w2] = cfg.baseline.seasonWeights;
  const [prev1, prev2] = p.previous;
  const lambda = p.current ? clamp(p.current.gp / cfg.baseline.currentSeasonFullSampleGames, 0, 1) : 0;
  const recent = blendRates([{ s: p.current!, w: w1 }, { s: prev1, w: w2 }].filter((x) => x.s));
  const completed = blendRates([{ s: prev1, w: w1 }, { s: prev2, w: w2 }].filter((x) => x.s));
  let rate = 0;
  if (recent != null && completed != null) rate = lambda * recent + (1 - lambda) * completed;
  else rate = recent ?? completed ?? 0;

  const minutes = [p.current, prev1, prev2].reduce((n, s) => n + (s ? minutesOf(s) : 0), 0);
  const k = cfg.baseline.priorMinutes;
  if (minutes <= 0) return priorRate;
  return (minutes * rate + k * priorRate) / (minutes + k);
}

/** Minutes per game the team gives him now (Y1 role). */
export function roleMinutes(p: PlayerModelInput, cfg: ModelConfig): number {
  const table = cfg.depthChartMinutes;
  const depthMin = p.depthOrder ? table[Math.min(p.depthOrder, table.length) - 1] : table[table.length - 2];
  const fallback = p.rookiePrior ? (depthMin + p.rookiePrior.mpg) / 2 : depthMin;
  const last = p.previous[0];
  if (p.current && p.current.gp > 0) {
    const mu = clamp(p.current.gp / cfg.baseline.roleFullSampleGames, 0, 1);
    return mu * p.current.mpg + (1 - mu) * (last ? last.mpg : fallback);
  }
  return last ? last.mpg : fallback; // hurt so far this season, or a rookie yet to play
}

/** Share of team games played over recent seasons (current season counts by its games so far). */
export function availabilityShare(p: PlayerModelInput, cfg: ModelConfig): number {
  const samples = [p.current, ...p.previous.slice(0, 2)].filter(
    (s): s is SeasonSample => !!s && s.teamGames > 0 && s.mpg >= cfg.availability.minMpgForAvailability,
  );
  if (!samples.length) return 1 - (1 - cfg.availability.minShare) / 2;
  let played = 0;
  let possible = 0;
  for (const s of samples) {
    played += Math.min(s.gp, s.teamGames);
    possible += s.teamGames;
  }
  return clamp(played / possible, cfg.availability.minShare, 1);
}

/** Current-injury effect on this season's games, plus a lingering hit after major injuries. */
export function injuryEffect(inj: InjuryInfo, cfg: ModelConfig): { y1Games: number; y2Rate: number; note: string | null } {
  const c = cfg.availability.injury;
  const status = (inj.status ?? "").toLowerCase();
  const text = `${inj.notes ?? ""} ${inj.bodyPart ?? ""}`.toLowerCase();
  const major = /achilles|acl|patellar/.test(text) && /surgery|tear|rupture/.test(text);
  if (!status || status === "active") return { y1Games: 1, y2Rate: 1, note: null };
  const where = [inj.bodyPart, inj.notes].filter(Boolean).join(", ");
  if (/season|out for season/.test(text) || (major && (status === "out" || status === "ir"))) {
    return { y1Games: c.seasonEnding, y2Rate: major ? c.majorNextYearRate : 1, note: `${inj.status}${where ? ` (${where})` : ""}: likely misses most of this season` };
  }
  if (/surgery/.test(text)) return { y1Games: c.surgery, y2Rate: 1, note: `${inj.status} (${where}): extended absence expected` };
  if (status === "out" || status === "ir" || status === "sus") return { y1Games: c.out, y2Rate: 1, note: `${inj.status}${where ? ` (${where})` : ""}` };
  return { y1Games: c.dayToDay, y2Rate: 1, note: `${inj.status}${where ? ` (${where})` : ""}` };
}

/** Value over replacement for one projected season, smooth below replacement (softplus). */
export function valueOverReplacement(fpg: number, replacementFpg: number, softness: number): number {
  const x = (fpg - replacementFpg) / softness;
  const sp = x > 20 ? x : Math.log1p(Math.exp(x));
  return sp * softness;
}

/** Projection without values (values need the league-wide replacement level). */
export function projectPlayer(p: PlayerModelInput, priorRate: number, cfg: ModelConfig): Omit<Projection, "yearValues"> {
  const years = cfg.value.yearWeights.length;
  const blend = cfg.comps.blend;
  const injury = injuryEffect(p.injury, cfg);
  const talent = p.talentMultiplier ?? 1;
  const rate1 = baselineRate(p, p.rookiePrior?.rate36 ?? priorRate, cfg) * talent;
  const mpg1 = roleMinutes(p, cfg);
  const baseShare = availabilityShare(p, cfg);

  const rate36: number[] = [];
  const mpg: number[] = [];
  const availability: number[] = [];
  for (let t = 0; t < years; t++) {
    const age = p.age + t;
    let r = rate1;
    let m = mpg1;
    if (t > 0) {
      const ageCum = ageCurveCumulative(p.age, t, cfg);
      const g = p.trajectory?.rateGrowth[t - 1];
      r = rate1 * (g != null ? blend * g + (1 - blend) * ageCum : ageCum);
      // Own role carried forward with comps' minute changes ...
      const d = p.trajectory?.mpgDelta[t - 1];
      const own = mpg1 + (d != null ? blend * d : 0);
      // ... converging toward the minutes comparable players actually earned.
      const level = p.trajectory?.mpgLevel[t - 1];
      const c = level != null ? (cfg.comps.roleConvergence[t] ?? 0) : 0;
      // A scouting bump also means the team should find him more minutes.
      m = (1 - c) * own + c * (level ?? own) * Math.min(1.3, talent);
      const growth = m - mpg1;
      if (growth > 0) m = mpg1 + Math.max(0, growth - p.logjamBlockers * (cfg.logjam.mpgPenaltyPerBlocker[t] ?? 0));
      m = clamp(m, 0, 40);
      if (t === 1) r *= injury.y2Rate;
    }
    let share = clamp(baseShare - cfg.availability.agingDropPerYear * Math.max(0, age - 30), cfg.availability.minShare, 1);
    if (t === 0) share *= injury.y1Games;
    rate36.push(r);
    mpg.push(m);
    availability.push(share);
  }

  const mid = rate36.map((r, t) => (r * mpg[t]) / 36);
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
    rate36,
    mpg,
    mid,
    low: mid.map((m, t) => m * floor(t)),
    high: mid.map((m, t) => m * ceil(t)),
    availability,
    injuryNote: injury.note,
  };
}

/**
 * Per-year value. Year 1 uses the expected projection (that's also the Redraft value);
 * Years 2-5 credit part of the ceiling (upsideWeight), so upside counts in dynasty.
 */
export function yearValues(proj: Omit<Projection, "yearValues">, replacementFpg: number, cfg: ModelConfig): number[] {
  const a = cfg.availability;
  return proj.mid.map((m, t) => {
    const fpg = t === 0 ? m : m + cfg.value.upsideWeight * (proj.high[t] - m);
    return valueOverReplacement(fpg, replacementFpg, cfg.value.softness) * (a.valueFloor + (1 - a.valueFloor) * proj.availability[t]);
  });
}

/** Value of prime years remaining after the 5-year window (0 for anyone 30+ by Y5). */
export function longevityValue(yearVals: number[], ageNow: number, cfg: ModelConfig): number {
  const { primeEndAge, maxExtraYears, decay } = cfg.value.longevity;
  const last = yearVals.length - 1;
  const ageAtLast = ageNow + last;
  const extra = Math.min(maxExtraYears, Math.max(0, primeEndAge - ageAtLast));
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
