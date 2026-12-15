/**
 * ESPN fantasy football import (redraft leagues).
 *
 * ESPN has no official API; this reads the same JSON its website loads. Public leagues ("League
 * viewable to public" in ESPN league settings) need no login. For a private league, set
 * ESPN_S2 and ESPN_SWID in .env (cookies from your own ESPN login) — they're read on the server only.
 */
import { currentNflSeason, seasonStartYear } from "@/lib/model/season";
import type { ExternalLeague, Slot } from "@/lib/league/save-external";

const BASE = "https://lm-api-reads.fantasy.espn.com/apis/v3/games/ffl/seasons";

/**
 * ESPN football stat ids → our (Sleeper-style) scoring keys. Stats we can't compute (kicking, defense,
 * IDP, yardage bonuses) are skipped and listed.
 */
export const ESPN_STAT_KEY: Record<number, string> = {
  0: "pass_att", 1: "pass_cmp", 2: "pass_inc", 3: "pass_yd", 4: "pass_td", 19: "pass_2pt", 20: "pass_int", 64: "pass_sack",
  23: "rush_att", 24: "rush_yd", 25: "rush_td", 26: "rush_2pt",
  42: "rec_yd", 43: "rec_td", 44: "rec_2pt", 53: "rec",
  68: "fum", 72: "fum_lost",
};

/** ESPN lineup slot ids → our (Sleeper) slot names. Slots we don't use (TQB, P, HC, ER) are left out. */
export const ESPN_SLOT: Record<number, string> = {
  0: "QB", 2: "RB", 3: "WRRB_FLEX", 4: "WR", 5: "REC_FLEX", 6: "TE", 7: "SUPER_FLEX",
  8: "DL", 9: "DL", 10: "LB", 11: "DL", 12: "DB", 13: "DB", 14: "DB", 15: "IDP_FLEX",
  16: "DEF", 17: "K", 20: "BN", 21: "IR", 23: "FLEX",
};

/** ESPN pro team ids → NFL abbreviations. */
export const ESPN_TEAM: Record<number, string> = {
  1: "ATL", 2: "BUF", 3: "CHI", 4: "CIN", 5: "CLE", 6: "DAL", 7: "DEN", 8: "DET", 9: "GB", 10: "TEN",
  11: "IND", 12: "KC", 13: "LV", 14: "LAR", 15: "MIA", 16: "MIN", 17: "NE", 18: "NO", 19: "NYG", 20: "NYJ",
  21: "PHI", 22: "ARI", 23: "PIT", 24: "LAC", 25: "SF", 26: "SEA", 27: "TB", 28: "WAS", 29: "CAR", 30: "JAX",
  33: "BAL", 34: "HOU",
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
        const slotName = ESPN_SLOT[e.lineupSlotId ?? 20];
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
  const startYear = j.seasonId ?? seasonStartYear(currentNflSeason());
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

/** Fetch an ESPN league for the current NFL season. */
export async function fetchEspnLeague(leagueId: string): Promise<ExternalLeague> {
  const id = leagueId.replace(/^espn-/, "");
  const year = seasonStartYear(currentNflSeason()); // ESPN names football seasons by their start year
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
