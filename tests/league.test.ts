import { describe, expect, it } from "vitest";
import { buildPickGrid, firstFutureDraftSeason } from "@/lib/league/picks";
import { canFillSlot, parseSlotCounts, starterSlots } from "@/lib/league/roster-slots";
import { detectScoringType } from "@/lib/league/scoring";
import { rosterPlayerSlots } from "@/lib/league/import";
import { toPlayerRow } from "@/lib/sleeper/players-cache";

// Shapes taken from the verified test league (1411091312823795712).
const rosterPositions = ["PG", "SG", "G", "SF", "PF", "F", "C", "UTIL", "UTIL", ...Array(10).fill("BN")];

describe("roster slots", () => {
  const counts = parseSlotCounts({
    roster_positions: rosterPositions,
    settings: { taxi_slots: 3, reserve_slots: 4 },
  });

  it("counts starters, bench, IR and taxi", () => {
    expect(counts).toEqual({ PG: 1, SG: 1, G: 1, SF: 1, PF: 1, F: 1, C: 1, UTIL: 2, BN: 10, IR: 4, TAXI: 3 });
  });

  it("expands starter slots in lineup order", () => {
    expect(starterSlots(counts)).toEqual(["PG", "SG", "G", "SF", "PF", "F", "C", "UTIL", "UTIL"]);
  });

  it("checks flex eligibility", () => {
    expect(canFillSlot("G", ["SG"])).toBe(true);
    expect(canFillSlot("F", ["C"])).toBe(false);
    expect(canFillSlot("UTIL", ["C"])).toBe(true);
    expect(canFillSlot("BN", ["PG"])).toBe(false);
  });
});

describe("scoring detection", () => {
  it("detects the verified points league", () => {
    const scoring = { ast: 1, blk: 1, bonus_pt_50p: 5, dd: 0, fga: -1, fgm: 1, pts: 1, reb: 1, stl: 1, to: -1 };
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
