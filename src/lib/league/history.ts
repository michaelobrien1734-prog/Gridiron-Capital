/**
 * League history import: the current season plus every previous season Sleeper links to
 * (league.previous_league_id). Past seasons are fetched once (they don't change).
 */
import { prisma } from "@/lib/db";
import { sleeper } from "@/lib/sleeper/client";
import type { SleeperBracketGame, SleeperLeague, SleeperLeagueUser, SleeperMatchup, SleeperRoster } from "@/lib/sleeper/types";

const MAX_SEASONS = 10;

interface SeasonData {
  league: SleeperLeague;
  rosters: SleeperRoster[];
  users: SleeperLeagueUser[];
  matchupWeeks: { week: number; rows: SleeperMatchup[] }[];
}

async function fetchSeason(leagueId: string): Promise<SeasonData> {
  const league = await sleeper.league(leagueId);
  const [rosters, users] = await Promise.all([sleeper.rosters(leagueId), sleeper.users(leagueId)]);
  const s = league.settings as Record<string, unknown>;
  const playoffStart = Number(s.playoff_week_start ?? 20);
  const rounds = Math.ceil(Math.log2(Math.max(2, Number(s.playoff_teams ?? 4))));
  const lastWeek = playoffStart + rounds - 1;
  const matchupWeeks = await Promise.all(
    Array.from({ length: lastWeek }, (_, i) => i + 1).map(async (week) => ({ week, rows: await sleeper.matchups(leagueId, week).catch(() => []) })),
  );
  return { league, rosters, users, matchupWeeks };
}

async function saveSeason(rootLeagueId: string, d: SeasonData, brackets: { winners: SleeperBracketGame[]; losers: SleeperBracketGame[] }) {
  const id = d.league.league_id;
  const s = d.league.settings as Record<string, unknown>;
  const userBy = new Map(d.users.map((u) => [u.user_id, u]));
  const title = brackets.winners.find((g) => g.p === 1);
  await prisma.$transaction([
    prisma.seasonRoster.deleteMany({ where: { sleeperLeagueId: id } }),
    prisma.seasonMatchup.deleteMany({ where: { sleeperLeagueId: id } }),
    prisma.seasonBracket.deleteMany({ where: { sleeperLeagueId: id } }),
    prisma.leagueSeason.upsert({
      where: { sleeperLeagueId: id },
      create: {
        sleeperLeagueId: id, rootLeagueId, season: d.league.season, name: d.league.name, status: d.league.status,
        playoffWeekStart: Number(s.playoff_week_start ?? 0) || null, playoffTeams: Number(s.playoff_teams ?? 0) || null,
        lastScoredWeek: Number(s.last_scored_leg ?? 0) || null, championRosterId: title?.w ?? null, runnerUpRosterId: title?.l ?? null,
      },
      update: {
        rootLeagueId, name: d.league.name, status: d.league.status, lastScoredWeek: Number(s.last_scored_leg ?? 0) || null,
        championRosterId: title?.w ?? null, runnerUpRosterId: title?.l ?? null,
      },
    }),
    prisma.seasonRoster.createMany({
      data: d.rosters.map((r) => {
        const u = r.owner_id ? userBy.get(r.owner_id) : undefined;
        return {
          sleeperLeagueId: id, rosterId: r.roster_id, ownerId: r.owner_id, ownerName: u?.display_name ?? null,
          teamName: u?.metadata?.team_name?.trim() || null, wins: r.settings?.wins ?? 0, losses: r.settings?.losses ?? 0,
          ties: r.settings?.ties ?? 0, fpts: r.settings?.fpts != null ? r.settings.fpts + (r.settings.fpts_decimal ?? 0) / 100 : null,
        };
      }),
    }),
    prisma.seasonMatchup.createMany({
      data: d.matchupWeeks.flatMap(({ week, rows }) =>
        rows.map((m) => ({ sleeperLeagueId: id, week, rosterId: m.roster_id, matchupId: m.matchup_id ?? null, points: m.points ?? null })),
      ),
    }),
    prisma.seasonBracket.createMany({
      data: (["winners", "losers"] as const).flatMap((b) =>
        brackets[b].map((g) => ({
          sleeperLeagueId: id, bracket: b, round: g.r, match: g.m, t1: g.t1 ?? null, t2: g.t2 ?? null,
          winner: g.w ?? null, loser: g.l ?? null, place: g.p ?? null,
        })),
      ),
      skipDuplicates: true,
    }),
  ]);
}

/**
 * Save the current season (from data the main import already fetched) and walk back through
 * previous seasons. Completed past seasons already stored are skipped.
 */
export async function importHistory(current: SeasonData): Promise<number> {
  const rootLeagueId = current.league.league_id;
  const brackets = async (id: string) => ({
    winners: await sleeper.winnersBracket(id).catch(() => []),
    losers: await sleeper.losersBracket(id).catch(() => []),
  });
  await saveSeason(rootLeagueId, current, await brackets(rootLeagueId));
  let seasons = 1;
  let prev = current.league.previous_league_id;
  while (prev && prev !== "0" && seasons < MAX_SEASONS) {
    const known = await prisma.leagueSeason.findUnique({ where: { sleeperLeagueId: prev } });
    if (known && known.status === "complete") {
      // Already stored; just re-link it to this root and keep walking.
      if (known.rootLeagueId !== rootLeagueId) await prisma.leagueSeason.update({ where: { sleeperLeagueId: prev }, data: { rootLeagueId } });
      const l = await sleeper.league(prev).catch(() => null);
      prev = l?.previous_league_id ?? null;
    } else {
      const d = await fetchSeason(prev);
      await saveSeason(rootLeagueId, d, await brackets(prev));
      prev = d.league.previous_league_id;
    }
    seasons++;
  }
  return seasons;
}
