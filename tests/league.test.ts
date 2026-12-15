import { describe, expect, it } from "vitest";
import { buildPickGrid, firstFutureDraftSeason } from "@/lib/league/picks";
import { canFillSlot, parseSlotCounts, starterSlots } from "@/lib/league/roster-slots";
import { detectScoringType } from "@/lib/league/scoring";
import { rosterPlayerSlots } from "@/lib/league/import";
import { toPlayerRow } from "@/lib/sleeper/players-cache";

// Sleeper's NFL roster_positions shape (a superflex dynasty league).
const rosterPositions = ["QB", "RB", "RB", "WR", "WR", "TE", "FLEX", "SUPER_FLEX", ...Array(10).fill("BN")];

describe("roster slots", () => {
  const counts = parseSlotCounts({
    roster_positions: rosterPositions,
    settings: { taxi_slots: 3, reserve_slots: 4 },
  });

  it("counts starters, bench, IR and taxi", () => {
    expect(counts).toEqual({ QB: 1, RB: 2, WR: 2, TE: 1, FLEX: 1, SUPER_FLEX: 1, BN: 10, IR: 4, TAXI: 3 });
  });

  it("expands starter slots in lineup order", () => {
    expect(starterSlots(counts)).toEqual(["QB", "RB", "RB", "WR", "WR", "TE", "FLEX", "SUPER_FLEX"]);
  });

  it("checks flex eligibility", () => {
    expect(canFillSlot("FLEX", ["TE"])).toBe(true);
    expect(canFillSlot("FLEX", ["QB"])).toBe(false);
    expect(canFillSlot("SUPER_FLEX", ["QB"])).toBe(true);
    expect(canFillSlot("REC_FLEX", ["RB"])).toBe(false);
    expect(canFillSlot("BN", ["WR"])).toBe(false);
  });
});

describe("scoring detection", () => {
  it("detects the verified points league", () => {
    const scoring = { pass_yd: 0.04, pass_td: 4, pass_int: -1, rush_yd: 0.1, rush_td: 6, rec: 1, rec_yd: 0.1, rec_td: 6, fum_lost: -2 };
    expect(detectScoringType({ scoring_settings: scoring, settings: { type: 2 } })).toBe("POINTS");
  });
  it("detects categories from an explicit flag or pct keys", () => {
    expect(detectScoringType({ scoring_settings: {}, settings: { scoring_type: "h2h_category" } })).toBe("H2H_CATEGORIES");
    expect(detectScoringType({ scoring_settings: { fg_pct: 1 }, settings: {} })).toBe("H2H_CATEGORIES");
    expect(detectScoringType({ scoring_settings: {}, settings: { scoring_type: "roto" } })).toBe("ROTO");
  });
});

describe("pick grid", () => {
  it("starts next season once this season's draft is complete", () => {
    expect(firstFutureDraftSeason("2026", "in_season", [{ season: "2026", status: "complete" }])).toBe(2027);
    expect(firstFutureDraftSeason("2026", "pre_draft", [{ season: "2026", status: "pre_draft" }])).toBe(2026);
  });

  it("gives every team its own picks, then applies trades", () => {
    const grid = buildPickGrid({
      rosterIds: [1, 2, 3, 4],
      firstSeason: 2027,
      numSeasons: 3,
      rounds: 2,
      tradedPicks: [
        { season: "2027", round: 1, roster_id: 4, owner_id: 2, previous_owner_id: 4 },
        { season: "2026", round: 1, roster_id: 1, owner_id: 3, previous_owner_id: 1 }, // past: ignored
      ],
    });
    expect(grid).toHaveLength(4 * 3 * 2);
    const traded = grid.find((p) => p.season === "2027" && p.round === 1 && p.originalRosterId === 4);
    expect(traded?.ownerRosterId).toBe(2);
    expect(grid.filter((p) => p.ownerRosterId === 2 && p.season === "2027" && p.round === 1)).toHaveLength(2);
    expect(grid.some((p) => p.season === "2026")).toBe(false);
  });
});

describe("roster player slots", () => {
  it("assigns IR/taxi over starter/bench and ignores empty '0' starters", () => {
    const slots = rosterPlayerSlots({
      roster_id: 1, owner_id: "u", co_owners: null, settings: null,
      players: ["a", "b", "c", "d"],
      starters: ["a", "0"],
      reserve: ["c"],
      taxi: ["d"],
    });
    expect(Object.fromEntries(slots.map((s) => [s.playerId, s.slot]))).toEqual({
      a: "STARTER", b: "BENCH", c: "IR", d: "TAXI",
    });
  });
});

describe("player normalization", () => {
  it("handles missing names and bad birthdates", () => {
    const row = toPlayerRow({ player_id: "99", first_name: "A", last_name: "B", birth_date: "", fantasy_positions: null });
    expect(row.fullName).toBe("A B");
    expect(row.birthDate).toBeNull();
    expect(row.fantasyPositions).toEqual([]);
  });
});
