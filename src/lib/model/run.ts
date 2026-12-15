/**
 * Runs the value model against the database and writes daily snapshots.
 * Profiles: "default" (1QB), "default-sf" (superflex), and one per imported league (its own
 * scoring and lineup).
 */
import type { ModelConfig, Pos } from "@/config/model";
import { prisma } from "@/lib/db";
import { ageFrom } from "@/lib/format";
import { starterSlots, type SlotCounts } from "@/lib/league/roster-slots";
import { featureScales, findComps, type FeatureKey, type SeasonFeatures, type Trajectory } from "./comps";
import { getModelConfig } from "./config";
import { defaultLineup, lineupFormat, replacementLevels, type GameFormat, type Lineup } from "./format";
import { pickValueCurve } from "./picks";
import {
  ageCurveCumulative,
  baselineRate,
  longevityValue,
  projectPlayer,
  replacementLevel,
  roleSnaps,
  snapsOf,
  weightedValue,
  y1Weight,
  yearValues,
  type PlayerModelInput,
  type Projection,
  type SeasonSample,
} from "./projection";
import { assignTiers, normalize, POSITIONS, rankBy } from "./rankings";
import { fantasyPointsSql } from "./scoring-sql";
import { currentNflSeason, nextDraftSeason, previousSeasons, seasonGames, seasonStartYear } from "./season";

export interface PlayerValue {
  sleeperId: string;
  name: string;
  position: string;
  projection: Projection;
  dynastyRaw: number;
  redraftRaw: number;
  dynastyValue: number;
  redraftValue: number;
  overallRank: number;
  redraftRank: number;
  posRank: number;
  redraftPosRank: number;
  tier: number;
  redraftTier: number;
  details: PlayerDetails;
}

export interface PlayerDetails {
  compSource: "stats" | "rookie" | "none";
  effectiveComps: number;
  comps: { gsisId: string; name: string; season: string; age: number }[];
  role: {
    snapNow: number;
    gamesPlayed: number | null;
    depthPosition: string | null;
    depthOrder: number | null;
    blockers: string[];
  };
  injuryNote: string | null;
  /** FP/G a replacement-level starter at his position scores in this format. */
  replacementFpg: number;
}

/** Sleeper position → one of the four modeled positions (FB counts as RB). */
export function modelPosition(p: { position: string | null; fantasyPositions: string[] }): Pos | null {
  const pos = p.position === "FB" ? "RB" : p.position;
  if (pos && (POSITIONS as readonly string[]).includes(pos)) return pos as Pos;
  return (p.fantasyPositions.find((x) => (POSITIONS as readonly string[]).includes(x)) as Pos | undefined) ?? null;
}

/** One player-season aggregated from game logs. */
interface SeasonAgg {
  gsisId: string;
  season: string;
  position: string;
  team: string | null;
  gp: number;
  snapGames: number; // sum of per-game snap share (0..1 each)
  snapGp: number;
  snapMed: number | null; // median per-game snap share (0..1)
  fp: number;
  passAtt: number; passYds: number; rushAtt: number; rushYds: number; targets: number; recYds: number; airYards: number;
}

/** Per player-season totals under a scoring map, from game logs (exact, incl. bonuses), up to a date. */
async function loadSeasonAggs(scoring: Record<string, number>, asOf: Date) {
  const { sql } = fantasyPointsSql(scoring);
  const rows = await prisma.$queryRawUnsafe<SeasonAgg[]>(
    `SELECT g."gsisId", g.season, MODE() WITHIN GROUP (ORDER BY g.position) AS position,
            MODE() WITHIN GROUP (ORDER BY g.team) AS team,
            COUNT(*)::int AS gp, COALESCE(SUM(g."snapPct"), 0)::float8 AS "snapGames", COUNT(g."snapPct")::int AS "snapGp",
            percentile_cont(0.5) WITHIN GROUP (ORDER BY g."snapPct")::float8 AS "snapMed",
            SUM(${sql})::float8 AS fp,
            SUM(g."passAtt")::int AS "passAtt", SUM(g."passYds")::int AS "passYds", SUM(g."rushAtt")::int AS "rushAtt",
            SUM(g."rushYds")::int AS "rushYds", SUM(g.targets)::int AS targets, SUM(g."recYds")::int AS "recYds",
            SUM(g."airYards")::int AS "airYards"
     FROM "PlayerGameLog" g WHERE g."gameDate" <= $1
     GROUP BY g."gsisId", g.season`,
    asOf,
  );
  const teamGames = await prisma.$queryRawUnsafe<{ season: string; games: number }[]>(
    `SELECT season, MAX(n)::int AS games FROM (
       SELECT season, team, COUNT(DISTINCT "gameId") AS n FROM "PlayerGameLog"
       WHERE "gameDate" <= $1 GROUP BY season, team) t GROUP BY season`,
    asOf,
  );
  return { rows, gamesBySeason: new Map(teamGames.map((t) => [t.season, t.games])) };
}

/** Typical snap share per game (percent): the median game, so injury exits don't shrink his role. */
const snapShare = (a: { snapGp: number; snapMed?: number | null; snapGames: number }) =>
  a.snapGp > 0 ? 100 * (a.snapMed ?? a.snapGames / a.snapGp) : null;

function toFeatures(
  a: Pick<SeasonAgg, "gp" | "snapGames" | "snapGp" | "snapMed" | "fp" | "passAtt" | "passYds" | "rushAtt" | "rushYds" | "targets" | "recYds" | "airYards">,
  base: Omit<SeasonFeatures, "snaps" | "snap" | "fp100" | "pass100" | "rush100" | "tgt100" | "ypa" | "ypc" | "ypt" | "adot">,
): SeasonFeatures | null {
  const snap = snapShare(a);
  if (snap == null || a.snapGames <= 0) return null;
  // Per full game of snaps, over the games that have snap data.
  const full = a.snapGames * (a.gp / a.snapGp);
  return {
    ...base,
    snaps: a.snapGames * 100 * (a.gp / a.snapGp),
    snap,
    fp100: a.fp / full,
    pass100: a.passAtt / full,
    rush100: a.rushAtt / full,
    tgt100: a.targets / full,
    ypa: a.passAtt >= 30 ? a.passYds / a.passAtt : null,
    ypc: a.rushAtt >= 15 ? a.rushYds / a.rushAtt : null,
    ypt: a.targets >= 10 ? a.recYds / a.targets : null,
    adot: a.targets >= 10 ? a.airYards / a.targets : null,
  };
}

async function loadFeatures(scoring: Record<string, number>, cfg: ModelConfig, asOf: Date) {
  const [{ rows, gamesBySeason }, bios, combine, seasonStats] = await Promise.all([
    loadSeasonAggs(scoring, asOf),
    prisma.nflPlayer.findMany({
      select: { gsisId: true, fullName: true, heightIn: true, weightLb: true, draftPick: true, rookieSeason: true, birthDate: true },
    }),
    prisma.draftCombine.findMany({ select: { gsisId: true, forty: true } }),
    prisma.playerSeasonStats.findMany({ select: { gsisId: true, season: true, age: true, targetShare: true } }),
  ]);
  const bio = new Map(bios.map((b) => [b.gsisId, b]));
  const forty = new Map(combine.filter((c) => c.forty).map((c) => [c.gsisId, c.forty!]));
  const statBy = new Map(seasonStats.map((s) => [`${s.gsisId}|${s.season}`, s]));
  const firstYear = new Map<string, number>();
  for (const r of rows) firstYear.set(r.gsisId, Math.min(firstYear.get(r.gsisId) ?? 9999, Number(r.season)));

  const history = new Map<string, Map<number, SeasonFeatures>>();
  const pool: SeasonFeatures[] = [];
  const rookiePool: SeasonFeatures[] = [];
  for (const r of rows) {
    const b = bio.get(r.gsisId);
    const y = Number(r.season);
    const st = statBy.get(`${r.gsisId}|${r.season}`);
    const age = st?.age ?? ageFrom(b?.birthDate ?? null, new Date(Date.UTC(y, 8, 1)));
    if (age == null) continue;
    const f = toFeatures(r, {
      gsisId: r.gsisId, name: b?.fullName ?? r.gsisId, position: r.position, year: y, age,
      tgtShare: st?.targetShare ?? null, heightIn: b?.heightIn ?? null, weightLb: b?.weightLb ?? null,
      forty: forty.get(r.gsisId) ?? null, pick: b?.draftPick ?? null,
      rookie: (b?.rookieSeason ?? firstYear.get(r.gsisId)) === y,
    });
    if (!f) continue;
    if (!history.has(r.gsisId)) history.set(r.gsisId, new Map());
    history.get(r.gsisId)!.set(y, f);
    if (f.snaps >= cfg.comps.minBaseSnaps) pool.push(f);
    if (f.rookie) rookiePool.push(f);
  }
  const aggBy = new Map(rows.map((r) => [`${r.gsisId}|${r.season}`, r]));
  return { history, pool, rookiePool, bio, forty, statBy, aggBy, gamesBySeason };
}

/** Weighted mean of comps' base-season rate and snap share (rookie prior). */
function rookiePriorFrom(t: Trajectory, history: Map<string, Map<number, SeasonFeatures>>) {
  let r = 0, rw = 0, m = 0, mw = 0;
  for (const c of t.comps) {
    const s = history.get(c.gsisId)?.get(c.year);
    if (!s) continue;
    m += c.weight * s.snap;
    mw += c.weight;
    if (s.snaps >= 150) {
      r += c.weight * s.fp100;
      rw += c.weight;
    }
  }
  return rw && mw ? { rate100: r / rw, snap: m / mw } : null;
}

/** Regular-season state on a date: share of games played, and whether it's over. */
async function seasonState(season: string, asOf: Date) {
  const games = await prisma.nflGame.findMany({ where: { season, gameType: "REG" }, select: { gameDate: true } });
  if (!games.length) return { progress: 0, complete: false };
  const played = games.filter((g) => g.gameDate <= asOf).length;
  return { progress: played / games.length, complete: played === games.length };
}

/**
 * @param now           the "today" of the run (ages, current season)
 * @param reconstructed rebuild values as of `now` from box scores up to that date; current injuries
 *                      are ignored because we don't know past injury status
 */
export async function computeValues(
  scoring: Record<string, number>,
  lineup: Lineup,
  cfg: ModelConfig,
  now = new Date(),
  reconstructed = false,
) {
  const current = currentNflSeason(now);
  const startYear = seasonStartYear(current);
  const state = await seasonState(current, now);
  // Comps need observed futures: only completed seasons count.
  const lastCompleted = state.complete ? startYear : startYear - 1;
  const prior = previousSeasons(current, 2);
  const horizon = cfg.value.yearWeights.length - 1;
  const asOf = reconstructed ? now : new Date("2999-01-01");

  const { history, pool, rookiePool, bio, forty, statBy, aggBy, gamesBySeason } = await loadFeatures(scoring, cfg, asOf);
  const statKeys = Object.keys(cfg.comps.statWeights) as FeatureKey[];
  const rookieKeys = Object.keys(cfg.comps.rookieWeights) as FeatureKey[];
  const statScales = featureScales(pool, statKeys);
  const rookieScales = featureScales(rookiePool, rookieKeys);

  const players = await prisma.player.findMany({
    where: { active: true, gsisId: { not: null } },
    select: {
      sleeperId: true, gsisId: true, fullName: true, fantasyPositions: true, position: true,
      birthDate: true, draftPick: true, draftRound: true, draftYear: true, team: true, depthChartOrder: true,
      depthChartPosition: true, injuryStatus: true, injuryBodyPart: true, injuryNotes: true,
    },
  });

  const toSample = (a: SeasonAgg | undefined, season: string): SeasonSample | null => {
    const snap = a ? snapShare(a) : null;
    if (!a || a.gp <= 0 || snap == null || a.snapGames <= 0) return null;
    const full = a.snapGames * (a.gp / a.snapGp); // full games of snaps, scaled to all games played
    return {
      season, gp: a.gp, fpg: a.fp / a.gp, snap, rate100: a.fp / full, snapTotal: full * 100,
      teamGames: season === current ? (gamesBySeason.get(season) ?? a.gp) : seasonGames(season),
    };
  };

  // ---- Pass 1: inputs, comps, current rate & role ----
  type Entry = { p: (typeof players)[number]; input: PlayerModelInput; position: Pos; compSource: PlayerDetails["compSource"] };
  const entries: Entry[] = [];
  for (const p of players) {
    const position = modelPosition(p);
    if (!position) continue;
    const id = p.gsisId!;
    const curA = aggBy.get(`${id}|${current}`);
    const lastA = aggBy.get(`${id}|${prior[0]}`);
    const cur = toSample(curA, current);
    const previous = prior.map((s) => toSample(aggBy.get(`${id}|${s}`), s)).filter((s): s is SeasonSample => !!s);
    const isRookie = (p.draftYear ?? 0) >= startYear;
    // Veterans need a recent NFL sample; rookies and second-year players are modeled from comps.
    if (!cur && !previous.length && !isRookie && (p.draftYear ?? 0) < startYear - 1) continue;

    const age = ageFrom(p.birthDate, now) ?? 25;
    const ageAtRef = ageFrom(p.birthDate, new Date(Date.UTC(startYear, 8, 1))) ?? age;
    const b = bio.get(id);
    const pick = p.draftRound && p.draftPick ? p.draftPick : (b?.draftPick ?? null);
    let trajectory: Trajectory | null = null;
    let rookiePrior: PlayerModelInput["rookiePrior"] = null;
    let compSource: PlayerDetails["compSource"] = "none";
    const bioFeatures = {
      gsisId: id, name: p.fullName, position, year: startYear, age: ageAtRef, heightIn: b?.heightIn ?? null,
      weightLb: b?.weightLb ?? null, forty: forty.get(id) ?? null, pick, rookie: isRookie,
    };
    const ageCurve = (a: number, y: number) => ageCurveCumulative(a, y, position, cfg);

    // Profile for comps: current season (double weight) + last season.
    const parts = [curA, curA, lastA].filter((x): x is SeasonAgg => !!x && x.snapGp > 0);
    const sum = (k: keyof SeasonAgg) => parts.reduce((n, x) => n + (x[k] as number), 0);
    const target = parts.length
      ? toFeatures(
          {
            gp: sum("gp"), snapGames: sum("snapGames"), snapGp: sum("snapGp"), fp: sum("fp"), passAtt: sum("passAtt"),
            snapMed: parts.reduce((n, x) => n + (x.snapMed ?? 0) * x.snapGp, 0) / Math.max(1, sum("snapGp")),
            passYds: sum("passYds"), rushAtt: sum("rushAtt"), rushYds: sum("rushYds"), targets: sum("targets"),
            recYds: sum("recYds"), airYards: sum("airYards"),
          },
          { ...bioFeatures, tgtShare: statBy.get(`${id}|${current}`)?.targetShare ?? statBy.get(`${id}|${prior[0]}`)?.targetShare ?? null },
        )
      : null;
    // Snap-games ×100 over current + last season (the double weight above is for the profile only).
    const sampleSnaps = (cur ? snapsOf(cur) : 0) + (previous[0]?.season === prior[0] ? snapsOf(previous[0]) : 0);

    if (target && sampleSnaps >= cfg.comps.rookieSnapsThreshold) {
      trajectory = findComps({ target, pool, history, weights: cfg.comps.statWeights, scales: statScales, lastCompletedYear: lastCompleted, horizon, cfg: cfg.comps, ageCurve });
      compSource = "stats";
    } else {
      const rookieTarget = {
        ...bioFeatures, snaps: 0, snap: 0, fp100: 0, pass100: 0, rush100: 0, tgt100: 0, ypa: null, ypc: null, ypt: null, tgtShare: null, adot: null,
      } as SeasonFeatures;
      trajectory = findComps({ target: rookieTarget, pool: rookiePool, history, weights: cfg.comps.rookieWeights, scales: rookieScales, lastCompletedYear: lastCompleted, horizon, cfg: cfg.comps, ageCurve });
      rookiePrior = rookiePriorFrom(trajectory, history);
      compSource = "rookie";
    }
    if (trajectory && trajectory.comps.length === 0) {
      trajectory = null;
      compSource = "none";
    }

    entries.push({
      p,
      position,
      compSource,
      input: {
        sleeperId: p.sleeperId, position, age, draftPick: pick, current: cur, previous,
        // Rebuilt past dates have no depth-chart history, and today's chart can mislead (a QB who is
        // hurt now shows as #2): players with NFL snaps take their role from box scores instead.
        depthOrder: reconstructed && (cur || previous.length) ? null : p.depthChartOrder, onTeam: !!p.team, logjamBlockers: 0,
        injury: reconstructed
          ? { status: null, bodyPart: null, notes: null }
          : { status: p.injuryStatus, bodyPart: p.injuryBodyPart, notes: p.injuryNotes },
        trajectory, rookiePrior,
        talentMultiplier: cfg.scoutingAdjustments[p.sleeperId] ?? 1,
      },
    });
  }

  // Prior rate for veterans with thin samples, by position: the rate of a ~replacement-level regular.
  const noPrior = { ...cfg, baseline: { ...cfg.baseline, priorSnaps: 0 } };
  const priorRate = new Map<Pos, number>();
  for (const pos of POSITIONS) {
    const rates = entries
      .filter((e) => e.position === pos && [e.input.current, ...e.input.previous].reduce((n, s) => n + (s ? snapsOf(s) : 0), 0) >= 600)
      .map((e) => baselineRate(e.input, 0, noPrior));
    priorRate.set(pos, replacementLevel(rates, Math.max(1, Math.round(rates.length * 0.6))));
  }

  // ---- Pass 2: positional logjam on each NFL team ----
  const now1 = entries.map((e) => ({ e, rate: baselineRate(e.input, priorRate.get(e.position)!, cfg), snap: roleSnaps(e.input, cfg) }));
  const blockersOf = new Map<string, string[]>();
  for (const a of now1) {
    const blockers = now1.filter(
      (b) =>
        b !== a && b.e.p.team && b.e.p.team === a.e.p.team && b.e.position === a.e.position &&
        b.e.input.age <= cfg.logjam.maxAge && b.snap >= cfg.logjam.minSnap && b.rate >= a.rate && b.snap > a.snap,
    );
    // Teams start several WRs: only blockers beyond the other starting spots hold him back.
    a.e.input.logjamBlockers = Math.max(0, blockers.length - (cfg.logjam.starters[a.e.position] - 1));
    if (a.e.input.logjamBlockers > 0) blockersOf.set(a.e.p.sleeperId, blockers.map((b) => b.e.p.fullName));
  }

  // ---- Projections, replacement levels, values ----
  const projected = entries.map((e) => ({ e, proj: projectPlayer(e.input, priorRate.get(e.position)!, cfg) }));
  const replacement = replacementLevels(projected.map((x) => ({ position: x.e.position, fpg: x.proj.mid[0] })), lineup, cfg);
  const weights = cfg.value.yearWeights.map((w, i) => (i === 0 ? w * y1Weight(state.progress, cfg) : w));
  const computed = projected.map(({ e, proj }) => {
    const yv = yearValues(proj, replacement[e.position], cfg);
    const dynastyRaw = weightedValue(yv, weights) + longevityValue(yv, e.input.age, e.position, cfg);
    return { e, projection: { ...proj, yearValues: yv }, dynastyRaw, redraftRaw: yv[0] ?? 0 };
  });

  // Every modeled player is saved (so deep-bench players still get a full player page);
  // rankings pages show the top rankedPlayerCount. Each scale is normalized to its own best player.
  const kept = [...computed].sort((a, b) => b.dynastyRaw - a.dynastyRaw);
  const dyn = normalize(kept.map((c) => c.dynastyRaw), cfg);
  const red = normalize(kept.map((c) => c.redraftRaw), cfg);
  const rows = kept.map((c, i) => ({ ...c, dynastyValue: dyn[i], redraftValue: red[i] }));

  const overall = rankBy(rows, (r) => r.dynastyValue);
  const redraft = rankBy(rows, (r) => r.redraftValue);
  const posRank = new Map<(typeof rows)[number], number>();
  const redPosRank = new Map<(typeof rows)[number], number>();
  for (const pos of POSITIONS) {
    const at = rows.filter((r) => r.e.position === pos);
    for (const [r, k] of rankBy(at, (x) => x.dynastyValue)) posRank.set(r, k);
    for (const [r, k] of rankBy(at, (x) => x.redraftValue)) redPosRank.set(r, k);
  }
  const dynSorted = [...rows].sort((a, b) => b.dynastyValue - a.dynastyValue);
  const redSorted = [...rows].sort((a, b) => b.redraftValue - a.redraftValue);
  const tiersD = assignTiers(dynSorted.map((x) => x.dynastyValue), cfg);
  const tiersR = assignTiers(redSorted.map((x) => x.redraftValue), cfg);
  const dynTiers = new Map(dynSorted.map((r, i) => [r, tiersD[i]]));
  const redTiers = new Map(redSorted.map((r, i) => [r, tiersR[i]]));

  const values: PlayerValue[] = rows.map((r) => {
    const t = r.e.input.trajectory;
    return {
      sleeperId: r.e.p.sleeperId,
      name: r.e.p.fullName,
      position: r.e.position,
      projection: r.projection,
      dynastyRaw: r.dynastyRaw,
      redraftRaw: r.redraftRaw,
      dynastyValue: r.dynastyValue,
      redraftValue: r.redraftValue,
      overallRank: overall.get(r)!,
      redraftRank: redraft.get(r)!,
      posRank: posRank.get(r)!,
      redraftPosRank: redPosRank.get(r)!,
      tier: dynTiers.get(r)!,
      redraftTier: redTiers.get(r)!,
      details: {
        compSource: r.e.compSource,
        effectiveComps: Math.round((t?.effectiveN ?? 0) * 10) / 10,
        comps: (t?.comps ?? []).slice(0, 6).map((c) => ({ gsisId: c.gsisId, name: c.name, season: String(c.year), age: c.age })),
        role: {
          snapNow: Math.round(r.projection.snap[0] * 10) / 10,
          gamesPlayed: r.e.input.current?.gp ?? null,
          depthPosition: r.e.p.depthChartPosition,
          depthOrder: r.e.p.depthChartOrder,
          blockers: blockersOf.get(r.e.p.sleeperId) ?? [],
        },
        injuryNote: r.projection.injuryNote,
        replacementFpg: Math.round(replacement[r.e.position] * 100) / 100,
      },
    };
  });

  // Pick values: built from the real values of the most recent rookie class.
  const nextDraft = Number(nextDraftSeason(now));
  const draftYearOf = new Map(players.map((p) => [p.sleeperId, p.draftYear ?? 0]));
  const rookieValues = values.filter((v) => (draftYearOf.get(v.sleeperId) ?? 0) >= nextDraft - 1).map((v) => v.dynastyValue);
  const curve = pickValueCurve(rookieValues, 60, cfg);
  const pickCurves: Record<string, number[]> = {};
  for (let i = 1; i <= cfg.picks.seasonsAhead; i++) {
    const season = String(nextDraft + i - 1);
    const mult = (cfg.picks.classStrength[season] ?? 1) * (cfg.picks.yearDiscount[i - 1] ?? cfg.picks.yearDiscount.at(-1) ?? 1);
    pickCurves[season] = curve.map((v) => Math.round(v * mult));
  }

  return { values, replacement, season: current, pickCurves, rookieClass: rookieValues.length, seasonProgress: state.progress };
}

function todayUtc(now = new Date()): Date {
  return new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
}

const round2 = (xs: number[]) => xs.map((x) => Math.round(x * 100) / 100);

export async function writeSnapshot(profile: string, result: Awaited<ReturnType<typeof computeValues>>, now = new Date(), reconstructed = false) {
  const date = todayUtc(now);
  const { values, pickCurves } = result;
  await prisma.$transaction([
    prisma.valueSnapshot.deleteMany({ where: { date, profile } }),
    prisma.valueSnapshot.createMany({
      data: values.map((v) => ({
        date, profile, sleeperId: v.sleeperId, position: v.position,
        dynastyValue: v.dynastyValue, redraftValue: v.redraftValue,
        overallRank: v.overallRank, redraftRank: v.redraftRank,
        posRank: v.posRank, redraftPosRank: v.redraftPosRank,
        tier: v.tier, redraftTier: v.redraftTier,
        baselineFpg: Math.round(v.projection.mid[0] * 100) / 100,
        projection: {
          mid: round2(v.projection.mid), low: round2(v.projection.low), high: round2(v.projection.high),
          yearValues: round2(v.projection.yearValues), rate100: round2(v.projection.rate100),
          snap: round2(v.projection.snap), availability: round2(v.projection.availability),
        },
        details: v.details as object,
        reconstructed,
      })),
    }),
    prisma.pickValueSnapshot.deleteMany({ where: { date, profile } }),
    prisma.pickValueSnapshot.createMany({
      data: Object.entries(pickCurves).map(([season, vals]) => ({ date, profile, season, values: vals })),
    }),
  ]);
  await slimOldSnapshots(profile);
}

/**
 * Keep storage small: only the latest day's write-ups (comps, role, injury notes) are ever shown,
 * so older days keep values, ranks and projections (for history and 7/30-day changes) but drop details.
 */
export async function slimOldSnapshots(profile: string) {
  // Opt-in: permanently drops old write-ups, so it only runs when SLIM_SNAPSHOTS=1 is set.
  if (process.env.SLIM_SNAPSHOTS !== "1") return;
  const latest = await prisma.valueSnapshot.findFirst({ where: { profile }, orderBy: { date: "desc" }, select: { date: true } });
  if (!latest) return;
  await prisma.$executeRaw`UPDATE "ValueSnapshot" SET details = '{}'::jsonb
    WHERE profile = ${profile} AND date < ${latest.date} AND details <> '{}'::jsonb`;
}

function scoringForLeague(l: { scoringType: string; scoringSettings: unknown }, cfg: ModelConfig) {
  return l.scoringType === "POINTS" ? (l.scoringSettings as Record<string, number>) : cfg.defaultScoring;
}

function lineupForLeague(l: { slotCounts: unknown; totalRosters: number }, cfg: ModelConfig): Lineup {
  const slots = starterSlots((l.slotCounts ?? {}) as SlotCounts);
  return slots.length ? { slots, teams: l.totalRosters || cfg.formats.teams } : defaultLineup("1qb", cfg);
}

/** Profile id for default scoring in a given format. */
export const defaultProfile = (format: GameFormat) => (format === "superflex" ? "default-sf" : "default");

/** Format of a league (1QB or superflex) from its lineup. */
export function leagueFormatOf(l: { slotCounts: unknown }): GameFormat {
  return lineupFormat(starterSlots((l.slotCounts ?? {}) as SlotCounts));
}

/** Every value profile: default scoring in both formats, plus each league with its own scoring and lineup. */
async function allProfiles(cfg: ModelConfig) {
  const leagues = await prisma.league.findMany({ select: { id: true, scoringType: true, scoringSettings: true, slotCounts: true, totalRosters: true } });
  return [
    { profile: "default", scoring: cfg.defaultScoring, lineup: defaultLineup("1qb", cfg) },
    { profile: "default-sf", scoring: cfg.defaultScoring, lineup: defaultLineup("superflex", cfg) },
    ...leagues.map((l) => ({ profile: l.id, scoring: scoringForLeague(l, cfg), lineup: lineupForLeague(l, cfg) })),
  ];
}

/** Recompute every profile. */
export async function runModel(now = new Date()) {
  const cfg = await getModelConfig();
  const results: { profile: string; players: number; replacement: string; rookieClass: number }[] = [];
  for (const p of await allProfiles(cfg)) {
    const r = await computeValues(p.scoring, p.lineup, cfg, now);
    await writeSnapshot(p.profile, r, now);
    const rep = Object.entries(r.replacement).map(([k, v]) => `${k} ${v.toFixed(1)}`).join(", ");
    results.push({ profile: `${p.profile} (${lineupFormat(p.lineup.slots)})`, players: r.values.length, replacement: rep, rookieClass: r.rookieClass });
  }
  return results;
}

/** Recompute one league's profile (right after import so values show immediately). */
export async function runLeagueModel(leagueId: string, now = new Date()) {
  const cfg = await getModelConfig();
  const l = await prisma.league.findUnique({ where: { id: leagueId }, select: { scoringType: true, scoringSettings: true, slotCounts: true, totalRosters: true } });
  if (!l) return;
  if (!(await prisma.playerGameLog.findFirst({ select: { gsisId: true } }))) return; // no stats loaded yet
  const r = await computeValues(scoringForLeague(l, cfg), lineupForLeague(l, cfg), cfg, now);
  await writeSnapshot(leagueId, r, now);
}

/**
 * Rebuild daily snapshots for past dates that have none, from box scores up to each date.
 * Marked reconstructed (no injury or depth-chart history). Used to seed value history.
 */
export async function backfillHistory(fromDate: Date, toDate: Date, onDay?: (d: string) => void, stepDays = 1) {
  const cfg = await getModelConfig();
  const profiles = await allProfiles(cfg);
  for (let d = new Date(fromDate); d <= toDate; d = new Date(d.getTime() + stepDays * 86_400_000)) {
    const date = todayUtc(d);
    const asOfEnd = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 23, 59));
    for (const p of profiles) {
      const exists = await prisma.valueSnapshot.findFirst({ where: { profile: p.profile, date }, select: { date: true } });
      if (exists) continue;
      const r = await computeValues(p.scoring, p.lineup, cfg, asOfEnd, true);
      await writeSnapshot(p.profile, r, asOfEnd, true);
    }
    onDay?.(date.toISOString().slice(0, 10));
  }
}
