/**
 * Yahoo fantasy basketball import. Yahoo's JSON wraps everything in arrays of one-key objects and
 * numbered "collections"; ymerge/ycoll flatten that, then we translate to our league shape.
 * Imported as redraft (Yahoo doesn't trade future rookie picks).
 */
import type { ExternalLeague, Slot } from "@/lib/league/save-external";
import { yahooGet } from "./oauth";

type Obj = Record<string, unknown>;

/** Merge Yahoo's [ {a}, {b}, [ {c} ] ] into { a, b, c }. */
export function ymerge(v: unknown): Obj {
  if (Array.isArray(v)) return v.reduce<Obj>((acc, x) => Object.assign(acc, ymerge(x)), {});
  return v && typeof v === "object" ? (v as Obj) : {};
}

/** Items of a Yahoo collection { "0": { key: X }, "1": ..., count: n } → [X, ...]. */
export function ycoll(v: unknown, key: string): unknown[] {
  if (!v || typeof v !== "object") return [];
  return Object.entries(v as Obj)
    .filter(([k]) => /^\d+$/.test(k))
    .sort(([a], [b]) => Number(a) - Number(b))
    .map(([, x]) => (x as Obj)?.[key])
    .filter((x) => x !== undefined);
}

const str = (v: unknown) => (v == null ? null : String(v).trim() || null);
const num = (v: unknown) => (v == null || v === "" || isNaN(Number(v)) ? null : Number(v));

/** Yahoo NBA stat ids → our scoring keys. */
export const YAHOO_STAT_KEY: Record<number, string> = {
  3: "fga", 4: "fgm", 6: "fta", 7: "ftm", 9: "tpa", 10: "tpm", 12: "pts", 13: "oreb", 14: "dreb",
  15: "reb", 16: "ast", 17: "stl", 18: "blk", 19: "to", 21: "pf", 27: "dd", 28: "td",
};

const SLOT_NAME: Record<string, string> = { UTIL: "UTIL", BN: "BN", IL: "IR", "IL+": "IR", NA: "BN" };

export function yahooSlot(position: string | null): Slot {
  const p = (position ?? "BN").toUpperCase();
  if (p === "IL" || p === "IL+") return "IR";
  if (p === "BN" || p === "NA") return "BENCH";
  return "STARTER";
}

/** The league body (second element of fantasy_content.league) from a Yahoo response. */
const leagueParts = (resp: unknown) => {
  const league = (resp as { fantasy_content?: { league?: unknown[] } })?.fantasy_content?.league ?? [];
  return { meta: ymerge(league[0]), body: ymerge(league.slice(1)) };
};

export interface YahooRaw {
  settings: unknown;
  standings: unknown;
  rosters: unknown;
  scoreboards: unknown[];
}

/** Translate Yahoo's responses. Pure, for tests. */
export function parseYahooLeague(leagueId: string, raw: YahooRaw): ExternalLeague {
  const { meta, body } = leagueParts(raw.settings);
  const settings = ymerge(body.settings);
  const scoringRaw = String(meta.scoring_type ?? "head").toLowerCase();
  const scoringType = scoringRaw.includes("point") ? "POINTS" : scoringRaw === "roto" ? "ROTO" : "H2H_CATEGORIES";

  const scoringSettings: Record<string, number> = {};
  const ignoredStats: number[] = [];
  if (scoringType === "POINTS") {
    for (const s of (ymerge(settings.stat_modifiers).stats as unknown[]) ?? []) {
      const stat = ymerge((s as Obj).stat);
      const id = num(stat.stat_id);
      const value = num(stat.value) ?? 0;
      if (id == null) continue;
      const key = YAHOO_STAT_KEY[id];
      if (key) scoringSettings[key] = value;
      else if (value !== 0) ignoredStats.push(id);
    }
  }

  const slotCounts: Record<string, number> = {};
  for (const r of (settings.roster_positions as unknown[]) ?? []) {
    const rp = ymerge((r as Obj).roster_position);
    const pos = String(rp.position ?? "").toUpperCase();
    const n = num(rp.count) ?? 0;
    const slot = SLOT_NAME[pos] ?? pos;
    if (slot && n > 0) slotCounts[slot] = (slotCounts[slot] ?? 0) + n;
  }

  // Team ids are small integers in Yahoo ("1".."12"): use them as roster ids.
  const standingsTeams = ycoll(ymerge(ymerge(leagueParts(raw.standings).body).standings).teams, "team").map(ymerge);
  const rosterTeams = ycoll(ymerge(leagueParts(raw.rosters).body).teams, "team").map(ymerge);
  const teamIds = [...new Set([...standingsTeams, ...rosterTeams].map((t) => num(t.team_id)).filter((x): x is number => x != null))].sort((a, b) => a - b);

  const teams = teamIds.map((id) => {
    const st = standingsTeams.find((t) => num(t.team_id) === id) ?? {};
    const ro = rosterTeams.find((t) => num(t.team_id) === id) ?? {};
    const any = { ...ro, ...st };
    const totals = ymerge(ymerge(st.team_standings).outcome_totals);
    const manager = ymerge(ymerge((any.managers as unknown[])?.[0]).manager);
    const logo = str(ymerge(ymerge((any.team_logos as unknown[])?.[0]).team_logo).url);
    const players = ycoll(ymerge(ro.roster)["0"] ? ymerge(ymerge(ro.roster)["0"]).players : undefined, "player").map((p) => {
      const pl = ymerge(p);
      const name = ymerge(pl.name);
      return {
        name: str(name.full) ?? `Yahoo player ${str(pl.player_id)}`,
        team: str(pl.editorial_team_abbr),
        slot: yahooSlot(str(ymerge(pl.selected_position).position)),
      };
    });
    return {
      rosterId: id,
      name: str(any.name) ?? `Team ${id}`,
      owner: str(manager.nickname) ?? str(any.name) ?? `Team ${id}`,
      avatar: logo && logo.startsWith("https://") ? logo : null,
      wins: num(totals.wins) ?? 0,
      losses: num(totals.losses) ?? 0,
      ties: num(totals.ties) ?? 0,
      fpts: num(ymerge(st.team_standings).points_for) ?? num(ymerge(st.team_points).total),
      players,
    };
  });

  const current = num(meta.current_week) ?? 1;
  const matchups = raw.scoreboards.flatMap((sb) => {
    const board = ymerge(leagueParts(sb).body.scoreboard);
    const inner = ymerge(board["0"] ?? board);
    return ycoll(inner.matchups, "matchup").flatMap((m, i) => {
      const mm = ymerge(m);
      const week = num(mm.week) ?? 0;
      const sides = ycoll(ymerge(mm["0"]).teams, "team").map(ymerge);
      return sides.map((t) => ({
        week,
        rosterId: num(t.team_id) ?? 0,
        matchupId: week * 100 + i + 1,
        points: week <= current ? num(ymerge(t.team_points).total) ?? 0 : null,
      }));
    });
  }).filter((m) => m.week > 0 && m.rosterId > 0);

  const playoffStart = num(settings.playoff_start_week) ?? (num(meta.end_week) ?? 20) + 1;
  const draftStatus = String(meta.draft_status ?? "postdraft");
  return {
    id: leagueId,
    name: str(meta.name) ?? `Yahoo league ${leagueId.replace("yahoo-", "")}`,
    season: str(meta.season) ?? String(new Date().getUTCFullYear()),
    status: draftStatus === "predraft" ? "pre_draft" : draftStatus === "draft" ? "drafting" : String(meta.is_finished) === "1" ? "complete" : "in_season",
    scoringType,
    scoringSettings,
    rosterPositions: Object.entries(slotCounts).flatMap(([slot, n]) => (slot === "IR" ? [] : Array(n).fill(slot))),
    slotCounts,
    settings: {
      provider: "yahoo",
      type: 0, // imported as redraft
      game_mode: 0,
      leg: current,
      last_scored_leg: Math.max(0, current - 1),
      playoff_week_start: playoffStart,
      playoff_teams: num(settings.num_playoff_teams) ?? 0,
      ignoredStatIds: ignoredStats,
      yahooLeagueKey: str(meta.league_key),
    },
    avatar: str(meta.logo_url),
    teams,
    picks: [],
    matchups,
  };
}

/** Current NBA game key (e.g. "466") for building league keys. */
async function nbaGameKey(): Promise<string> {
  const j = (await yahooGet("game/nba")) as { fantasy_content?: { game?: unknown } };
  const key = str(ymerge(j.fantasy_content?.game).game_key);
  if (!key) throw new Error("Couldn't find Yahoo's current NBA season.");
  return key;
}

export async function fetchYahooLeague(leagueId: string): Promise<ExternalLeague> {
  const key = `${await nbaGameKey()}.l.${leagueId.replace(/^yahoo-/, "")}`;
  const [settings, standings, rosters] = await Promise.all([
    yahooGet(`league/${key}/settings`),
    yahooGet(`league/${key}/standings`),
    yahooGet(`league/${key}/teams/roster`),
  ]);
  const meta = leagueParts(settings).meta;
  const start = num(meta.start_week) ?? 1;
  const end = num(meta.end_week) ?? start;
  const scoreboards = await Promise.all(
    Array.from({ length: Math.max(0, end - start + 1) }, (_, i) => yahooGet(`league/${key}/scoreboard;week=${start + i}`).catch(() => null)),
  );
  return parseYahooLeague(leagueId, { settings, standings, rosters, scoreboards: scoreboards.filter(Boolean) });
}

/** The signed-in user's NBA leagues this season, for a pick list. */
export async function yahooMyLeagues(): Promise<{ leagueId: string; name: string; teams: number }[]> {
  const j = (await yahooGet("users;use_login=1/games;game_codes=nba/leagues")) as { fantasy_content?: { users?: unknown } };
  const user = ymerge(ycoll(j.fantasy_content?.users, "user")[0]);
  const game = ymerge(ycoll(ymerge(user.games), "game").at(-1));
  return ycoll(ymerge(game.leagues), "league").map((l) => {
    const m = ymerge(l);
    return { leagueId: `yahoo-${str(m.league_id)}`, name: str(m.name) ?? "Yahoo league", teams: num(m.num_teams) ?? 0 };
  });
}
