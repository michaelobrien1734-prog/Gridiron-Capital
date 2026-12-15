import { describe, expect, it } from "vitest";
import { MODEL_CONFIG as cfg } from "@/config/model";
import { bestLineup, buildOutlook, outlookLabel, standings, starWeighted, type OutlookPlayer } from "@/lib/league/outlook";
import { nextDraftSlotSd, overallPick, pickValue, pickValueCurve, slotDistribution } from "@/lib/model/picks";
import { evaluateTrade, evenItUp, modeValue, studAdjusted, type TradeAsset } from "@/lib/trade/evaluate";

describe("pick value curve", () => {
  const rookies = [5000, 4200, 3600, 3000, 2500, 2000, 1500, 1200, 900, 700, 500, 300];
  const curve = pickValueCurve(rookies, 20, cfg);

  it("1.01 is worth the most and value slides down pick by pick", () => {
    for (let i = 1; i < curve.length; i++) expect(curve[i]).toBeLessThanOrEqual(curve[i - 1]);
    expect(curve[0]).toBeGreaterThan(curve[5]);
    expect(curve[0]).toBeLessThanOrEqual(5000); // drafters miss sometimes: below the best rookie's value
    expect(curve[0]).toBeGreaterThan(3500);
  });

  it("late picks are worth little once the class runs out", () => {
    expect(curve[19]).toBeLessThan(200);
  });

  it("an exact slot uses that pick; uncertainty blends neighbors", () => {
    expect(overallPick(2, 3, 10)).toBe(13);
    expect(pickValue(curve, 1, slotDistribution(1, 0, 10))).toBe(curve[0]);
    const fuzzy = pickValue(curve, 1, slotDistribution(1, 2, 10));
    expect(fuzzy).toBeLessThan(curve[0]);
    expect(nextDraftSlotSd(0, cfg)).toBeGreaterThan(nextDraftSlotSd(1, cfg));
  });
});

const player = (id: string, pos: string, fpg: number, value: number, eligible = [pos]): OutlookPlayer => ({
  sleeperId: id, name: id, age: 25, position: pos, eligible, dynastyValue: value, redraftValue: value,
  yearValues: [value / 1000, value / 1000, value / 1000, value / 1000, value / 1000], y1Fpg: fpg, y1Availability: 1,
});

describe("power rankings", () => {
  it("star-weights assets so depth counts less", () => {
    expect(starWeighted([1000, 1000], 0.9)).toBeLessThan(starWeighted([2000], 0.9) + 1);
    expect(starWeighted([5000, 100], 0.5)).toBe(5050);
  });

  it("builds the best lineup respecting slot eligibility", () => {
    const players = [player("q1", "QB", 22, 0), player("q2", "QB", 18, 0), player("r1", "RB", 15, 0), player("t1", "TE", 9, 0)];
    const lineup = bestLineup(players, { QB: 1, RB: 1, FLEX: 1, SUPER_FLEX: 1 });
    expect(lineup.find((l) => l.slot === "QB")?.sleeperId).toBe("q1");
    expect(lineup.find((l) => l.slot === "SUPER_FLEX")?.sleeperId).toBe("q2");
    expect(lineup.find((l) => l.slot === "RB")?.sleeperId).toBe("r1");
    expect(lineup.find((l) => l.slot === "FLEX")?.sleeperId).toBe("t1");
  });

  it("orders standings by wins then points", () => {
    expect(standings([
      { rosterId: 1, wins: 3, losses: 1, ties: 0, fpts: 100, players: [] },
      { rosterId: 2, wins: 3, losses: 1, ties: 0, fpts: 120, players: [] },
      { rosterId: 3, wins: 1, losses: 3, ties: 0, fpts: 200, players: [] },
    ])).toEqual([2, 1, 3]);
  });

  it("labels outlooks from Current and Future ranks (10 teams)", () => {
    expect(outlookLabel(1, 1, 10)).toBe("GOAT");
    expect(outlookLabel(2, 1, 10)).toBe("Powerhouse");
    expect(outlookLabel(1, 8, 10)).toBe("Elite Contender");
    expect(outlookLabel(2, 4, 10)).toBe("Elite Contender");
    expect(outlookLabel(4, 7, 10)).toBe("Fringe Contender");
    expect(outlookLabel(6, 6, 10)).toBe("No Man's Land");
    expect(outlookLabel(9, 3, 10)).toBe("Rebuilding");
    expect(outlookLabel(7, 1, 10)).toBe("Elite Rebuilder");
    expect(outlookLabel(10, 9, 10)).toBe("Runt");
    expect(outlookLabel(9, 7, 10)).toBe("No Man's Land");
  });

  it("values a pick from the worst team's slot (if the season ended today) higher", () => {
    const teams = [1, 2, 3, 4].map((id) => ({ rosterId: id, wins: 4 - id, losses: id, ties: 0, fpts: 0, players: [player(`p${id}`, "C", 20, 1000)] }));
    const out = buildOutlook({
      teams,
      picks: [
        { season: "2027", round: 1, originalRosterId: 4, ownerRosterId: 1 }, // worst team's pick → 1.01
        { season: "2027", round: 1, originalRosterId: 1, ownerRosterId: 2 }, // best team's pick → 1.04
      ],
      slotCounts: { C: 1 },
      pickCurves: { "2027": [4000, 3000, 2000, 1000, 500, 400, 300, 200] },
      currentSeasonStartYear: 2026,
      seasonProgress: 1,
      cfg,
    });
    const t1 = out.find((o) => o.rosterId === 1)!;
    const t2 = out.find((o) => o.rosterId === 2)!;
    expect(t1.valuedPicks[0].label).toBe("2027 1.01");
    expect(t2.valuedPicks[0].label).toBe("2027 1.04");
    expect(t1.picks).toBeGreaterThan(t2.picks);
    expect(t1.ranks.picks).toBe(1);
  });
});

const asset = (id: string, v: number, kind: "player" | "pick" = "player"): TradeAsset => ({
  id, kind, name: id, sub: "", ownerRosterId: null, dynastyValue: v, redraftValue: Math.round(v / 2),
  yearValues: kind === "player" ? [10, 10, 10, 10, 10] : null,
});

describe("trade calculator", () => {
  it("two mid players never equal one star (stud adjustment + roster spot)", () => {
    const star = asset("star", 8000);
    const mids = [asset("m1", 4000), asset("m2", 4000)];
    const { sides, verdict } = evaluateTrade([[star], mids], "dynasty", cfg);
    expect(studAdjusted(8000, cfg)).toBeGreaterThan(2 * studAdjusted(4000, cfg));
    expect(sides[0].net).toBeGreaterThan(0); // side 0 receives the star
    expect(verdict.winner).toBe(0);
  });

  it("an even swap is fair", () => {
    expect(evaluateTrade([[asset("a", 3000)], [asset("b", 3050)]], "dynasty", cfg).verdict.kind).toBe("fair");
  });

  it("picks are worthless in redraft; redraft uses this-season value", () => {
    const pick = asset("k", 3000, "pick");
    expect(modeValue(pick, "redraft", cfg)).toBe(0);
    expect(modeValue(asset("p", 3000), "redraft", cfg)).toBe(1500);
    expect(modeValue(pick, "rebuilding", cfg)).toBeGreaterThan(modeValue(pick, "contender", cfg));
  });

  it("contender mode favors players whose value is front-loaded", () => {
    const now: TradeAsset = { ...asset("now", 3000), yearValues: [20, 10, 5, 2, 1] };
    const later: TradeAsset = { ...asset("later", 3000), yearValues: [2, 5, 10, 15, 18] };
    expect(modeValue(now, "contender", cfg)).toBeGreaterThan(modeValue(later, "contender", cfg));
    expect(modeValue(later, "rebuilding", cfg)).toBeGreaterThan(modeValue(now, "rebuilding", cfg));
  });

  it("suggests what the winning side can add to even it up", () => {
    const pool = [asset("x1", 500), asset("x2", 2000), asset("x3", 6000)];
    const sugg = evenItUp([[asset("a", 6000)], [asset("b", 4000)]], "dynasty", cfg, pool);
    expect(sugg.length).toBeGreaterThan(0);
    expect(sugg[0].asset.id).toBe("x2");
  });
});
