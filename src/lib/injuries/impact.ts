/**
 * Injury impact math. Pure functions.
 *
 * Observed effect: for an injured player X on team T, compare each teammate's snap share ("min" here:
 * percent of offensive snaps) and fantasy
 * points in T's games WITHOUT X against games WITH X (this season). Only an observation — small
 * samples are labeled, and nothing here is presented as injury news.
 * Projected effect (when there are too few games without X): Sleeper's depth chart — the next man up
 * at X's depth-chart position absorbs most of X's snaps.
 */

export interface TeamGameLine {
  gameId: string;
  playerId: string; // sleeperId
  min: number;
  fp: number;
}

export interface SplitResult {
  playerId: string;
  gamesWith: number;
  gamesWithout: number;
  mpgWith: number;
  mpgWithout: number;
  fpgWith: number;
  fpgWithout: number;
  mpgDelta: number;
  fpgDelta: number;
}

/**
 * @param teamGames all game IDs the team has played
 * @param lines     box-score lines for the team's players in those games
 * @param injuredId the injured player
 * @param teammates current teammates to evaluate
 */
export function withWithoutSplits(teamGames: string[], lines: TeamGameLine[], injuredId: string, teammates: string[]): SplitResult[] {
  const played = new Set(lines.filter((l) => l.playerId === injuredId && l.min > 0).map((l) => l.gameId));
  const withGames = teamGames.filter((g) => played.has(g));
  const withoutGames = teamGames.filter((g) => !played.has(g));
  const byPlayerGame = new Map(lines.map((l) => [`${l.playerId}|${l.gameId}`, l]));

  return teammates
    .filter((t) => t !== injuredId)
    .map((t) => {
      const avg = (games: string[]) => {
        // A teammate who didn't log a line in a team game played 0 minutes (DNP) — unless he wasn't on
        // the roster yet; we only count games from his first appearance.
        let min = 0, fp = 0, n = 0;
        for (const g of games) {
          const l = byPlayerGame.get(`${t}|${g}`);
          if (!l) continue; // didn't appear: unknown (DNP or not on team) — skip rather than guess
          min += l.min;
          fp += l.fp;
          n++;
        }
        return { n, mpg: n ? min / n : 0, fpg: n ? fp / n : 0 };
      };
      const w = avg(withGames);
      const wo = avg(withoutGames);
      return {
        playerId: t,
        gamesWith: w.n,
        gamesWithout: wo.n,
        mpgWith: w.mpg,
        mpgWithout: wo.mpg,
        fpgWith: w.fpg,
        fpgWithout: wo.fpg,
        mpgDelta: wo.n && w.n ? wo.mpg - w.mpg : 0,
        fpgDelta: wo.n && w.n ? wo.fpg - w.fpg : 0,
      };
    });
}

export interface DepthEntry {
  playerId: string;
  depthPosition: string | null;
  depthOrder: number | null;
}

/**
 * Projected beneficiaries from the depth chart: the next players at the injured player's depth-chart
 * position, with a share of his snaps (first in line gets the most).
 */
export function depthChartBeneficiaries(injured: DepthEntry & { mpg: number }, roster: DepthEntry[], shares = [0.7, 0.2, 0.1]) {
  if (!injured.depthPosition) return [];
  return roster
    .filter((r) => r.playerId !== injured.playerId && r.depthPosition === injured.depthPosition && r.depthOrder != null)
    .filter((r) => injured.depthOrder == null || r.depthOrder! > injured.depthOrder)
    .sort((a, b) => a.depthOrder! - b.depthOrder!)
    .slice(0, shares.length)
    .map((r, i) => ({ playerId: r.playerId, projectedExtraMinutes: Math.round(injured.mpg * shares[i] * 10) / 10 }));
}

/** Severity used for sorting / display. */
export function severity(status: string | null): number {
  const s = (status ?? "").toLowerCase();
  if (s === "out" || s === "ir" || s === "pup" || s === "nfi" || s === "sus") return 3;
  if (s === "doubtful") return 2;
  if (s === "questionable" || s === "dtd" || s === "gtd") return 1;
  return 0;
}
