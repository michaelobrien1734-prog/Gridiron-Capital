import { describe, expect, it } from "vitest";
import { isLeagueId, parseLeagueInput, providerOf } from "@/lib/league/ids";
import { parseYahooLeague, ycoll, ymerge, yahooSlot } from "@/lib/yahoo/league";

const meta = [{ league_key: "466.l.777" }, { league_id: "777" }, { name: "Yahoo Gridiron" }, { scoring_type: "headpoint" }, { current_week: 3 }, { start_week: 1 }, { end_week: 17 }, { season: "2026" }, { draft_status: "postdraft" }, { is_finished: 0 }];

const team = (id: number, name: string, extra: object[]) => ({
  team: [[{ team_key: `466.l.777.t.${id}` }, { team_id: String(id) }, { name }, [], { team_logos: [{ team_logo: { size: "large", url: `https://img.yahoo/${id}.png` } }] }, { managers: [{ manager: { nickname: `mgr${id}` } }] }], ...extra],
});
const player = (name: string, abbr: string, pos: string) => ({
  player: [[{ player_key: "x" }, { player_id: "1" }, { name: { full: name } }, { editorial_team_abbr: abbr }], { selected_position: [{ coverage_type: "date" }, { position: pos }] }],
});

const raw = {
  settings: { fantasy_content: { league: [meta, { settings: [{
    playoff_start_week: "15", num_playoff_teams: "4",
    roster_positions: [
      { roster_position: { position: "QB", count: 1 } }, { roster_position: { position: "W/R/T", count: 2 } },
      { roster_position: { position: "BN", count: 3 } }, { roster_position: { position: "IR", count: 2 } },
    ],
    stat_modifiers: { stats: [{ stat: { stat_id: 11, value: "1" } }, { stat: { stat_id: 12, value: "0.1" } }, { stat: { stat_id: 16, value: "2" } }, { stat: { stat_id: 23, value: "-2" } }] },
  }] }] } },
  standings: { fantasy_content: { league: [meta, { standings: [{ teams: {
    "0": team(1, "Alpha", [{ team_points: { total: "900.5" } }, { team_standings: { rank: 1, points_for: "900.5", outcome_totals: { wins: "2", losses: "0", ties: 0 } } }]),
    "1": team(2, "Bravo", [{ team_standings: { rank: 2, outcome_totals: { wins: "0", losses: "2", ties: 0 } } }]),
    count: 2,
  } }] }] } },
  rosters: { fantasy_content: { league: [meta, { teams: {
    "0": team(1, "Alpha", [{ roster: { "0": { players: { "0": player("Josh Allen", "BUF", "QB"), "1": player("Bench Guy", "KC", "BN"), "2": player("Hurt Guy", "NYG", "IR"), count: 3 } }, coverage_type: "date" } }]),
    "1": team(2, "Bravo", [{ roster: { "0": { players: { count: 0 } } } }]),
    count: 2,
  } }] } },
  scoreboards: [1, 5].map((w) => ({ fantasy_content: { league: [meta, { scoreboard: { "0": { matchups: {
    "0": { matchup: { week: String(w), "0": { teams: {
      "0": team(1, "Alpha", [{ team_points: { total: "210.5" } }]),
      "1": team(2, "Bravo", [{ team_points: { total: "190" } }]),
      count: 2,
    } } } },
    count: 1,
  } }, week: String(w) } }] } })),
};

describe("Yahoo helpers", () => {
  it("flattens Yahoo's arrays and collections", () => {
    expect(ymerge([{ a: 1 }, [{ b: 2 }, { c: 3 }]])).toEqual({ a: 1, b: 2, c: 3 });
    expect(ycoll({ "1": { x: "b" }, "0": { x: "a" }, count: 2 }, "x")).toEqual(["a", "b"]);
  });
  it("maps roster positions to slots", () => {
    expect(yahooSlot("QB")).toBe("STARTER");
    expect(yahooSlot("W/R/T")).toBe("STARTER");
    expect(yahooSlot("IR")).toBe("IR");
    expect(yahooSlot("BN")).toBe("BENCH");
    expect(yahooSlot("IL+")).toBe("IR");
  });
  it("handles Yahoo league ids and links", () => {
    expect(isLeagueId("yahoo-12345")).toBe(true);
    expect(providerOf("yahoo-12345")).toBe("yahoo");
    expect(parseLeagueInput("yahoo", "https://football.fantasysports.yahoo.com/f1/12345")).toBe("yahoo-12345");
    expect(parseLeagueInput("yahoo", "466.l.12345")).toBe("yahoo-12345");
  });
});

describe("Yahoo translation", () => {
  const l = parseYahooLeague("yahoo-777", raw);
  it("reads league settings and points scoring", () => {
    expect(l.name).toBe("Yahoo Gridiron");
    expect(l.scoringType).toBe("POINTS");
    expect(l.scoringSettings).toEqual({ rec: 1, rec_yd: 0.1, pass_2pt: 2, rush_2pt: 2, rec_2pt: 2 });
    expect(l.settings.ignoredStatIds).toEqual([23]);
    expect(l.slotCounts).toEqual({ QB: 1, FLEX: 2, BN: 3, IR: 2 });
    expect(l.settings).toMatchObject({ type: 0, playoff_week_start: 15, playoff_teams: 4, leg: 3 });
    expect(l.picks).toEqual([]);
  });
  it("reads teams, records, logos, managers and rosters", () => {
    expect(l.teams.map((t) => [t.rosterId, t.name, t.owner, t.wins, t.losses])).toEqual([[1, "Alpha", "mgr1", 2, 0], [2, "Bravo", "mgr2", 0, 2]]);
    expect(l.teams[0].avatar).toBe("https://img.yahoo/1.png");
    expect(l.teams[0].fpts).toBe(900.5);
    expect(l.teams[0].players).toEqual([
      { name: "Josh Allen", team: "BUF", slot: "STARTER" },
      { name: "Bench Guy", team: "KC", slot: "BENCH" },
      { name: "Hurt Guy", team: "NYG", slot: "IR" },
    ]);
  });
  it("reads the schedule, with future weeks unscored", () => {
    expect(l.matchups.filter((m) => m.week === 1)).toEqual([
      { week: 1, rosterId: 1, matchupId: 101, points: 210.5 },
      { week: 1, rosterId: 2, matchupId: 101, points: 190 },
    ]);
    expect(l.matchups.find((m) => m.week === 5)?.points).toBeNull();
  });
  it("treats head-to-head category leagues as categories", () => {
    const cats = parseYahooLeague("yahoo-1", { ...raw, settings: { fantasy_content: { league: [[...meta, { scoring_type: "head" }], { settings: [{}] }] } } });
    expect(cats.scoringType).toBe("H2H_CATEGORIES");
    expect(cats.scoringSettings).toEqual({});
  });
});
