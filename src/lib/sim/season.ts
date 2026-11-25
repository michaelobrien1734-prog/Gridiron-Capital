/**
 * Monte Carlo season simulator. Pure functions (seeded, reproducible).
 *
 * Each remaining matchup: both teams' weekly points ~ Normal(projected, cv × projected); higher wins.
 * Standings: wins, then ties, then points for. Playoffs: top `playoffTeams` seeds, single elimination,
 * top seeds get byes to fill the bracket to a power of two (Sleeper's format), one week per round.
 */

export interface SimTeam {
  rosterId: number;
  wins: number;
  losses: number;
  ties: number;
  pointsFor: number;
}

export interface SimGame {
  week: number;
  a: number; // rosterId
  b: number;
}

export interface SimInput {
  teams: SimTeam[];
  games: SimGame[]; // remaining regular-season games
  /** Projected points for a team in a week (regular season and playoff weeks). */
  mu: (rosterId: number, week: number) => number;
  /** Already-scored points this week (for a week in progress), added to the simulated remainder. */
  banked?: (rosterId: number, week: number) => number;
  /** Week-to-week coefficient of variation of a team's score. */
  cv: number | ((rosterId: number, week: number) => number);
  playoffTeams: number;
  playoffWeeks: number[];
  n: number;
  seed?: number;
}

export interface TeamResult {
  rosterId: number;
  /** finish[k] = P(final regular-season standing = k+1) */
  finish: number[];
  expectedWins: number;
  expectedRank: number;
  playoffOdds: number;
  byeOdds: number;
  finalsOdds: number;
  champOdds: number;
}

export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function normal(rand: () => number) {
  let u = 0;
  while (u === 0) u = rand();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rand());
}

/** Standings order (best first): wins, ties, points for. */
export function rankTeams(teams: { rosterId: number; wins: number; ties: number; pointsFor: number }[]): number[] {
  return [...teams].sort((x, y) => y.wins - x.wins || y.ties - x.ties || y.pointsFor - x.pointsFor).map((t) => t.rosterId);
}

/** Seeds in bracket order with byes for top seeds; returns the champion and finalists. */
export function playBracket(seeds: number[], weeks: number[], score: (rosterId: number, week: number) => number) {
  const size = 2 ** Math.ceil(Math.log2(Math.max(2, seeds.length)));
  // Standard bracket pairing 1 v size, 2 v size-1, ... ; missing seeds are byes.
  let round: (number | null)[] = [];
  const order = (n: number): number[] => (n === 1 ? [1] : order(n / 2).flatMap((s) => [s, n + 1 - s]));
  for (const s of order(size)) round.push(seeds[s - 1] ?? null);
  let finalists: number[] = [];
  for (let r = 0; round.length > 1; r++) {
    const week = weeks[r] ?? weeks[weeks.length - 1];
    if (round.length === 2) finalists = round.filter((x): x is number => x != null);
    const next: (number | null)[] = [];
    for (let i = 0; i < round.length; i += 2) {
      const a = round[i];
      const b = round[i + 1];
      if (a == null || b == null) next.push(a ?? b);
      else next.push(score(a, week) >= score(b, week) ? a : b);
    }
    round = next;
  }
  return { champion: round[0], finalists };
}

export function simulateSeason(input: SimInput): TeamResult[] {
  const rand = mulberry32(input.seed ?? 20261119);
  const ids = input.teams.map((t) => t.rosterId);
  const n = ids.length;
  const finish = new Map(ids.map((id) => [id, new Array(n).fill(0)]));
  const wins = new Map(ids.map((id) => [id, 0]));
  const rankSum = new Map(ids.map((id) => [id, 0]));
  const playoff = new Map(ids.map((id) => [id, 0]));
  const bye = new Map(ids.map((id) => [id, 0]));
  const finals = new Map(ids.map((id) => [id, 0]));
  const champ = new Map(ids.map((id) => [id, 0]));
  const byes = 2 ** Math.ceil(Math.log2(Math.max(2, input.playoffTeams))) - input.playoffTeams;
  const cv = (id: number, w: number) => (typeof input.cv === "function" ? input.cv(id, w) : input.cv);
  const draw = (id: number, w: number) => {
    const mu = input.mu(id, w);
    return (input.banked?.(id, w) ?? 0) + Math.max(0, mu + normal(rand) * cv(id, w) * mu);
  };

  for (let it = 0; it < input.n; it++) {
    const st = new Map(input.teams.map((t) => [t.rosterId, { ...t }]));
    for (const g of input.games) {
      const pa = draw(g.a, g.week);
      const pb = draw(g.b, g.week);
      const A = st.get(g.a)!;
      const B = st.get(g.b)!;
      A.pointsFor += pa;
      B.pointsFor += pb;
      if (pa > pb) { A.wins++; B.losses++; } else if (pb > pa) { B.wins++; A.losses++; } else { A.ties++; B.ties++; }
    }
    const order = rankTeams([...st.values()]);
    order.forEach((id, k) => {
      finish.get(id)![k]++;
      rankSum.set(id, rankSum.get(id)! + k + 1);
      wins.set(id, wins.get(id)! + st.get(id)!.wins);
    });
    const seeds = order.slice(0, input.playoffTeams);
    seeds.forEach((id, k) => {
      playoff.set(id, playoff.get(id)! + 1);
      if (k < byes) bye.set(id, bye.get(id)! + 1);
    });
    if (input.playoffWeeks.length && seeds.length >= 2) {
      const { champion, finalists } = playBracket(seeds, input.playoffWeeks, draw);
      for (const f of finalists) finals.set(f, finals.get(f)! + 1);
      if (champion != null) champ.set(champion, champ.get(champion)! + 1);
    }
  }

  return ids.map((id) => ({
    rosterId: id,
    finish: finish.get(id)!.map((c) => c / input.n),
    expectedWins: wins.get(id)! / input.n,
    expectedRank: rankSum.get(id)! / input.n,
    playoffOdds: playoff.get(id)! / input.n,
    byeOdds: bye.get(id)! / input.n,
    finalsOdds: finals.get(id)! / input.n,
    champOdds: champ.get(id)! / input.n,
  }));
}

/** Draft slot distribution from finish distribution: reverse standings (last place picks first). */
export function draftSlotDistribution(finish: number[]): number[] {
  return [...finish].reverse();
}
