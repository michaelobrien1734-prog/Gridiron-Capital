/** Closed-form matchup odds and Monte Carlo error. Pure functions. */

/** Standard normal CDF (Abramowitz–Stegun 7.1.26 erf approximation, |error| < 1.5e-7). */
export function normCdf(x: number): number {
  const t = 1 / (1 + 0.3275911 * Math.abs(x) / Math.SQRT2);
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t) * Math.exp(-(x * x) / 2);
  return x >= 0 ? (1 + y) / 2 : (1 - y) / 2;
}

/**
 * P(A outscores B) when each score ~ Normal(mu, cv × mu), plus points already banked this week.
 */
export function winProbability(muA: number, muB: number, cvA: number, cvB = cvA, bankedA = 0, bankedB = 0): number {
  const sd = Math.sqrt((cvA * muA) ** 2 + (cvB * muB) ** 2);
  const diff = bankedA + muA - (bankedB + muB);
  if (sd === 0) return diff > 0 ? 1 : diff < 0 ? 0 : 0.5;
  return normCdf(diff / sd);
}

/** Monte Carlo standard error of a simulated probability. */
export function simError(p: number, runs: number): number {
  return Math.sqrt((p * (1 - p)) / Math.max(1, runs));
}
