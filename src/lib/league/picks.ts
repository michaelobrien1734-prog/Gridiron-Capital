import type { SleeperTradedPick } from "@/lib/sleeper/types";

export interface PickRow {
  season: string;
  round: number;
  originalRosterId: number;
  ownerRosterId: number;
}

/**
 * First future draft season. If this league-season's rookie draft is already
 * complete (or the season is underway), the next draft is season + 1.
 */
export function firstFutureDraftSeason(
  leagueSeason: string,
  leagueStatus: string,
  drafts: { season: string; status: string }[],
): number {
  const season = Number(leagueSeason);
  const thisSeasonDraftDone = drafts.some(
    (d) => d.season === leagueSeason && d.status === "complete",
  );
  if (thisSeasonDraftDone || leagueStatus === "in_season" || leagueStatus === "complete") {
    return season + 1;
  }
  return season;
}

/**
 * Build the full pick grid: every roster owns its own pick in each round of
 * each upcoming draft, then traded_picks reassigns ownership.
 */
export function buildPickGrid(opts: {
  rosterIds: number[];
  firstSeason: number;
  numSeasons: number;
  rounds: number;
  tradedPicks: SleeperTradedPick[];
}): PickRow[] {
  const { rosterIds, firstSeason, numSeasons, rounds, tradedPicks } = opts;
  const grid = new Map<string, PickRow>();
  const key = (s: string, r: number, orig: number) => `${s}|${r}|${orig}`;

  for (let y = 0; y < numSeasons; y++) {
    const season = String(firstSeason + y);
    for (let round = 1; round <= rounds; round++) {
      for (const rid of rosterIds) {
        grid.set(key(season, round, rid), {
          season,
          round,
          originalRosterId: rid,
          ownerRosterId: rid,
        });
      }
    }
  }

  for (const t of tradedPicks) {
    if (Number(t.season) < firstSeason) continue; // already-used picks
    if (t.round > rounds) continue;
    // Traded picks beyond the window are still recorded so nothing is lost.
    grid.set(key(t.season, t.round, t.roster_id), {
      season: t.season,
      round: t.round,
      originalRosterId: t.roster_id,
      ownerRosterId: t.owner_id,
    });
  }

  return [...grid.values()].sort(
    (a, b) =>
      a.season.localeCompare(b.season) ||
      a.round - b.round ||
      a.originalRosterId - b.originalRosterId,
  );
}
