import { describe, expect, it } from "vitest";
import { parseEspnLeague } from "@/lib/espn/league";
import { fantraxSlot, parseFantraxLeague } from "@/lib/fantrax/league";
import { isLeagueId, parseLeagueInput, providerOf } from "@/lib/league/ids";
import { normalizeName, playerMatcher } from "@/lib/league/player-match";

describe("league IDs", () => {
  it("accepts Sleeper, ESPN and Fantrax ids and nothing else", () => {
    expect(isLeagueId("1411091312823795712")).toBe(true);
    expect(isLeagueId("espn-12345678")).toBe(true);
    expect(isLeagueId("fantrax-abc123def456")).toBe(true);
    expect(isLeagueId("espn-abc")).toBe(false);
    expect(isLeagueId("../etc")).toBe(false);
    expect(providerOf("espn-1")).toBe("espn");
    expect(providerOf("123456789")).toBe("sleeper");
  });

  it("reads ids out of pasted links", () => {
    expect(parseLeagueInput("espn", "https://fantasy.espn.com/football/league?leagueId=987654&seasonId=2026")).toBe("espn-987654");
    expect(parseLeagueInput("espn", " 987654 ")).toBe("espn-987654");
    expect(parseLeagueInput("fantrax", "https://www.fantrax.com/fantasy/league/AbC123dEf456/home")).toBe("fantrax-abc123def456");
    expect(parseLeagueInput("fantrax", "abc123def456")).toBe("fantrax-abc123def456");
    expect(parseLeagueInput("espn", "not a league")).toBeNull();
  });
});

describe("player matching", () => {
  it("normalizes names across sites", () => {
    expect(normalizeName("Walter, JaKobe")).toBe("jakobe walter");
    expect(normalizeName("Ja'Kobe Walter")).toBe("jakobe walter");
    expect(normalizeName("Luka Dončić")).toBe("luka doncic");
    expect(normalizeName("Jaren Jackson Jr.")).toBe("jaren jackson");
    expect(normalizeName("Shai Gilgeous-Alexander")).toBe("shai gilgeous alexander");
  });

  const known = [
    { sleeperId: "1", fullName: "Luka Dončić", team: "LAL", espnId: 3945274, active: true },
    { sleeperId: "2", fullName: "Jalen Williams", team: "OKC", espnId: null, active: true },
    { sleeperId: "3", fullName: "Jalen Williams", team: "DEN", espnId: null, active: true },
    { sleeperId: "4", fullName: "Ja'Kobe Walter", team: "TOR", espnId: null, active: true },
  ];
  const match = playerMatcher(known);

  it("prefers ESPN id, then name, then team to break ties", () => {
    expect(match({ name: "Somebody Else", espnId: 3945274 })?.sleeperId).toBe("1");
    expect(match({ name: "Walter, JaKobe", team: "TOR" })?.sleeperId).toBe("4");
    expect(match({ name: "Jalen Williams", team: "DEN" })?.sleeperId).toBe("3");
  });

  it("refuses to guess when a name is ambiguous", () => {
    expect(match({ name: "Jalen Williams" })).toBeNull();
    expect(match({ name: "Nobody Atall" })).toBeNull();
  });
});

describe("ESPN translation", () => {
  const j = {
    seasonId: 2026,
    status: { currentMatchupPeriod: 3, isActive: true },
    draftDetail: { drafted: true },
    settings: {
      name: "Office League",
      scoringSettings: {
        scoringType: "H2H_POINTS",
        scoringItems: [{ statId: 53, points: 1 }, { statId: 42, points: 0.1 }, { statId: 72, points: -2 }, { statId: 99, points: 2 }],
      },
      rosterSettings: { lineupSlotCounts: { "0": 1, "2": 2, "23": 1, "7": 1, "20": 6, "21": 1, "4": 0 } },
      scheduleSettings: { matchupPeriodCount: 14, playoffTeamCount: 4 },
    },
    members: [{ id: "{A}", displayName: "mike" }],
    teams: [
      {
        id: 1, name: "Gridders", primaryOwner: "{A}", logo: "https://example.com/logo.png",
        record: { overall: { wins: 2, losses: 0, ties: 0, pointsFor: 500.5 } },
        roster: { entries: [
          { playerId: 3918298, lineupSlotId: 0, playerPoolEntry: { player: { fullName: "Josh Allen", proTeamId: 2 } } },
          { playerId: 42, lineupSlotId: 20, playerPoolEntry: { player: { fullName: "Bench Guy", proTeamId: 0 } } },
          { playerId: 43, lineupSlotId: 21, playerPoolEntry: { player: { fullName: "Hurt Guy", proTeamId: 14 } } },
        ] },
      },
      { id: 2, location: "Team", nickname: "Two", abbrev: "TT", record: { overall: { wins: 0, losses: 2 } } },
    ],
    schedule: [
      { id: 10, matchupPeriodId: 1, home: { teamId: 1, totalPoints: 250 }, away: { teamId: 2, totalPoints: 200 } },
      { id: 50, matchupPeriodId: 5, home: { teamId: 2, totalPoints: 0 }, away: { teamId: 1, totalPoints: 0 } },
    ],
  };
  const l = parseEspnLeague("espn-777", j);

  it("is a redraft points league with translated scoring", () => {
    expect(l.settings.type).toBe(0);
    expect(l.picks).toEqual([]);
    expect(l.scoringType).toBe("POINTS");
    expect(l.scoringSettings).toEqual({ rec: 1, rec_yd: 0.1, fum_lost: -2 });
    expect(l.settings.ignoredStatIds).toEqual([99]);
    expect(l.season).toBe("2026");
    expect(l.status).toBe("in_season");
  });

  it("maps slots, teams, players and the schedule", () => {
    expect(l.slotCounts).toEqual({ QB: 1, RB: 2, SUPER_FLEX: 1, BN: 6, IR: 1, FLEX: 1 });
    expect(l.teams[0]).toMatchObject({ rosterId: 1, name: "Gridders", owner: "mike", wins: 2, fpts: 500.5 });
    expect(l.teams[1].name).toBe("Team Two");
    expect(l.teams[0].players.map((p) => [p.team, p.slot])).toEqual([["BUF", "STARTER"], [null, "BENCH"], ["LAR", "IR"]]);
    expect(l.matchups.find((m) => m.week === 1 && m.rosterId === 1)?.points).toBe(250);
    expect(l.matchups.find((m) => m.week === 5)?.points).toBeNull(); // future week
    expect(l.settings.playoff_week_start).toBe(15);
  });

  it("uses default scoring for category leagues", () => {
    const cats = parseEspnLeague("espn-1", { ...j, settings: { ...j.settings, scoringSettings: { scoringType: "H2H_CATEGORY", scoringItems: [{ statId: 0 }] } } });
    expect(cats.scoringType).toBe("H2H_CATEGORIES");
    expect(cats.scoringSettings).toEqual({});
  });
});

describe("Fantrax translation", () => {
  const raw = {
    info: { leagueName: "Dynasty Degens", rosterInfo: { positionConstraints: { QB: { maxActive: 1 }, RB: { maxActive: 2 }, "RB/WR/TE": { maxActive: 2 } } } },
    rosters: { rosters: {
      t_b: { teamName: "Bravo", rosterItems: [{ id: "p2", status: "ACTIVE" }, { id: "p3", status: "INJURED_RESERVE" }] },
      t_a: { teamName: "Alpha", rosterItems: [{ id: "p1", status: "RESERVE" }, { id: "p4", status: "MINORS" }] },
    } },
    standings: [{ teamId: "t_a", points: "5-1-0" }, { teamId: "t_b", points: "1-5-0" }],
    picks: { futureDraftPicks: [
      { year: 2027, round: 1, originalOwnerTeamId: "t_a", currentOwnerTeamId: "t_b" },
      { year: 2027, round: 1, originalOwnerTeamId: "t_b", currentOwnerTeamId: "t_b" },
      { year: 2027, round: 2, originalOwnerTeamId: "unknown", currentOwnerTeamId: "t_b" },
    ] },
    players: { p1: { name: "Walter, JaKobe", team: "TOR" }, p2: { name: "Doncic, Luka", team: "LAL" }, p3: { name: "Hurt, Guy", team: "(N/A)" } },
  };
  const l = parseFantraxLeague("fantrax-abc123", raw);

  it("numbers teams, reads records, slots and names", () => {
    expect(l.teams.map((t) => [t.rosterId, t.name, t.wins, t.losses])).toEqual([[1, "Alpha", 5, 1], [2, "Bravo", 1, 5]]);
    expect(l.teams[0].players).toEqual([
      { name: "Walter, JaKobe", team: "TOR", slot: "BENCH" },
      { name: "Fantrax player p4", team: null, slot: "TAXI" },
    ]);
    expect(l.teams[1].players[1]).toEqual({ name: "Hurt, Guy", team: null, slot: "IR" });
    expect(l.slotCounts).toMatchObject({ QB: 1, RB: 2, FLEX: 2 });
    expect(l.settings.slotsFromDefault).toBe(false);
  });

  it("keeps traded picks between known teams and marks the league dynasty", () => {
    expect(l.picks).toEqual([
      { season: "2027", round: 1, originalRosterId: 1, ownerRosterId: 2 },
      { season: "2027", round: 1, originalRosterId: 2, ownerRosterId: 2 },
    ]);
    expect(l.settings.type).toBe(2);
    expect(l.settings.scoringFromDefault).toBe(true);
  });

  it("maps roster statuses", () => {
    expect(fantraxSlot("ACTIVE")).toBe("STARTER");
    expect(fantraxSlot("RESERVE")).toBe("BENCH");
    expect(fantraxSlot("INJURED_RESERVE")).toBe("IR");
    expect(fantraxSlot("MINORS")).toBe("TAXI");
  });
});
