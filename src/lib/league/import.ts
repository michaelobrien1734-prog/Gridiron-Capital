import { prisma } from "@/lib/db";
import { MODEL_CONFIG } from "@/config/model";
import { sleeper, sleeperAvatarUrl } from "@/lib/sleeper/client";
import { syncSleeperPlayers } from "@/lib/sleeper/players-cache";
import type { SleeperRoster } from "@/lib/sleeper/types";
import { importHistory } from "./history";
import { buildPickGrid, firstFutureDraftSeason } from "./picks";
import { parseSlotCounts } from "./roster-slots";
import { detectScoringType } from "./scoring";

type Slot = "STARTER" | "BENCH" | "IR" | "TAXI";

/** Assign each rostered player to exactly one slot. Exported for tests. */
export function rosterPlayerSlots(r: SleeperRoster): { playerId: string; slot: Slot }[] {
  const starters = new Set((r.starters ?? []).filter((id) => id && id !== "0"));
  const reserve = new Set(r.reserve ?? []);
  const taxi = new Set(r.taxi ?? []);
  const all = new Set([...(r.players ?? []), ...starters, ...reserve, ...taxi]);
  return [...all].map((playerId) => ({
    playerId,
    slot: reserve.has(playerId)
      ? "IR"
      : taxi.has(playerId)
        ? "TAXI"
        : starters.has(playerId)
          ? "STARTER"
          : "BENCH",
  }));
}

export interface ImportResult {
  leagueId: string;
  name: string;
  rosters: number;
  players: number;
}

/**
 * Pull a league from Sleeper and replace our stored copy.
 * This (plus username lookup) is the only place the site calls Sleeper live.
 */
export async function importLeague(leagueId: string): Promise<ImportResult> {
  const league = await sleeper.league(leagueId);
  if (league.sport && league.sport !== "nba") {
    throw new Error(`League ${leagueId} is a ${league.sport} league, not NBA.`);
  }

  const [rosters, users, tradedPicks, drafts] = await Promise.all([
    sleeper.rosters(leagueId),
    sleeper.users(leagueId),
    sleeper.tradedPicks(leagueId),
    sleeper.drafts(leagueId),
  ]);

  // Transactions so far (trades are the "observed" market data).
  const currentLeg = Math.max(1, Number(league.settings.leg ?? 1));
  const transactions = (
    await Promise.all(Array.from({ length: currentLeg }, (_, i) => sleeper.transactions(leagueId, i + 1).catch(() => [])))
  ).flat();

  // Weekly matchups for the whole regular season (past results + future pairings).
  const lastRegularWeek = Math.max(1, Number(league.settings.playoff_week_start ?? 20) - 1);
  const matchupWeeks = await Promise.all(
    Array.from({ length: lastRegularWeek }, (_, i) => i + 1).map(async (week) => ({
      week,
      rows: await sleeper.matchups(leagueId, week).catch(() => []),
    })),
  );

  // Make sure every rostered player exists locally (cached, at most once a day).
  await syncSleeperPlayers();
  const rosterEntries = rosters.flatMap((r) =>
    rosterPlayerSlots(r).map((e) => ({ ...e, rosterId: r.roster_id })),
  );
  const ids = [...new Set(rosterEntries.map((e) => e.playerId))];
  const known = new Set(
    (await prisma.player.findMany({ where: { sleeperId: { in: ids } }, select: { sleeperId: true } }))
      .map((p) => p.sleeperId),
  );
  const missing = ids.filter((id) => !known.has(id));

  const slotCounts = parseSlotCounts(league);
  const firstSeason = firstFutureDraftSeason(league.season, league.status, drafts);
  const rounds = Number(league.settings.draft_rounds ?? 2);
  const picks = buildPickGrid({
    rosterIds: rosters.map((r) => r.roster_id),
    firstSeason,
    numSeasons: MODEL_CONFIG.picks.seasonsAhead,
    rounds,
    tradedPicks,
  });

  await prisma.$transaction(
    async (tx) => {
      if (missing.length) {
        // Stub players Sleeper rosters but its player list doesn't include.
        await tx.player.createMany({
          data: missing.map((id) => ({
            sleeperId: id, fullName: `Unknown player ${id}`, firstName: "", lastName: "",
            active: false, fantasyPositions: [],
          })),
          skipDuplicates: true,
        });
      }

      const data = {
        name: league.name,
        season: league.season,
        status: league.status,
        totalRosters: league.total_rosters,
        scoringType: detectScoringType(league),
        scoringSettings: league.scoring_settings ?? {},
        rosterPositions: league.roster_positions ?? [],
        slotCounts,
        settings: league.settings as object,
        previousLeagueId: league.previous_league_id,
        avatar: sleeperAvatarUrl(league.avatar),
        lastSyncedAt: new Date(),
      };
      await tx.league.upsert({ where: { id: leagueId }, create: { id: leagueId, ...data }, update: data });

      // Replace child rows wholesale; cascades clear RosterPlayer too.
      await tx.leagueUser.deleteMany({ where: { leagueId } });
      await tx.roster.deleteMany({ where: { leagueId } });
      await tx.draftPick.deleteMany({ where: { leagueId } });
      await tx.draft.deleteMany({ where: { leagueId } });
      await tx.leagueTransaction.deleteMany({ where: { leagueId } });
      await tx.leagueTransaction.createMany({
        data: transactions.map((t) => ({
          id: t.transaction_id, leagueId, week: t.leg, type: t.type, status: t.status,
          createdAt: new Date(t.created), rosterIds: t.roster_ids ?? [],
          adds: t.adds ?? {}, drops: t.drops ?? {}, draftPicks: t.draft_picks ?? [],
        })),
        skipDuplicates: true,
      });
      await tx.matchup.deleteMany({ where: { leagueId } });
      await tx.matchup.createMany({
        data: matchupWeeks.flatMap(({ week, rows }) =>
          rows.map((m) => ({ leagueId, week, rosterId: m.roster_id, matchupId: m.matchup_id ?? null, points: m.points ?? null })),
        ),
      });

      await tx.leagueUser.createMany({
        data: users.map((u) => ({
          leagueId,
          userId: u.user_id,
          displayName: u.display_name,
          teamName: u.metadata?.team_name?.trim() || null,
          avatar: sleeperAvatarUrl(u.metadata?.avatar ?? u.avatar),
          isOwner: Boolean(u.is_owner),
        })),
      });
      await tx.roster.createMany({
        data: rosters.map((r) => ({
          leagueId,
          rosterId: r.roster_id,
          ownerId: r.owner_id,
          coOwners: r.co_owners ?? [],
          wins: r.settings?.wins ?? 0,
          losses: r.settings?.losses ?? 0,
          ties: r.settings?.ties ?? 0,
          fpts:
            r.settings?.fpts != null
              ? r.settings.fpts + (r.settings.fpts_decimal ?? 0) / 100
              : null,
        })),
      });
      await tx.rosterPlayer.createMany({
        data: rosterEntries.map((e) => ({ leagueId, ...e })),
        skipDuplicates: true, // a player can't be on two rosters, but guard anyway
      });
      await tx.draftPick.createMany({ data: picks.map((p) => ({ leagueId, ...p })) });
      await tx.draft.createMany({
        data: drafts.map((d) => ({
          id: d.draft_id,
          leagueId,
          season: d.season,
          status: d.status,
          type: d.type,
          rounds: d.settings?.rounds ?? null,
          slotToRoster: d.slot_to_roster_id ?? undefined,
        })),
        skipDuplicates: true,
      });
    },
    { timeout: 30_000 },
  );

  // League history (this season + linked previous seasons) for rivalries and the Hall of Fame.
  await importHistory({ league, rosters, users, matchupWeeks }).catch((e) => console.error("History import failed", e));

  return { leagueId, name: league.name, rosters: rosters.length, players: rosterEntries.length };
}
