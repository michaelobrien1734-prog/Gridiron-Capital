/**
 * NFL season label for a date: the year the season kicks off ("2026"). The label flips on March 1
 * (the new league year), so January playoffs still belong to the season before. Matches the Python
 * pipeline.
 */
export function currentNflSeason(today: Date = new Date()): string {
  return String(today.getMonth() >= 2 ? today.getFullYear() : today.getFullYear() - 1);
}

export function seasonStartYear(season: string): number {
  return Number(season.slice(0, 4));
}

export function previousSeasons(season: string, n: number): string[] {
  const start = seasonStartYear(season);
  return Array.from({ length: n }, (_, i) => String(start - 1 - i));
}

/** Regular-season games per team (17 since 2021, 16 before). */
export const seasonGames = (season: string | number) => (Number(season) >= 2021 ? 17 : 16);

/**
 * The next rookie draft's year. NFL rookie drafts follow the NFL Draft (late April), so from
 * May on the next one is a year away.
 */
export function nextDraftSeason(today: Date = new Date()): string {
  return String(today.getMonth() >= 4 ? today.getFullYear() + 1 : today.getFullYear());
}
