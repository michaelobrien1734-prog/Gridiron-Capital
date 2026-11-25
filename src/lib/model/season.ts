/** NBA season string for a date; seasons flip in October. Matches the Python pipeline. */
export function currentNbaSeason(today: Date = new Date()): string {
  const start = today.getMonth() >= 9 ? today.getFullYear() : today.getFullYear() - 1;
  return `${start}-${String(start + 1).slice(-2)}`;
}

export function seasonStartYear(season: string): number {
  return Number(season.slice(0, 4));
}

export function previousSeasons(season: string, n: number): string[] {
  const start = seasonStartYear(season);
  return Array.from({ length: n }, (_, i) => {
    const y = start - 1 - i;
    return `${y}-${String(y + 1).slice(-2)}`;
  });
}
