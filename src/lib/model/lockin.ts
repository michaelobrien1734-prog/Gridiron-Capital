/**
 * Sleeper Lock-In mode math. Pure functions.
 *
 * In Lock-In, only ONE game per player per week counts: after each game the manager may lock it in
 * (before the next game starts); otherwise the last game of the week counts. Optimal play is a
 * classic optimal-stopping problem: with k games left, lock the current score if it beats the
 * expected value of continuing. Value with n games:
 *   V(1) = E[X]          (the last game counts no matter what)
 *   V(k) = E[max(X, V(k-1))]
 * We use each player's own game-score distribution (scores relative to his average), so
 * boom-or-bust players gain more from Lock-In than steady ones.
 */

export type GameFormat = "standard" | "lockin";

/** Sleeper league settings.game_mode: 1 = Lock-In (inferred from weekly scores; 0/absent = standard). */
export function leagueFormat(settings: Record<string, unknown> | null | undefined): GameFormat {
  return Number(settings?.game_mode ?? 0) === 1 ? "lockin" : "standard";
}

/** Optimal-stopping value with `games` chances, for scores expressed relative to the mean (mean ≈ 1). */
export function lockInMultiplier(relScores: number[], games: number): number {
  if (!relScores.length || games <= 0) return 0;
  const mean = relScores.reduce((a, b) => a + b, 0) / relScores.length;
  const values = [mean]; // V(1)
  const maxK = Math.max(1, Math.ceil(games));
  for (let k = 2; k <= maxK; k++) {
    const prev = values[k - 2];
    values.push(relScores.reduce((s, x) => s + Math.max(x, prev), 0) / relScores.length);
  }
  if (Number.isInteger(games)) return values[games - 1];
  // fractional games per week: interpolate between floor and ceil
  const lo = Math.max(1, Math.floor(games));
  const hi = Math.ceil(games);
  const t = games - lo;
  return values[lo - 1] * (1 - t) + values[hi - 1] * t;
}

/** Multipliers for 1..maxGames games in a week (used for a specific week's schedule). */
export function lockInCurve(relScores: number[], maxGames = 5): number[] {
  return Array.from({ length: maxGames }, (_, i) => lockInMultiplier(relScores, i + 1));
}

/**
 * Shrink a player's multiplier toward the league-typical value when his sample is small
 * (a few games can make anyone look boom-or-bust).
 */
export function shrinkMultiplier(own: number, typical: number, games: number, priorGames: number): number {
  return (games * own + priorGames * typical) / (games + priorGames);
}

/**
 * Chance a player plays at least one game in a week, from his per-game availability share.
 * Injuries are correlated across a week, so the effective number of independent chances (k) is
 * smaller than the number of games; k is calibrated from real weeks in the data.
 */
export function weeklyAvailability(gameShare: number, k: number): number {
  const p = Math.min(1, Math.max(0, gameShare));
  return 1 - Math.pow(1 - p, k);
}

/** Find k so the model's mean weekly availability matches the observed mean (bisection). */
export function calibrateWeeklyK(pairs: { gameShare: number; weekShare: number }[]): number {
  if (!pairs.length) return 2;
  const target = pairs.reduce((s, p) => s + p.weekShare, 0) / pairs.length;
  let lo = 1;
  let hi = 4;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    const m = pairs.reduce((s, p) => s + weeklyAvailability(p.gameShare, mid), 0) / pairs.length;
    if (m < target) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}
