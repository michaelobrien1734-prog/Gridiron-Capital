import { providerOf } from "@/lib/league/ids";
import { prisma } from "@/lib/db";
import { ageFrom } from "@/lib/format";
import { getModelConfig } from "@/lib/model/config";
import { nextDraftSeason } from "@/lib/model/season";
import { pickCurves, resolveProfile, valueMap } from "@/lib/values/queries";
import { draftSlotDistribution } from "@/lib/sim/season";
import { simulateLeague } from "@/lib/sim/league";
import { buildOutlook, type OutlookPlayer, type TeamOutlook, type ValuedPick } from "./outlook";
import type { SlotCounts } from "./roster-slots";

export interface TeamPlayer {
  sleeperId: string;
  gsisId: string | null;
  name: string;
  team: string | null;
  position: string; // primary
  positions: string[];
  age: number | null;
  injuryStatus: string | null;
  slot: "STARTER" | "BENCH" | "IR" | "TAXI";
  value: number | null; // dynasty value (null = outside the ranked pool)
  redraftValue: number | null;
  rank: number | null;
  posRank: number | null;
}

export interface LeagueTeam {
  rosterId: number;
  teamName: string;
  ownerName: string;
  avatar: string | null;
  record: string;
  totalValue: number; // players + picks (raw sum)
  playerValue: number;
  pickValue: number;
  players: TeamPlayer[];
  picks: ValuedPick[];
  outlook: TeamOutlook;
}

export interface TradeMove {
  /** "p:<sleeperId>" or "k:<season>:<round>:<originalRosterId>" */
  assetId: string;
  toRosterId: number;
}

/**
 * Everything the league and team pages need, read from our DB only.
 * `moves` applies a hypothetical trade first (for before/after power rankings).
 */
export async function getLeagueView(leagueId: string, moves: TradeMove[] = []) {
  const league = await prisma.league.findUnique({
    where: { id: leagueId },
    include: {
      users: true,
      picks: true,
      rosters: { orderBy: { rosterId: "asc" }, include: { players: { include: { player: true } } } },
    },
  });
  if (!league) return null;

  // Apply hypothetical trade moves.
  if (moves.length) {
    const moved = new Map(moves.map((m) => [m.assetId, m.toRosterId]));
    const movedPlayers = league.rosters.flatMap((r) => r.players).filter((rp) => moved.has(`p:${rp.playerId}`));
    for (const r of league.rosters) r.players = r.players.filter((rp) => !moved.has(`p:${rp.playerId}`));
    for (const rp of movedPlayers) {
      const to = league.rosters.find((r) => r.rosterId === moved.get(`p:${rp.playerId}`));
      to?.players.push({ ...rp, rosterId: to.rosterId, slot: "BENCH" });
    }
    for (const p of league.picks) {
      const to = moved.get(`k:${p.season}:${p.round}:${p.originalRosterId}`);
      if (to != null) p.ownerRosterId = to;
    }
  }

  const cfg = await getModelConfig();
  const profile = await resolveProfile(leagueId);
  const [values, curves] = await Promise.all([valueMap(profile), pickCurves(profile)]);

  const userById = new Map(league.users.map((u) => [u.userId, u]));
  const nameOf = (rosterId: number, ownerId: string | null) => {
    const u = ownerId ? userById.get(ownerId) : undefined;
    return u?.teamName || u?.displayName || `Team ${rosterId}`;
  };
  const nameByRoster = new Map(league.rosters.map((r) => [r.rosterId, nameOf(r.rosterId, r.ownerId)]));

  const teamPlayers = new Map(
    league.rosters.map((r) => [
      r.rosterId,
      r.players.map((rp) => {
        const v = values.get(rp.playerId);
        return {
          rp,
          v,
          outlook: {
            sleeperId: rp.playerId,
            name: rp.player.fullName,
            age: ageFrom(rp.player.birthDate),
            position: v?.position ?? rp.player.position ?? "WR",
            eligible: rp.player.fantasyPositions,
            dynastyValue: v?.dynastyValue ?? 0,
            redraftValue: v?.redraftValue ?? 0,
            yearValues: v?.yearValues ?? [0, 0, 0, 0, 0],
            y1Fpg: v?.mid[0] ?? 0,
            y1Availability: v?.availability[0] ?? 1,
          } satisfies OutlookPlayer,
        };
      }),
    ]),
  );

  // How far through the fantasy regular season are we (for next-draft slot certainty)?
  const s = league.settings as { playoff_week_start?: number; start_week?: number };
  const regWeeks = Math.max(1, (s.playoff_week_start ?? 15) - (s.start_week ?? 1));
  const played = Math.max(0, ...league.rosters.map((r) => r.wins + r.losses + r.ties));

  // Next draft's order from the season simulation (reverse final standings); cached for 10 minutes.
  const sim = await simulateLeague(leagueId).catch(() => null);
  const nextDraftDist = sim ? new Map(sim.results.map((r) => [r.rosterId, draftSlotDistribution(r.finish)])) : undefined;

  const outlooks = buildOutlook({
    nextDraftDist,
    teams: league.rosters.map((r) => ({
      rosterId: r.rosterId, wins: r.wins, losses: r.losses, ties: r.ties, fpts: r.fpts ?? 0,
      players: teamPlayers.get(r.rosterId)!.map((x) => x.outlook),
    })),
    picks: league.picks,
    slotCounts: league.slotCounts as SlotCounts,
    pickCurves: curves,
    // "Next draft" = the upcoming rookie draft (offset 1 from this).
    currentSeasonStartYear: Number(nextDraftSeason()) - 1,
    seasonProgress: played / regWeeks,
    cfg,
  });
  const outlookBy = new Map(outlooks.map((o) => [o.rosterId, o]));

  const teams: LeagueTeam[] = league.rosters.map((r) => {
    const owner = r.ownerId ? userById.get(r.ownerId) : undefined;
    const o = outlookBy.get(r.rosterId)!;
    return {
      rosterId: r.rosterId,
      teamName: nameByRoster.get(r.rosterId)!,
      ownerName: owner?.displayName ?? "Orphaned",
      avatar: owner?.avatar ?? null,
      record: `${r.wins}-${r.losses}${r.ties ? `-${r.ties}` : ""}`,
      playerValue: o.playerValue,
      pickValue: o.picks,
      totalValue: o.playerValue + o.picks,
      outlook: o,
      picks: o.valuedPicks.map((p) => ({ ...p })),
      players: teamPlayers
        .get(r.rosterId)!
        .map(({ rp, v, outlook }) => ({
          sleeperId: rp.playerId,
          gsisId: rp.player.gsisId,
          name: rp.player.fullName,
          team: rp.player.team,
          position: outlook.position,
          positions: rp.player.fantasyPositions,
          age: outlook.age,
          injuryStatus: rp.player.injuryStatus,
          slot: rp.slot,
          value: v?.dynastyValue ?? null,
          redraftValue: v?.redraftValue ?? null,
          rank: v?.overallRank ?? null,
          posRank: v?.posRank ?? null,
        }))
        .sort((a, b) => (b.value ?? -1) - (a.value ?? -1) || a.name.localeCompare(b.name)),
    };
  });

  return {
    id: league.id,
    name: league.name,
    season: league.season,
    status: league.status,
    scoringType: league.scoringType,
    scoringSettings: league.scoringSettings as Record<string, number>,
    slotCounts: league.slotCounts as SlotCounts,
    lastSyncedAt: league.lastSyncedAt,
    dynasty: (league.settings as { type?: number }).type === 2,
    provider: providerOf(league.id),
    importNotes: league.settings as { unmatchedPlayers?: string[]; scoringFromDefault?: boolean; slotsFromDefault?: boolean },
    valueProfile: profile,
    nameByRoster: Object.fromEntries(nameByRoster),
    teams: [...teams].sort((a, b) => a.outlook.ranks.overall - b.outlook.ranks.overall),
    sim,
  };
}

export type LeagueView = NonNullable<Awaited<ReturnType<typeof getLeagueView>>>;
