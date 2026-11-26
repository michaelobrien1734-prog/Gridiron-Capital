/** Loads a league's imported history (or the demo league) for the Rivalry Tracker and Hall of Fame. */
import { prisma } from "@/lib/db";
import { demoHistory } from "./demo";
import { buildGames, managerKey, type BracketRow, type MatchupRow, type RosterInfo, type SeasonInfo } from "./games";

export interface HistoryData {
  demo: boolean;
  leagueName: string;
  seasons: SeasonInfo[];
  rosters: RosterInfo[];
  matchups: MatchupRow[];
  brackets: BracketRow[];
}

export async function loadHistory(rootLeagueId: string | null, demo: boolean): Promise<HistoryData | null> {
  if (demo) return { demo: true, leagueName: "Demo league (sample data)", ...demoHistory() };
  if (!rootLeagueId) return null;
  const seasons = await prisma.leagueSeason.findMany({ where: { rootLeagueId }, orderBy: { season: "asc" } });
  if (!seasons.length) return null;
  const ids = seasons.map((s) => s.sleeperLeagueId);
  const [rosters, matchups, brackets] = await Promise.all([
    prisma.seasonRoster.findMany({ where: { sleeperLeagueId: { in: ids } } }),
    prisma.seasonMatchup.findMany({ where: { sleeperLeagueId: { in: ids } } }),
    prisma.seasonBracket.findMany({ where: { sleeperLeagueId: { in: ids } } }),
  ]);
  return {
    demo: false,
    leagueName: seasons[seasons.length - 1].name,
    seasons: seasons.map((s) => ({
      id: s.sleeperLeagueId, season: s.season, status: s.status, playoffWeekStart: s.playoffWeekStart,
      lastScoredWeek: s.lastScoredWeek, championRosterId: s.championRosterId, runnerUpRosterId: s.runnerUpRosterId,
    })),
    rosters: rosters.map((r) => ({ ...r, seasonId: r.sleeperLeagueId })),
    matchups: matchups.map((m) => ({ ...m, seasonId: m.sleeperLeagueId })),
    brackets: brackets.map((b) => ({ ...b, seasonId: b.sleeperLeagueId, bracket: b.bracket as "winners" | "losers" })),
  };
}

export function historyGames(h: HistoryData) {
  return buildGames(h.seasons, h.rosters, h.matchups, h.brackets);
}

/** Display name for a manager key: their most recent team name, then display name. */
export function managerNames(h: HistoryData): Map<string, { name: string; team: string | null }> {
  const out = new Map<string, { name: string; team: string | null }>();
  const order = new Map(h.seasons.map((s, i) => [s.id, i]));
  for (const r of [...h.rosters].sort((x, y) => (order.get(x.seasonId) ?? 0) - (order.get(y.seasonId) ?? 0))) {
    out.set(managerKey(r), { name: r.ownerName ?? `Team ${r.rosterId}`, team: r.teamName });
  }
  return out;
}

/**
 * Sleeper logos for history keys: manager keys (Sleeper user ids) and franchise keys ("roster:N",
 * using that roster's current owner). Demo data has none (pages fall back to initials).
 */
export async function historyLogos(rootLeagueId: string | null, demo: boolean): Promise<Record<string, string | null>> {
  if (demo || !rootLeagueId) return {};
  const [users, rosters] = await Promise.all([
    prisma.leagueUser.findMany({ where: { leagueId: rootLeagueId }, select: { userId: true, avatar: true } }),
    prisma.roster.findMany({ where: { leagueId: rootLeagueId }, select: { rosterId: true, ownerId: true } }),
  ]);
  const byUser = new Map(users.map((u) => [u.userId, u.avatar]));
  const out: Record<string, string | null> = Object.fromEntries(byUser);
  for (const r of rosters) out[`roster:${r.rosterId}`] = r.ownerId ? byUser.get(r.ownerId) ?? null : null;
  return out;
}
