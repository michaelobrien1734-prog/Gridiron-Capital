import type {
  SleeperDraft,
  SleeperDraftPick,
  SleeperLeague,
  SleeperBracketGame,
  SleeperLeagueUser,
  SleeperMatchup,
  SleeperTransaction,
  SleeperNbaState,
  SleeperPlayer,
  SleeperRoster,
  SleeperTradedPick,
  SleeperUser,
} from "./types";

const BASE = "https://api.sleeper.app/v1";

// Sleeper asks for < 1000 calls/minute. We cap ourselves well below that.
const MAX_CALLS_PER_MINUTE = 600;
const WINDOW_MS = 60_000;
const callTimes: number[] = [];

async function rateLimit() {
  for (;;) {
    const now = Date.now();
    while (callTimes.length && now - callTimes[0] > WINDOW_MS) callTimes.shift();
    if (callTimes.length < MAX_CALLS_PER_MINUTE) {
      callTimes.push(now);
      return;
    }
    await new Promise((r) => setTimeout(r, WINDOW_MS - (now - callTimes[0]) + 5));
  }
}

export class SleeperError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

async function get<T>(path: string, retries = 2): Promise<T> {
  await rateLimit();
  const res = await fetch(`${BASE}${path}`, { cache: "no-store" });
  if ((res.status === 429 || res.status >= 500) && retries > 0) {
    await new Promise((r) => setTimeout(r, 1000 * (3 - retries)));
    return get<T>(path, retries - 1);
  }
  if (!res.ok) throw new SleeperError(`Sleeper ${path} -> ${res.status}`, res.status);
  // Sleeper returns a literal `null` body for unknown leagues/users.
  const body = (await res.json()) as T | null;
  if (body === null) throw new SleeperError(`Sleeper ${path} -> not found`, 404);
  return body;
}

export const sleeper = {
  nbaState: () => get<SleeperNbaState>("/state/nba"),
  user: (usernameOrId: string) => get<SleeperUser>(`/user/${encodeURIComponent(usernameOrId)}`),
  userLeagues: (userId: string, season: string) =>
    get<SleeperLeague[]>(`/user/${userId}/leagues/nba/${season}`),
  league: (id: string) => get<SleeperLeague>(`/league/${id}`),
  rosters: (id: string) => get<SleeperRoster[]>(`/league/${id}/rosters`),
  users: (id: string) => get<SleeperLeagueUser[]>(`/league/${id}/users`),
  tradedPicks: (id: string) => get<SleeperTradedPick[]>(`/league/${id}/traded_picks`),
  drafts: (id: string) => get<SleeperDraft[]>(`/league/${id}/drafts`),
  draftPicks: (draftId: string) => get<SleeperDraftPick[]>(`/draft/${draftId}/picks`),
  matchups: (id: string, week: number) => get<SleeperMatchup[]>(`/league/${id}/matchups/${week}`),
  transactions: (id: string, week: number) => get<SleeperTransaction[]>(`/league/${id}/transactions/${week}`),
  winnersBracket: (id: string) => get<SleeperBracketGame[]>(`/league/${id}/winners_bracket`),
  losersBracket: (id: string) => get<SleeperBracketGame[]>(`/league/${id}/losers_bracket`),
  /** ~2.5 MB. Only call from the daily players sync, never per request. */
  allPlayers: () => get<Record<string, SleeperPlayer>>("/players/nba"),
};

export function sleeperAvatarUrl(avatar: string | null | undefined): string | null {
  if (!avatar) return null;
  if (avatar.startsWith("http")) return avatar;
  return `https://sleepercdn.com/avatars/thumbs/${avatar}`;
}
