/**
 * ESPN fantasy basketball import (redraft leagues).
 *
 * ESPN has no official API; this reads the same JSON its website loads. Public leagues ("League
 * viewable to public" in ESPN league settings) need no login. For a private league, set
 * ESPN_S2 and ESPN_SWID in .env (cookies from your own ESPN login) — they're read on the server only.
 */
import { currentNbaSeason, seasonStartYear } from "@/lib/model/season";
import type { ExternalLeague, Slot } from "@/lib/league/save-external";

const BASE = "https://lm-api-reads.fantasy.espn.com/apis/v3/games/fba/seasons";

/** ESPN stat ids → our scoring keys (stats we can't compute are skipped and listed). */
export const ESPN_STAT_KEY: Record<number, string> = {
  0: "pts", 1: "blk", 2: "stl", 3: "ast", 4: "oreb", 5: "dreb", 6: "reb", 9: "pf",
  11: "to", 13: "fgm", 14: "fga", 15: "ftm", 16: "fta", 17: "tpm", 18: "tpa",
};

/** ESPN lineup slot ids → our slot names. */
export const ESPN_SLOT: Record<number, string> = {
  0: "PG", 1: "SG", 2: "SF", 3: "PF", 4: "C", 5: "G", 6: "F", 7: "SG/SF", 8: "G/F", 9: "PF/C", 10: "F/C",
  11: "UTIL", 12: "BN", 13: "IR",
};

/** ESPN pro team ids → NBA abbreviations. */
export const ESPN_TEAM: Record<number, string> = {
  1: "ATL", 2: "BOS", 3: "NOP", 4: "CHI", 5: "CLE", 6: "DAL", 7: "DEN", 8: "DET", 9: "GSW", 10: "HOU",
  11: "IND", 12: "LAC", 13: "LAL", 14: "MIA", 15: "MIL", 16: "MIN", 17: "BKN", 18: "NYK", 19: "ORL", 20: "PHI",
  21: "PHX", 22: "POR", 23: "SAC", 24: "SAS", 25: "OKC", 26: "UTA", 27: "WAS", 28: "TOR", 29: "MEM", 30: "CHA",
};

export class EspnError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

/** The parts of ESPN's league JSON we use (everything optional: it's undocumented). */
export interface EspnLeagueJson {
  seasonId?: number;
  status?: { currentMatchupPeriod?: number; isActive?: boolean; finalScoringPeriod?: number };
  draftDetail?: { drafted?: boolean; inProgress?: boolean };
  settings?: {
    name?: string;
    scoringSettings?: { scoringType?: string; scoringItems?: { statId: number; points?: number }[] };
    rosterSettings?: { lineupSlotCounts?: Record<string, number> };
    scheduleSettings?: { matchupPeriodCount?: number; playoffTeamCount?: number };
  };
  members?: { id: string; displayName?: string; firstName?: string; lastName?: string }[];
  teams?: {
    id: number;
    name?: string;
    location?: string;
    nickname?: string;
    abbrev?: string;
    logo?: string;
    primaryOwner?: string;
    owners?: string[];
    record?: { overall?: { wins?: number; losses?: number; ties?: number; pointsFor?: number } };
    roster?: {
      entries?: {
        playerId: number;
        lineupSlotId?: number;
        playerPoolEntry?: { player?: { fullName?: string; proTeamId?: number } };
      }[];
    };
  }[];
  schedule?: { id: number; matchupPeriodId: number; home?: { teamId: number; totalPoints?: number }; away?: { teamId: number; totalPoints?: number } }[];
}

/** Translate ESPN's league JSON. Pure, for tests. */
export function parseEspnLeague(leagueId: string, j: EspnLeagueJson): ExternalLeague {
  const s = j.settings ?? {};
  const scoringTypeRaw = (s.scoringSettings?.scoringType ?? "H2H_POINTS").toUpperCase();
  const scoringType = scoringTypeRaw.includes("ROTO") ? "ROTO" : scoringTypeRaw.includes("POINTS") ? "POINTS" : "H2H_CATEGORIES";

  const scoringSettings: Record<string, number> = {};
  const ignoredStats: number[] = [];
  for (const item of s.scoringSettings?.scoringItems ?? []) {
    const key = ESPN_STAT_KEY[item.statId];
    if (key && scoringType === "POINTS") scoringSettings[key] = item.points ?? 0;
    else if (!key && (item.points ?? 0) !== 0) ignoredStats.push(item.statId);
  }

  const slotCounts: Record<string, number> = {};
  for (const [id, n] of Object.entries(s.rosterSettings?.lineupSlotCounts ?? {})) {
    const slot = ESPN_SLOT[Number(id)];
    if (slot && n > 0) slotCounts[slot] = n;
  }
  const rosterPositions = Object.entries(slotCounts).flatMap(([slot, n]) => (slot === "IR" ? [] : Array(n).fill(slot)));

  const members = new Map((j.members ?? []).map((m) => [m.id, m.displayName || [m.firstName, m.lastName].filter(Boolean).join(" ")]));
  const teams = (j.teams ?? []).map((t) => {
    const ownerId = t.primaryOwner ?? t.owners?.[0];
    const rec = t.record?.overall ?? {};
    return {
      rosterId: t.id,
      name: (t.name || [t.location, t.nickname].filter(Boolean).join(" ") || t.abbrev || `Team ${t.id}`).trim(),
      owner: (ownerId && members.get(ownerId)) || t.abbrev || `Team ${t.id}`,
      avatar: t.logo && /^https:\/\//.test(t.logo) ? t.logo : null,
      wins: rec.wins ?? 0,
      losses: rec.losses ?? 0,
      ties: rec.ties ?? 0,
      fpts: rec.pointsFor ?? null,
      players: (t.roster?.entries ?? []).map((e) => {
        const p = e.playerPoolEntry?.player;
        const slotName = ESPN_SLOT[e.lineupSlotId ?? 12];
        const slot: Slot = slotName === "IR" ? "IR" : slotName === "BN" || slotName == null ? "BENCH" : "STARTER";
        return { name: p?.fullName ?? `ESPN player ${e.playerId}`, team: ESPN_TEAM[p?.proTeamId ?? 0] ?? null, espnId: e.playerId, slot };
      }),
    };
  });

  const current = j.status?.currentMatchupPeriod ?? 1;
  const matchupPeriods = s.scheduleSettings?.matchupPeriodCount ?? Math.max(1, ...(j.schedule ?? []).map((m) => m.matchupPeriodId));
  const matchups = (j.schedule ?? []).flatMap((m) =>
    [m.home, m.away].filter((x): x is { teamId: number; totalPoints?: number } => !!x).map((side) => ({
      week: m.matchupPeriodId,
      rosterId: side.teamId,
      matchupId: m.id,
      points: m.matchupPeriodId <= current ? side.totalPoints ?? 0 : null,
    })),
  );

  const drafted = j.draftDetail?.drafted ?? false;
  const startYear = j.seasonId ? j.seasonId - 1 : seasonStartYear(currentNbaSeason());
  return {
    id: leagueId,
    name: s.name ?? `ESPN league ${leagueId.replace("espn-", "")}`,
    season: String(startYear),
    status: j.draftDetail?.inProgress ? "drafting" : !drafted ? "pre_draft" : j.status?.isActive === false ? "complete" : "in_season",
    scoringType,
    scoringSettings,
    rosterPositions,
    slotCounts,
    settings: {
      provider: "espn",
      type: 0, // ESPN leagues are imported as redraft
      game_mode: 0,
      leg: current,
      last_scored_leg: Math.max(0, current - 1),
      playoff_week_start: matchupPeriods + 1,
      playoff_teams: s.scheduleSettings?.playoffTeamCount ?? 0,
      ignoredStatIds: ignoredStats,
    },
    avatar: null,
    teams,
    picks: [], // redraft: no future picks
    matchups,
  };
}

/** Fetch an ESPN league for the current NBA season. */
export async function fetchEspnLeague(leagueId: string): Promise<ExternalLeague> {
  const id = leagueId.replace(/^espn-/, "");
  const year = seasonStartYear(currentNbaSeason()) + 1; // ESPN names seasons by their end year
  const views = ["mSettings", "mTeam", "mRoster", "mMatchupScore", "mStatus"].map((v) => `view=${v}`).join("&");
  const headers: Record<string, string> = { Accept: "application/json" };
  if (process.env.ESPN_S2 && process.env.ESPN_SWID && process.env.PUBLIC_SITE !== "1") headers.Cookie = `espn_s2=${process.env.ESPN_S2}; SWID=${process.env.ESPN_SWID}`;
  const res = await fetch(`${BASE}/${year}/segments/0/leagues/${id}?${views}`, { headers, cache: "no-store" });
  if (res.status === 404) throw new EspnError("League not found on ESPN for this season. Check the league ID.", 404);
  if (res.status === 401 || res.status === 403) {
    throw new EspnError("This ESPN league is private. In ESPN, the commissioner can turn on \"League viewable to public\" (League settings), then try again.", 401);
  }
  if (!res.ok) throw new EspnError(`ESPN returned an error (${res.status}). Try again in a minute.`, 502);
  const j = (await res.json()) as EspnLeagueJson;
  if (!j.teams?.length) throw new EspnError("ESPN returned no teams for this league. It may be private or not set up yet.", 404);
  return parseEspnLeague(leagueId, j);
}
