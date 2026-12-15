/**
 * Dynasty Stock Market math. Pure functions.
 *
 * Stock price = dynasty value / 100 → 0-100 (the best player = 100). Changes are explained by
 * comparing two snapshots' projections: per-snap production, snap share (role), availability
 * (health) and the long-term (Y3-Y5) outlook. Buy-low / sell-high are MODEL signals, not market data.
 */

export interface SnapPoint {
  date: string; // YYYY-MM-DD
  value: number; // dynasty value 0-10,000
  rate100: number; // Y1 fantasy points per full game of snaps
  snap: number; // Y1 snap share, %
  availability: number; // Y1 games share
  longTerm: number; // mean projected FP/G Y3-Y5
  reconstructed: boolean;
}

export const price = (value: number) => Math.round(value) / 100;

export interface Driver {
  key: "production" | "opportunity" | "health" | "outlook";
  label: string;
  pct: number; // signed % change of the underlying factor
  text: string;
}

const pctChange = (a: number, b: number) => (a > 0 ? (b - a) / a : 0);

/** Why did the value move between two snapshots? Largest factor moves first. */
export function explainChange(prev: SnapPoint, cur: SnapPoint): Driver[] {
  const f1 = (x: number) => x.toFixed(1);
  const drivers: Driver[] = [
    {
      key: "production",
      label: "Performance",
      pct: pctChange(prev.rate100, cur.rate100),
      text: `Per-snap production ${f1(prev.rate100)} → ${f1(cur.rate100)} FP per full game`,
    },
    {
      key: "opportunity",
      label: "Opportunity",
      pct: pctChange(prev.snap, cur.snap),
      text: `Role ${Math.round(prev.snap)}% → ${Math.round(cur.snap)}% of snaps`,
    },
    {
      key: "health",
      label: "Injury / availability",
      pct: pctChange(prev.availability, cur.availability),
      text: `Expected games played ${Math.round(prev.availability * 100)}% → ${Math.round(cur.availability * 100)}%`,
    },
    {
      key: "outlook",
      label: "Long-term outlook (age curve & comps)",
      pct: pctChange(prev.longTerm, cur.longTerm),
      text: `Years 3–5 projection ${f1(prev.longTerm)} → ${f1(cur.longTerm)} FP/G`,
    },
  ];
  // Explain a rise with factors that rose (and a fall with factors that fell) before any that pushed
  // the other way; within each group, the largest change first.
  const dir = Math.sign(cur.value - prev.value);
  const agrees = (d: Driver) => (dir === 0 || Math.sign(d.pct) === dir ? 0 : 1);
  return drivers
    .filter((d) => Math.abs(d.pct) >= 0.02)
    .sort((a, b) => agrees(a) - agrees(b) || Math.abs(b.pct) - Math.abs(a.pct));
}

export type Signal = { kind: "buy-low" | "sell-high"; reason: string } | null;

/** Below this starting value a move is mostly the model learning about a new player, not a trend. */
export const SIGNAL_MIN_START_VALUE = 1000;

/**
 * Buy low: value fell ≥ 10% but the per-snap production is intact — the dip came from health or a
 * temporary role change. Sell high: value rose ≥ 15% mainly on a snap-share/role spike or a production
 * spike that is unusually large, or the player is 29+ (the rise is unlikely to hold in dynasty).
 */
export function signal(prev: SnapPoint, cur: SnapPoint, age: number | null): Signal {
  if (prev.value < SIGNAL_MIN_START_VALUE) return null;
  const change = pctChange(prev.value, cur.value);
  const rate = pctChange(prev.rate100, cur.rate100);
  const mins = pctChange(prev.snap, cur.snap);
  const health = pctChange(prev.availability, cur.availability);
  if (change <= -0.1 && rate >= -0.03) {
    const why = health <= -0.05 ? "an injury / availability dip" : mins <= -0.05 ? "a smaller role" : "short-term factors";
    return { kind: "buy-low", reason: `Value down ${Math.round(-change * 100)}% on ${why} while per-snap production held up.` };
  }
  if (change >= 0.15) {
    if (age != null && age >= 29) return { kind: "sell-high", reason: `Up ${Math.round(change * 100)}% at age ${age}: sell before the age curve catches up.` };
    if (mins >= 0.2 && rate < 0.05) return { kind: "sell-high", reason: `Up ${Math.round(change * 100)}% on a snap-share spike, not better play: the role may not last.` };
    if (rate >= 0.2) return { kind: "sell-high", reason: `Up ${Math.round(change * 100)}% on a per-snap production spike (+${Math.round(rate * 100)}%): likely to cool off.` };
  }
  return null;
}

/** Point at or before a date (series sorted by date ascending). */
export function pointAtOrBefore(series: SnapPoint[], date: string): SnapPoint | undefined {
  let found: SnapPoint | undefined;
  for (const p of series) {
    if (p.date <= date) found = p;
    else break;
  }
  return found;
}
