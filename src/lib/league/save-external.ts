import { prisma } from "@/lib/db";
import type { ImportResult } from "./import";
import { playerMatcher, type ExternalPlayer } from "./player-match";
import type { PickRow } from "./picks";
import type { SlotCounts } from "./roster-slots";

export type Slot = "STARTER" | "BENCH" | "IR" | "TAXI";

/** A league from ESPN or Fantrax, already translated into our shapes. */
export interface ExternalLeague {
  id: string; // our prefixed id, e.g. "espn-123"
  name: string;
  season: string; // NBA season start year, e.g. "2026" for 2026-27
  status: "pre_draft" | "drafting" | "in_season" | "complete";
  scoringType: "POINTS" | "H2H_CATEGORIES" | "ROTO";
  scoringSettings: Record<string, number>;
  rosterPositions: string[];
  slotCounts: SlotCounts;
  /** Sleeper-style keys the tools read (type, leg, playoff_week_start, ...) plus provider notes. */
  settings: Record<string, unknown>;
  avatar: string | null;
  teams: {
    rosterId: number;
    name: string;
    owner: string;
    avatar: string | null;
    wins: number;
    losses: number;
    ties: number;
    fpts: number | null;
    players: (ExternalPlayer & { slot: Slot })[];
  }[];
  picks: PickRow[];
  matchups: { week: number; rosterId: number; matchupId: number | null; points: number | null }[];
}

export interface ExternalImportResult extends ImportResult {
  unmatched: string[];
}

/** Match players to ours and replace our stored copy of the league. */
export async function saveExternalLeague(l: ExternalLeague): Promise<ExternalImportResult> {
  const known = await prisma.player.findMany({ select: { sleeperId: true, fullName: true, team: true, espnId: true, active: true } });
  const match = playerMatcher(known);

  const unmatched: string[] = [];
  const entries: { rosterId: number; playerId: string; slot: Slot }[] = [];
  const seen = new Set<string>();
  for (const t of l.teams) {
    for (const p of t.players) {
      const m = match(p);
      if (!m) {
        unmatched.push(p.name);
        continue;
      }
      if (seen.has(m.sleeperId)) continue; // a player can only be on one roster
      seen.add(m.sleeperId);
      entries.push({ rosterId: t.rosterId, playerId: m.sleeperId, slot: p.slot });
    }
  }

  const userId = (rosterId: number) => `team-${rosterId}`;
  const data = {
    name: l.name,
    season: l.season,
    status: l.status,
    totalRosters: l.teams.length,
    scoringType: l.scoringType,
    scoringSettings: l.scoringSettings,
    rosterPositions: l.rosterPositions,
    slotCounts: l.slotCounts,
    settings: { ...l.settings, unmatchedPlayers: unmatched } as object,
    previousLeagueId: null,
    avatar: l.avatar,
    lastSyncedAt: new Date(),
  };

  await prisma.$transaction(
    async (tx) => {
      await tx.league.upsert({ where: { id: l.id }, create: { id: l.id, ...data }, update: data });
      await tx.leagueUser.deleteMany({ where: { leagueId: l.id } });
      await tx.roster.deleteMany({ where: { leagueId: l.id } });
      await tx.draftPick.deleteMany({ where: { leagueId: l.id } });
      await tx.matchup.deleteMany({ where: { leagueId: l.id } });
      // One "user" per team: other sites don't map cleanly onto Sleeper's user/roster split.
      await tx.leagueUser.createMany({
        data: l.teams.map((t) => ({ leagueId: l.id, userId: userId(t.rosterId), displayName: t.owner, teamName: t.name, avatar: t.avatar })),
      });
      await tx.roster.createMany({
        data: l.teams.map((t) => ({
          leagueId: l.id, rosterId: t.rosterId, ownerId: userId(t.rosterId), coOwners: [],
          wins: t.wins, losses: t.losses, ties: t.ties, fpts: t.fpts,
        })),
      });
      await tx.rosterPlayer.createMany({ data: entries.map((e) => ({ leagueId: l.id, ...e })), skipDuplicates: true });
      if (l.picks.length) await tx.draftPick.createMany({ data: l.picks.map((p) => ({ leagueId: l.id, ...p })), skipDuplicates: true });
      if (l.matchups.length) await tx.matchup.createMany({ data: l.matchups.map((m) => ({ leagueId: l.id, ...m })), skipDuplicates: true });
    },
    { timeout: 30_000 },
  );

  return { leagueId: l.id, name: l.name, rosters: l.teams.length, players: entries.length, unmatched };
}
