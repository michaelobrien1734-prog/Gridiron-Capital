/**
 * Breakout score (0-100). Pure functions; every component is reported so the score is explainable.
 *
 *   Snaps        30 pts  — snap share up vs baseline (full credit at +20 points of snap share)
 *   Production   30 pts  — fantasy points per game up (full credit at +7 FP/G)
 *   Volume       20 pts  — opportunities per game up: carries + targets (+ pass attempts ÷ 3 for QBs)
 *                          (full credit at +6)
 *   Efficiency   10 pts  — fantasy points per full game of snaps up (full credit at +6)
 *   Opportunity  10 pts  — snap share freed by injured teammates at his position (full at 60 points)
 *
 * Small samples are scaled down (full weight at 2+ games in the window). Dynasty mode multiplies by an
 * age factor (young breakouts are more likely to stick); Redraft mode doesn't.
 */

export interface Line {
  /** Snap share this game, percent (0-100). */
  snap: number;
  fp: number;
  /** Carries + targets (+ pass attempts ÷ 3). */
  opps: number;
}

export interface Agg {
  games: number;
  snap: number; // average snap share, %
  fpg: number;
  oppsPg: number;
  fp100: number; // fantasy points per full game of snaps
}

export function aggregate(lines: Line[], weights?: number[]): Agg {
  let w = 0, snap = 0, fp = 0, opps = 0;
  lines.forEach((l, i) => {
    const k = weights?.[i] ?? 1;
    w += k;
    snap += k * l.snap;
    fp += k * l.fp;
    opps += k * l.opps;
  });
  return {
    games: lines.length,
    snap: w ? snap / w : 0,
    fpg: w ? fp / w : 0,
    oppsPg: w ? opps / w : 0,
    fp100: snap ? (fp / snap) * 100 : 0,
  };
}

export const BREAKOUT_WEIGHTS = { snaps: 30, production: 30, volume: 20, efficiency: 10, opportunity: 10 } as const;
const SCALES = { snaps: 20, production: 7, volume: 6, efficiency: 6, opportunity: 60 } as const;

export function ageFactor(age: number | null): number {
  if (age == null) return 0.85;
  if (age <= 23) return 1;
  if (age <= 25) return 0.9;
  if (age <= 28) return 0.75;
  return 0.6;
}

export interface BreakoutScore {
  score: number;
  components: Record<keyof typeof BREAKOUT_WEIGHTS, number>; // points earned per component
  deltas: { snap: number; fpg: number; oppsPg: number; fp100: number };
  reasons: string[];
}

const pos = (x: number, scale: number) => Math.min(1, Math.max(0, x / scale));

export function breakoutScore(
  recent: Agg,
  baseline: Agg,
  opts: { freedSnaps: number; age: number | null; mode: "dynasty" | "redraft"; opportunityNames?: string[] },
): BreakoutScore {
  const deltas = {
    snap: recent.snap - baseline.snap,
    fpg: recent.fpg - baseline.fpg,
    oppsPg: recent.oppsPg - baseline.oppsPg,
    fp100: recent.fp100 - baseline.fp100,
  };
  const sample = Math.min(1, recent.games / 2);
  const components = {
    snaps: BREAKOUT_WEIGHTS.snaps * pos(deltas.snap, SCALES.snaps) * sample,
    production: BREAKOUT_WEIGHTS.production * pos(deltas.fpg, SCALES.production) * sample,
    volume: BREAKOUT_WEIGHTS.volume * pos(deltas.oppsPg, SCALES.volume) * sample,
    efficiency: BREAKOUT_WEIGHTS.efficiency * pos(deltas.fp100, SCALES.efficiency) * sample,
    opportunity: BREAKOUT_WEIGHTS.opportunity * pos(opts.freedSnaps, SCALES.opportunity),
  };
  let score = Object.values(components).reduce((a, b) => a + b, 0);
  if (opts.mode === "dynasty") score *= ageFactor(opts.age);

  const reasons: string[] = [];
  const f0 = (x: number) => x.toFixed(0);
  const f1 = (x: number) => x.toFixed(1);
  if (deltas.snap >= 8) reasons.push(`Snap share up ${f0(baseline.snap)}% → ${f0(recent.snap)}% (+${f0(deltas.snap)})`);
  if (deltas.fpg >= 2) reasons.push(`Fantasy points up ${f1(baseline.fpg)} → ${f1(recent.fpg)} per game`);
  if (deltas.oppsPg >= 2) reasons.push(`More touches and targets: ${f1(baseline.oppsPg)} → ${f1(recent.oppsPg)} per game`);
  if (deltas.fp100 >= 3) reasons.push(`More productive per snap: +${f1(deltas.fp100)} FP per full game of snaps`);
  if (opts.freedSnaps >= 30) {
    reasons.push(`~${Math.round(opts.freedSnaps)}% of snaps freed by injured ${opts.opportunityNames?.length ? opts.opportunityNames.join(", ") : "teammates"} at his position`);
  }
  if (recent.games < 2) reasons.push(`Small sample: ${recent.games} game in this window`);

  return { score: Math.round(Math.min(100, score)), components, deltas, reasons };
}
