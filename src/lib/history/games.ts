/**
 * League history → completed head-to-head games. Pure functions; input is imported Sleeper records.
 * Managers are identified by Sleeper user ID (owner_id); a franchise is a roster ID.
 */

export interface SeasonInfo {
  id: string; // sleeper league id
  season: string;
  status: string; // in_season | complete | ...
  playoffWeekStart: number | null;
  lastScoredWeek: number | null;
  championRosterId: number | null;
  runnerUpRosterId: number | null;
}

export interface RosterInfo {
  seasonId: string;
  rosterId: number;
  ownerId: string | null;
  ownerName: string | null;
  teamName: string | null;
  wins: number;
  losses: number;
  ties: number;
  fpts: number | null;
}

export interface MatchupRow {
  seasonId: string;
  week: number;
  rosterId: number;
  matchupId: number | null;
  points: number | null;
}

export interface BracketRow {
  seasonId: string;
  bracket: "winners" | "losers";
  round: number;
  t1: number | null;
  t2: number | null;
  winner: number | null;
  loser: number | null;
  place: number | null;
}

export type GameKind = "regular" | "playoff" | "consolation";

export interface Game {
  season: string;
  seasonId: string;
  week: number;
  kind: GameKind;
  /** owner (manager) ids; null owner = orphaned roster */
  a: string;
  b: string;
  aRoster: number;
  bRoster: number;
  aPts: number;
  bPts: number;
  /** For "titleGame": the championship final (bracket place 1). */
  titleGame: boolean;
}

/** Stable key for a manager; orphaned rosters get a per-roster key. */
export const managerKey = (r: { ownerId: string | null; rosterId: number; seasonId: string }) => r.ownerId ?? `orphan:${r.seasonId}:${r.rosterId}`;

export function buildGames(seasons: SeasonInfo[], rosters: RosterInfo[], matchups: MatchupRow[], brackets: BracketRow[]): Game[] {
  const games: Game[] = [];
  for (const s of seasons) {
    const finished = (week: number) => (s.status === "complete" ? true : week <= (s.lastScoredWeek ?? 0));
    const owner = new Map(rosters.filter((r) => r.seasonId === s.id).map((r) => [r.rosterId, managerKey(r)]));
    const rows = matchups.filter((m) => m.seasonId === s.id && m.matchupId != null && finished(m.week));
    const byKey = new Map<string, MatchupRow[]>();
    for (const m of rows) byKey.set(`${m.week}|${m.matchupId}`, [...(byKey.get(`${m.week}|${m.matchupId}`) ?? []), m]);
    const bracketOf = (week: number, x: number, y: number) => {
      if (!s.playoffWeekStart || week < s.playoffWeekStart) return null;
      const round = week - s.playoffWeekStart + 1;
      return brackets.find(
        (g) => g.seasonId === s.id && g.round === round && ((g.t1 === x && g.t2 === y) || (g.t1 === y && g.t2 === x)),
      ) ?? null;
    };
    for (const pair of byKey.values()) {
      if (pair.length !== 2) continue;
      const [x, y] = pair;
      if ((x.points ?? 0) === 0 && (y.points ?? 0) === 0) continue; // not played
      const playoffWeek = s.playoffWeekStart != null && x.week >= s.playoffWeekStart;
      const br = bracketOf(x.week, x.rosterId, y.rosterId);
      if (playoffWeek && !br) continue; // playoff-week games outside the brackets (e.g. eliminated teams) don't count
      const kind: GameKind = !playoffWeek ? "regular" : br!.bracket === "winners" ? "playoff" : "consolation";
      games.push({
        season: s.season,
        seasonId: s.id,
        week: x.week,
        kind,
        a: owner.get(x.rosterId) ?? `roster:${x.rosterId}`,
        b: owner.get(y.rosterId) ?? `roster:${y.rosterId}`,
        aRoster: x.rosterId,
        bRoster: y.rosterId,
        aPts: x.points ?? 0,
        bPts: y.points ?? 0,
        titleGame: !!br && br.bracket === "winners" && br.place === 1,
      });
    }
  }
  return games.sort((g, h) => g.season.localeCompare(h.season) || g.week - h.week);
}

/** Season-to-date win% of each manager before each week (for "upset" detection). */
export function winPctBefore(games: Game[]) {
  const record = new Map<string, { w: number; g: number }>(); // key: season|manager
  const before = new Map<Game, { a: number | null; b: number | null }>();
  const ordered = [...games].sort((g, h) => g.season.localeCompare(h.season) || g.week - h.week);
  let i = 0;
  while (i < ordered.length) {
    const { season, week } = ordered[i];
    const batch: Game[] = [];
    while (i < ordered.length && ordered[i].season === season && ordered[i].week === week) batch.push(ordered[i++]);
    for (const g of batch) {
      const ra = record.get(`${season}|${g.a}`);
      const rb = record.get(`${season}|${g.b}`);
      before.set(g, { a: ra && ra.g ? ra.w / ra.g : null, b: rb && rb.g ? rb.w / rb.g : null });
    }
    for (const g of batch) {
      if (g.kind !== "regular") continue;
      for (const [m, won] of [[g.a, g.aPts > g.bPts], [g.b, g.bPts > g.aPts]] as const) {
        const k = `${season}|${m}`;
        const r = record.get(k) ?? { w: 0, g: 0 };
        r.g++;
        if (won) r.w++;
        record.set(k, r);
      }
    }
  }
  return before;
}
