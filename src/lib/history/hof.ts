/**
 * Hall of Fame: all-time manager and franchise records from imported history. Pure functions.
 * Championship stats only count completed seasons with a decided title game.
 */
import { managerKey, type BracketRow, type Game, type RosterInfo, type SeasonInfo } from "./games";

export interface HofCriteria {
  title: number; // points per championship
  finals: number; // per finals appearance (incl. titles)
  playoffs: number; // per playoff appearance
  winPct: number; // × regular-season win% (0-1)
  minSeasons: number; // seasons needed to be eligible
  threshold: number; // score needed for induction
}

export const DEFAULT_CRITERIA: HofCriteria = { title: 30, finals: 12, playoffs: 5, winPct: 40, minSeasons: 3, threshold: 60 };

export interface SeasonLine {
  season: string;
  rosterId: number;
  teamName: string | null;
  wins: number;
  losses: number;
  ties: number;
  pointsFor: number;
  seed: number | null; // regular-season finish (by record, then points)
  playoffs: boolean;
  finish: "Champion" | "Runner-up" | "Playoffs" | "Missed playoffs" | "In progress";
  awards: string[];
}

export interface ManagerSummary {
  key: string;
  name: string;
  seasons: SeasonLine[];
  wins: number;
  losses: number;
  ties: number;
  winPct: number;
  pointsFor: number;
  games: number;
  titles: number;
  finals: number;
  playoffApps: number;
  playoffWins: number;
  playoffLosses: number;
  score: number;
  inducted: boolean;
}

/** Regular-season order (best first): wins, then points for. */
function seeds(rows: RosterInfo[]): Map<number, number> {
  const ordered = [...rows].sort((x, y) => y.wins - x.wins || y.ties - x.ties || (y.fpts ?? 0) - (x.fpts ?? 0));
  return new Map(ordered.map((r, i) => [r.rosterId, i + 1]));
}

export function managerSummaries(
  seasons: SeasonInfo[],
  rosters: RosterInfo[],
  brackets: BracketRow[],
  games: Game[],
  criteria: HofCriteria = DEFAULT_CRITERIA,
  by: "manager" | "franchise" = "manager",
): ManagerSummary[] {
  const keyOf = (r: RosterInfo) => (by === "manager" ? managerKey(r) : `roster:${r.rosterId}`);
  const out = new Map<string, ManagerSummary>();
  const latestName = new Map<string, string>();

  for (const s of [...seasons].sort((x, y) => x.season.localeCompare(y.season))) {
    const rs = rosters.filter((r) => r.seasonId === s.id);
    const seed = seeds(rs);
    const complete = s.status === "complete";
    const winnersTeams = new Set(brackets.filter((b) => b.seasonId === s.id && b.bracket === "winners").flatMap((b) => [b.t1, b.t2]).filter((x): x is number => x != null));
    const pfLeader = [...rs].sort((x, y) => (y.fpts ?? 0) - (x.fpts ?? 0))[0];
    const weekHigh = games.filter((g) => g.seasonId === s.id).flatMap((g) => [{ r: g.aRoster, p: g.aPts }, { r: g.bRoster, p: g.bPts }]).sort((x, y) => y.p - x.p)[0];

    for (const r of rs) {
      const key = keyOf(r);
      latestName.set(key, by === "manager" ? r.ownerName ?? r.teamName ?? key : r.teamName ?? r.ownerName ?? key);
      const m = out.get(key) ?? {
        key, name: "", seasons: [], wins: 0, losses: 0, ties: 0, winPct: 0, pointsFor: 0, games: 0, titles: 0, finals: 0,
        playoffApps: 0, playoffWins: 0, playoffLosses: 0, score: 0, inducted: false,
      };
      const champ = complete && s.championRosterId === r.rosterId;
      const runnerUp = complete && s.runnerUpRosterId === r.rosterId;
      const inPlayoffs = complete ? winnersTeams.has(r.rosterId) || champ || runnerUp : false;
      const awards: string[] = [];
      if (champ) awards.push("Champion");
      if (runnerUp) awards.push("Runner-up");
      if (complete && seed.get(r.rosterId) === 1) awards.push("Regular-season #1 seed");
      if (complete && pfLeader?.rosterId === r.rosterId) awards.push("Points leader");
      if (complete && weekHigh?.r === r.rosterId) awards.push(`Season-high week (${weekHigh.p.toFixed(1)})`);
      m.seasons.push({
        season: s.season, rosterId: r.rosterId, teamName: r.teamName, wins: r.wins, losses: r.losses, ties: r.ties,
        pointsFor: r.fpts ?? 0, seed: seed.get(r.rosterId) ?? null, playoffs: inPlayoffs,
        finish: !complete ? "In progress" : champ ? "Champion" : runnerUp ? "Runner-up" : inPlayoffs ? "Playoffs" : "Missed playoffs",
        awards,
      });
      m.wins += r.wins;
      m.losses += r.losses;
      m.ties += r.ties;
      m.pointsFor += r.fpts ?? 0;
      m.games += r.wins + r.losses + r.ties;
      if (champ) m.titles++;
      if (champ || runnerUp) m.finals++;
      if (inPlayoffs) m.playoffApps++;
      for (const b of brackets.filter((x) => x.seasonId === s.id && x.bracket === "winners")) {
        if (b.winner === r.rosterId) m.playoffWins++;
        if (b.loser === r.rosterId) m.playoffLosses++;
      }
      out.set(key, m);
    }
  }

  return [...out.values()]
    .map((m) => {
      const winPct = m.games ? (m.wins + m.ties / 2) / m.games : 0;
      const score = m.titles * criteria.title + m.finals * criteria.finals + m.playoffApps * criteria.playoffs + winPct * criteria.winPct;
      return {
        ...m,
        name: latestName.get(m.key) ?? m.key,
        winPct,
        score: Math.round(score * 10) / 10,
        inducted: m.seasons.filter((x) => x.finish !== "In progress").length >= criteria.minSeasons && score >= criteria.threshold,
      };
    })
    .sort((x, y) => y.score - x.score || y.winPct - x.winPct);
}

export interface RecordEntry {
  label: string;
  value: string;
  who: string;
  when: string;
  /** Manager keys of the record holder(s), for logos. */
  keys: string[];
}

/** All-time league records from completed games. `name` maps a manager key to a display name. */
export function recordBook(games: Game[], name: (key: string) => string): RecordEntry[] {
  if (!games.length) return [];
  const lines = games.flatMap((g) => [
    { who: g.a, pts: g.aPts, opp: g.b, oppPts: g.bPts, g },
    { who: g.b, pts: g.bPts, opp: g.a, oppPts: g.aPts, g },
  ]);
  const when = (g: Game) => `${g.season} wk ${g.week}${g.kind === "playoff" ? " (playoffs)" : ""}`;
  const hi = [...lines].sort((x, y) => y.pts - x.pts)[0];
  const lo = [...lines].sort((x, y) => x.pts - y.pts)[0];
  const blow = [...lines].sort((x, y) => (y.pts - y.oppPts) - (x.pts - x.oppPts))[0];
  const close = [...games].sort((x, y) => Math.abs(x.aPts - x.bPts) - Math.abs(y.aPts - y.bPts))[0];
  const comb = [...games].sort((x, y) => y.aPts + y.bPts - (x.aPts + x.bPts))[0];

  // Longest winning streak (regular season + playoffs, in order).
  const byManager = new Map<string, { won: boolean; g: Game }[]>();
  for (const l of lines) byManager.set(l.who, [...(byManager.get(l.who) ?? []), { won: l.pts > l.oppPts, g: l.g }]);
  let best = { who: "", len: 0, end: games[0] };
  for (const [who, list] of byManager) {
    let run = 0;
    for (const x of list.sort((p, q) => p.g.season.localeCompare(q.g.season) || p.g.week - q.g.week)) {
      run = x.won ? run + 1 : 0;
      if (run > best.len) best = { who, len: run, end: x.g };
    }
  }

  return [
    { label: "Highest score", value: hi.pts.toFixed(1), who: name(hi.who), when: `${when(hi.g)} vs ${name(hi.opp)}`, keys: [hi.who] },
    { label: "Lowest score", value: lo.pts.toFixed(1), who: name(lo.who), when: `${when(lo.g)} vs ${name(lo.opp)}`, keys: [lo.who] },
    { label: "Biggest blowout", value: `+${(blow.pts - blow.oppPts).toFixed(1)}`, who: name(blow.who), when: `${when(blow.g)} vs ${name(blow.opp)}`, keys: [blow.who] },
    { label: "Closest game", value: Math.abs(close.aPts - close.bPts).toFixed(1), who: `${name(close.a)} vs ${name(close.b)}`, when: when(close), keys: [close.a, close.b] },
    { label: "Most combined points", value: (comb.aPts + comb.bPts).toFixed(1), who: `${name(comb.a)} vs ${name(comb.b)}`, when: when(comb), keys: [comb.a, comb.b] },
    { label: "Longest win streak", value: `${best.len} games`, who: name(best.who), when: `through ${when(best.end)}`, keys: [best.who] },
  ];
}
