/**
 * Breakout score (0-100). Pure functions; every component is reported so the score is explainable.
 *
 *   Minutes      35 pts  — minutes per game up vs baseline (full credit at +8 min)
 *   Production   30 pts  — fantasy points per game up (full credit at +8 FP/G)
 *   Usage        15 pts  — usage proxy (FGA + 0.44·FTA + TOV per 36 min) up (full credit at +4)
 *   Efficiency   10 pts  — fantasy points per 36 up (full credit at +6)
 *   Opportunity  10 pts  — minutes freed by injured teammates at his primary position (full at 30)
 *
 * Small samples are scaled down (full weight at 3+ games in the window). Dynasty mode multiplies by an
 * age factor (young breakouts are more likely to stick); Redraft mode doesn't.
 */

export interface Line {
  min: number;
  fp: number;
  fga: number;
  fta: number;
  tov: number;
}

export interface Agg {
  games: number;
  mpg: number;
  fpg: number;
  usage36: number;
  fp36: number;
}

export function aggregate(lines: Line[], weights?: number[]): Agg {
  let w = 0, min = 0, fp = 0, use = 0;
  lines.forEach((l, i) => {
    const k = weights?.[i] ?? 1;
    w += k;
    min += k * l.min;
    fp += k * l.fp;
    use += k * (l.fga + 0.44 * l.fta + l.tov);
  });
  return {
    games: lines.length,
    mpg: w ? min / w : 0,
    fpg: w ? fp / w : 0,
    usage36: min ? (use / min) * 36 : 0,
    fp36: min ? (fp / min) * 36 : 0,
  };
}

export const BREAKOUT_WEIGHTS = { minutes: 35, production: 30, usage: 15, efficiency: 10, opportunity: 10 } as const;
const SCALES = { minutes: 8, production: 8, usage: 4, efficiency: 6, opportunity: 30 } as const;

export function ageFactor(age: number | null): number {
  if (age == null) return 0.85;
  if (age <= 23) return 1;
  if (age <= 26) return 0.9;
  if (age <= 29) return 0.75;
  return 0.6;
}

export interface BreakoutScore {
  score: number;
  components: Record<keyof typeof BREAKOUT_WEIGHTS, number>; // points earned per component
  deltas: { mpg: number; fpg: number; usage36: number; fp36: number };
  reasons: string[];
}

const pos = (x: number, scale: number) => Math.min(1, Math.max(0, x / scale));

export function breakoutScore(
  recent: Agg,
  baseline: Agg,
  opts: { freedMinutes: number; age: number | null; mode: "dynasty" | "redraft"; opportunityNames?: string[] },
): BreakoutScore {
  const deltas = {
    mpg: recent.mpg - baseline.mpg,
    fpg: recent.fpg - baseline.fpg,
    usage36: recent.usage36 - baseline.usage36,
    fp36: recent.fp36 - baseline.fp36,
  };
  const sample = Math.min(1, recent.games / 3);
  const components = {
    minutes: BREAKOUT_WEIGHTS.minutes * pos(deltas.mpg, SCALES.minutes) * sample,
    production: BREAKOUT_WEIGHTS.production * pos(deltas.fpg, SCALES.production) * sample,
    usage: BREAKOUT_WEIGHTS.usage * pos(deltas.usage36, SCALES.usage) * sample,
    efficiency: BREAKOUT_WEIGHTS.efficiency * pos(deltas.fp36, SCALES.efficiency) * sample,
    opportunity: BREAKOUT_WEIGHTS.opportunity * pos(opts.freedMinutes, SCALES.opportunity),
  };
  let score = Object.values(components).reduce((a, b) => a + b, 0);
  if (opts.mode === "dynasty") score *= ageFactor(opts.age);

  const reasons: string[] = [];
  const f1 = (x: number) => x.toFixed(1);
  if (deltas.mpg >= 2) reasons.push(`Minutes up ${f1(baseline.mpg)} → ${f1(recent.mpg)} (+${f1(deltas.mpg)})`);
  if (deltas.fpg >= 2) reasons.push(`Fantasy points up ${f1(baseline.fpg)} → ${f1(recent.fpg)} per game`);
  if (deltas.usage36 >= 1.5) reasons.push(`Bigger offensive role: usage proxy +${f1(deltas.usage36)} per 36`);
  if (deltas.fp36 >= 3) reasons.push(`More productive per minute: +${f1(deltas.fp36)} FP/36`);
  if (opts.freedMinutes >= 10) {
    reasons.push(`~${Math.round(opts.freedMinutes)} min/game freed by injured ${opts.opportunityNames?.length ? opts.opportunityNames.join(", ") : "teammates"} at his position`);
  }
  if (recent.games < 3) reasons.push(`Small sample: ${recent.games} game${recent.games === 1 ? "" : "s"} in this window`);

  return { score: Math.round(Math.min(100, score)), components, deltas, reasons };
}
