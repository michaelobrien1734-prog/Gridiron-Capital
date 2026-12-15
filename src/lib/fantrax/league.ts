/**
 * Fantrax import via Fantrax's public "fxea" data feed (league info, rosters, standings, draft picks).
 * Lightly documented, so the parser is defensive: anything missing falls back to a safe default.
 * Fantrax doesn't publish scoring settings in this feed, so values use default points scoring.
 */
import { currentNflSeason, seasonStartYear } from "@/lib/model/season";
import type { ExternalLeague, Slot } from "@/lib/league/save-external";
import type { PickRow } from "@/lib/league/picks";

const BASE = "https://www.fantrax.com/fxea/general";

export class FantraxError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : v && typeof v === "object" ? Object.values(v) : []);
const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : typeof v === "number" ? String(v) : null);
const num = (v: unknown): number | null => (v == null || v === "" || isNaN(Number(v)) ? null : Number(v));

/** Fantrax roster status → our slot. */
export function fantraxSlot(status: string | null): Slot {
  const s = (status ?? "").toUpperCase();
  if (s.includes("INJURED")) return "IR";
  if (s.includes("MINOR")) return "TAXI";
  if (s === "ACTIVE") return "STARTER";
  return "BENCH";
}

export interface FantraxRaw {
  info: unknown;
  rosters: unknown;
  standings: unknown;
  picks: unknown;
  /** getPlayerIds: { fantraxId: { name: "Last, First", team, position } } */
  players: unknown;
}

/** Translate Fantrax's feeds. Pure, for tests. */
export function parseFantraxLeague(leagueId: string, raw: FantraxRaw): ExternalLeague {
  const info = obj(raw.info);
  const players = obj(raw.players);

  // Teams: from rosters (always present), named from league info / standings when available.
  const rosterMap = obj(obj(raw.rosters).rosters);
  const teamInfo = obj(info.teamInfo);
  const standings = arr(raw.standings).map(obj);
  const fantraxTeamIds = [...new Set([...Object.keys(rosterMap), ...Object.keys(teamInfo)])].sort();
  if (!fantraxTeamIds.length) throw new FantraxError("Fantrax returned no teams for this league.", 404);
  const rosterIdOf = new Map(fantraxTeamIds.map((id, i) => [id, i + 1]));

  const teams = fantraxTeamIds.map((fid) => {
    const r = obj(rosterMap[fid]);
    const st = standings.find((x) => str(x.teamId) === fid) ?? {};
    const name = str(r.teamName) ?? str(obj(teamInfo[fid]).name) ?? str(st.teamName) ?? `Team ${rosterIdOf.get(fid)}`;
    // Standings "points" is usually the W-L-T record, e.g. "8-3-0".
    const rec = (str(st.points) ?? "").match(/^(\d+)-(\d+)(?:-(\d+))?$/);
    return {
      rosterId: rosterIdOf.get(fid)!,
      name,
      owner: name,
      avatar: null,
      wins: rec ? Number(rec[1]) : num(st.wins) ?? 0,
      losses: rec ? Number(rec[2]) : num(st.losses) ?? 0,
      ties: rec && rec[3] ? Number(rec[3]) : num(st.ties) ?? 0,
      fpts: num(st.totalPointsScored) ?? num(st.pointsFor) ?? null,
      players: arr(r.rosterItems).map(obj).map((item) => {
        const id = str(item.id) ?? "";
        const p = obj(players[id]);
        return {
          name: str(p.name) ?? `Fantrax player ${id}`,
          team: str(p.team)?.replace("(N/A)", "") || null,
          slot: fantraxSlot(str(item.status)),
        };
      }),
    };
  });

  // Future draft picks (dynasty/keeper leagues). Only picks between teams we know.
  const picks: PickRow[] = arr(obj(raw.picks).futureDraftPicks ?? raw.picks)
    .map(obj)
    .map((p) => ({
      season: str(p.year) ?? str(p.season) ?? "",
      round: num(p.round) ?? 0,
      originalRosterId: rosterIdOf.get(str(p.originalOwnerTeamId) ?? "") ?? 0,
      ownerRosterId: rosterIdOf.get(str(p.currentOwnerTeamId) ?? "") ?? 0,
    }))
    .filter((p) => /^\d{4}$/.test(p.season) && p.round > 0 && p.originalRosterId && p.ownerRosterId);

  // Roster slots, if Fantrax shares them; otherwise a common dynasty superflex layout.
  const constraints = obj(obj(info.rosterInfo).positionConstraints);
  const slotCounts: Record<string, number> = {};
  for (const [pos, c] of Object.entries(constraints)) {
    const n = num(obj(c).maxActive);
    const up = pos.toUpperCase();
    const key = up === "FLEX" || up === "RB/WR/TE" || up === "WR/RB/TE" ? "FLEX" : up === "SF" || up === "SUPERFLEX" || up === "QB/RB/WR/TE" ? "SUPER_FLEX" : up === "RB/WR" || up === "WR/RB" ? "WRRB_FLEX" : up === "WR/TE" ? "REC_FLEX" : up;
    if (n && n > 0) slotCounts[key] = n;
  }
  const hasSlots = Object.keys(slotCounts).length > 0;
  if (!hasSlots) Object.assign(slotCounts, { QB: 1, RB: 2, WR: 3, TE: 1, FLEX: 2, SUPER_FLEX: 1 });
  const bench = Math.max(0, Math.max(...teams.map((t) => t.players.length), 0) - Object.values(slotCounts).reduce((a, b) => a + b, 0));
  if (bench) slotCounts.BN = bench;

  const dynasty = picks.length > 0;
  return {
    id: leagueId,
    name: str(info.leagueName) ?? str(info.name) ?? `Fantrax league ${leagueId.replace("fantrax-", "")}`,
    season: String(seasonStartYear(currentNflSeason())),
    status: "in_season",
    scoringType: "POINTS",
    scoringSettings: {}, // not in Fantrax's public feed → model uses default points scoring
    rosterPositions: Object.entries(slotCounts).flatMap(([slot, n]) => Array(n).fill(slot)),
    slotCounts,
    settings: {
      provider: "fantrax",
      type: dynasty ? 2 : 0,
      game_mode: 0,
      scoringFromDefault: true,
      slotsFromDefault: !hasSlots,
      fantraxTeamIds: Object.fromEntries(rosterIdOf),
    },
    avatar: null,
    teams,
    picks,
    matchups: [], // Fantrax's public feed has no schedule
  };
}

async function get(path: string, leagueId: string) {
  const res = await fetch(`${BASE}/${path}?leagueId=${encodeURIComponent(leagueId)}`, { headers: { Accept: "application/json" }, cache: "no-store" });
  if (!res.ok) throw new FantraxError(`Fantrax returned an error (${res.status}).`, res.status === 404 ? 404 : 502);
  const j = (await res.json()) as Obj;
  const err = obj(j.error);
  if (err.message) {
    const msg = String(err.message);
    throw new FantraxError(/not found/i.test(msg) ? "League not found on Fantrax. Check the league ID." : `Fantrax: ${msg}`, /not found/i.test(msg) ? 404 : 502);
  }
  return j;
}

export async function fetchFantraxLeague(leagueId: string): Promise<ExternalLeague> {
  const id = leagueId.replace(/^fantrax-/, "");
  const info = await get("getLeagueInfo", id); // fails fast with "not found"
  const [rosters, standings, picks, players] = await Promise.all([
    get("getTeamRosters", id),
    get("getStandings", id).catch(() => []),
    get("getDraftPicks", id).catch(() => ({})),
    fetch(`${BASE}/getPlayerIds?sport=NFL`, { cache: "no-store" }).then((r) => (r.ok ? r.json() : {})).catch(() => ({})),
  ]);
  return parseFantraxLeague(leagueId, { info, rosters, standings, picks, players });
}
