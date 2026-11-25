/**
 * Runs the value model against the database and writes daily snapshots.
 * Profiles: "default" (default scoring) and one per imported league.
 */
import type { ModelConfig } from "@/config/model";
import { prisma } from "@/lib/db";
import { ageFrom } from "@/lib/format";
import { featureScales, findComps, type FeatureKey, type SeasonFeatures, type Trajectory } from "./comps";
import { getModelConfig } from "./config";
import { calibrateWeeklyK, leagueFormat, lockInMultiplier, shrinkMultiplier, weeklyAvailability, type GameFormat } from "./lockin";
import { pickValueCurve } from "./picks";
import {
  ageCurveCumulative,
  baselineRate,
  longevityValue,
  projectPlayer,
  replacementLevel,
  roleMinutes,
  weightedValue,
  yearValues,
  type PlayerModelInput,
  type Projection,
  type SeasonSample,
} from "./projection";
import { assignTiers, normalize, POSITIONS, rankBy } from "./rankings";
import { fantasyPoints, fantasyPointsSql } from "./scoring-sql";
import { currentNbaSeason, previousSeasons, seasonStartYear } from "./season";

const seasonLabel = (y: number) => `${y}-${String(y + 1).slice(-2)}`;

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
  comps: { nbaId: number; name: string; season: string; age: number }[];
  role: {
    mpgNow: number;
    gamesStarted: number | null;
    gamesPlayed: number | null;
    depthPosition: string | null;
    depthOrder: number | null;
    blockers: string[];
  };
  injuryNote: string | null;
  /** Lock-In leagues only: weekly-score boost from choosing the best game, and weekly availability. */
  lockIn?: { multiplier: number; curve: number[]; weeklyAvailability: number; games: number } | null;
}

/** Map Sleeper's position to one of the five (used when ESPN has no primary position). */
export function primaryPositionOf(p: { primaryPosition: string | null; position: string | null; fantasyPositions: string[] }): string {
  if (p.primaryPosition && (POSITIONS as readonly string[]).includes(p.primaryPosition)) return p.primaryPosition;
  if (p.position && (POSITIONS as readonly string[]).includes(p.position)) return p.position;
  if (p.position === "G") return p.fantasyPositions.includes("PG") ? "PG" : "SG";
  if (p.position === "F") return p.fantasyPositions.includes("SF") ? "SF" : "PF";
  return p.fantasyPositions.find((x) => (POSITIONS as readonly string[]).includes(x)) ?? "SF";
}

/** Historical + current player-season features under a scoring map. */
/** Options for re-running the model as of a past date (history reconstruction). */
export interface AsOf {
  date: Date; // only box scores on or before this date are used
  season: string; // the season in progress on that date
}

/**
 * The in-progress season's totals as of a date, rebuilt from box scores (season-stat rows are
 * season-to-date as of today, which would leak the future). Usage rate isn't in box scores, so the
 * current row's usage is kept.
 */
async function currentSeasonAsOf(stats: Awaited<ReturnType<typeof prisma.playerSeasonStats.findMany>>, asOf: AsOf) {
  const agg = await prisma.$queryRawUnsafe<
    { nbaId: number; gp: number; min: number; fgm: number; fga: number; fg3m: number; fg3a: number; ftm: number; fta: number;
      oreb: number; dreb: number; reb: number; ast: number; stl: number; blk: number; tov: number; pf: number; pts: number; dd2: number; td3: number }[]
  >(
    `SELECT "nbaId", COUNT(*)::int gp, SUM(min)::float8 min, SUM(fgm)::int fgm, SUM(fga)::int fga, SUM(fg3m)::int fg3m,
            SUM(fg3a)::int fg3a, SUM(ftm)::int ftm, SUM(fta)::int fta, SUM(oreb)::int oreb, SUM(dreb)::int dreb,
            SUM(reb)::int reb, SUM(ast)::int ast, SUM(stl)::int stl, SUM(blk)::int blk, SUM(tov)::int tov,
            SUM(pf)::int pf, SUM(pts)::int pts, SUM(dd2)::int dd2, SUM(td3)::int td3
     FROM "PlayerGameLog" WHERE season = $1 AND "gameDate" <= $2 AND min > 0 GROUP BY "nbaId"`,
    asOf.season,
    asOf.date,
  );
  const byId = new Map(agg.map((a) => [a.nbaId, a]));
  return stats.flatMap((s) => {
    if (s.season !== asOf.season) return [s];
    const a = byId.get(s.nbaId);
    if (!a) return [];
    const ts = a.fga + 0.44 * a.fta > 0 ? a.pts / (2 * (a.fga + 0.44 * a.fta)) : s.tsPct;
    return [{ ...s, ...a, gs: 0, tsPct: ts }];
  });
}

async function loadFeatures(scoring: Record<string, number>, cfg: ModelConfig, asOf?: AsOf) {
  const [rawStats, bios, combine] = await Promise.all([
    prisma.playerSeasonStats.findMany(),
    prisma.nbaPlayer.findMany({ select: { nbaId: true, fullName: true, heightIn: true, weightLb: true, draftYear: true, draftRound: true, draftNumber: true } }),
    prisma.draftCombine.findMany({ select: { nbaId: true, wingspan: true, heightNoShoes: true } }),
  ]);
  const stats = asOf ? await currentSeasonAsOf(rawStats, asOf) : rawStats;
  const bio = new Map(bios.map((b) => [b.nbaId, b]));
  const wing = new Map(
    combine.filter((c) => c.wingspan && c.heightNoShoes).map((c) => [c.nbaId, c.wingspan! - c.heightNoShoes!]),
  );
  const firstYear = new Map<number, number>();
  for (const s of stats) {
    const y = seasonStartYear(s.season);
    firstYear.set(s.nbaId, Math.min(firstYear.get(s.nbaId) ?? y, y));
  }

  const history = new Map<number, Map<number, SeasonFeatures>>();
  const pool: SeasonFeatures[] = [];
  const rookiePool: SeasonFeatures[] = [];
  for (const s of stats) {
    if (s.age == null || s.min <= 0) continue;
    const b = bio.get(s.nbaId);
    const per36 = (v: number) => (v / s.min) * 36;
    const fp = fantasyPoints(s, scoring);
    const y = seasonStartYear(s.season);
    const pick = b?.draftRound && b.draftNumber ? b.draftNumber : null;
    const f: SeasonFeatures = {
      nbaId: s.nbaId, name: b?.fullName ?? String(s.nbaId), year: y, age: s.age, minutes: s.min,
      mpg: s.gp ? s.min / s.gp : 0, fp36: per36(fp), pts36: per36(s.pts), reb36: per36(s.reb), ast36: per36(s.ast),
      stl36: per36(s.stl), blk36: per36(s.blk), fg3a36: per36(s.fg3a), fta36: per36(s.fta), tov36: per36(s.tov),
      usg: s.usgPct, ts: s.tsPct, heightIn: b?.heightIn ?? null, weightLb: b?.weightLb ?? null,
      wingspanPlus: wing.get(s.nbaId) ?? null, pick,
      rookie: firstYear.get(s.nbaId) === y && (b?.draftYear == null || b.draftYear >= y - 1),
    };
    if (!history.has(s.nbaId)) history.set(s.nbaId, new Map());
    history.get(s.nbaId)!.set(y, f);
    if (s.min >= cfg.comps.minBaseMinutes) pool.push(f);
    if (f.rookie) rookiePool.push(f);
  }
  return { history, pool, rookiePool, bio, wing, stats };
}

/** Per-player per-season FP/G under a scoring map, from game logs (exact, incl. bonuses). */
async function loadSamples(scoring: Record<string, number>, seasons: string[], asOfDate = new Date("2999-01-01")) {
  const { sql } = fantasyPointsSql(scoring);
  const rows = await prisma.$queryRawUnsafe<{ nbaId: number; season: string; gp: number; fp: number; min: number; usgPct: number | null }[]>(
    `SELECT g."nbaId", g.season, COUNT(*)::int AS gp, SUM(${sql})::float8 AS fp,
            SUM(g.min)::float8 AS min, MAX(s."usgPct") AS "usgPct"
     FROM "PlayerGameLog" g
     LEFT JOIN "PlayerSeasonStats" s ON s."nbaId" = g."nbaId" AND s.season = g.season
     WHERE g.season = ANY($1) AND g.min > 0 AND g."gameDate" <= $2
     GROUP BY g."nbaId", g.season`,
    seasons,
    asOfDate,
  );
  const teamGames = await prisma.$queryRawUnsafe<{ season: string; games: number }[]>(
    `SELECT season, MAX(n)::int AS games FROM (
       SELECT season, team, COUNT(DISTINCT "gameId") AS n FROM "PlayerGameLog"
       WHERE season = ANY($1) AND "gameDate" <= $2 GROUP BY season, team) t GROUP BY season`,
    seasons,
    asOfDate,
  );
  const gamesBySeason = new Map(teamGames.map((t) => [t.season, t.games]));
  const byPlayer = new Map<number, Map<string, (typeof rows)[number]>>();
  for (const r of rows) {
    if (!byPlayer.has(r.nbaId)) byPlayer.set(r.nbaId, new Map());
    byPlayer.get(r.nbaId)!.set(r.season, r);
  }
  return { byPlayer, gamesBySeason };
}

/** Weighted mean of comps' base-season rate and minutes (rookie prior). */
function rookiePriorFrom(t: Trajectory, history: Map<number, Map<number, SeasonFeatures>>) {
  let r = 0, rw = 0, m = 0, mw = 0;
  for (const c of t.comps) {
    const s = history.get(c.nbaId)?.get(c.year);
    if (!s) continue;
    m += c.weight * s.mpg;
    mw += c.weight;
    if (s.minutes >= 100) {
      r += c.weight * s.fp36;
      rw += c.weight;
    }
  }
  return rw && mw ? { rate36: r / rw, mpg: m / mw } : null;
}

/**
 * @param now           the "today" of the run (ages, current season)
 * @param reconstructed rebuild values as of `now` from box scores up to that date; current injuries
 *                      are ignored because we don't know past injury status
 */
export async function computeValues(
  scoring: Record<string, number>,
  cfg: ModelConfig,
  now = new Date(),
  reconstructed = false,
  format: GameFormat = "standard",
) {
  const current = currentNbaSeason(now);
  const startYear = seasonStartYear(current);
  const lastCompleted = startYear - 1;
  const prior = previousSeasons(current, 2);
  const seasons = [current, ...prior];
  const horizon = cfg.value.yearWeights.length - 1;
  const ageRef = new Date(Date.UTC(startYear + 1, 1, 1)); // NBA reports age as of Feb 1

  const [{ history, pool, rookiePool, bio, wing, stats }, { byPlayer, gamesBySeason }] = await Promise.all([
    loadFeatures(scoring, cfg, reconstructed ? { date: now, season: current } : undefined),
    loadSamples(scoring, seasons, reconstructed ? now : undefined),
  ]);
  const statKeys = Object.keys(cfg.comps.statWeights) as FeatureKey[];
  const rookieKeys = Object.keys(cfg.comps.rookieWeights) as FeatureKey[];
  const statScales = featureScales(pool, statKeys);
  const rookieScales = featureScales(rookiePool, rookieKeys);
  const gsBy = new Map(stats.map((s) => [`${s.nbaId}|${s.season}`, s]));

  const players = await prisma.player.findMany({
    where: { active: true, nbaId: { not: null } },
    select: {
      sleeperId: true, nbaId: true, fullName: true, fantasyPositions: true, position: true, primaryPosition: true,
      birthDate: true, draftPick: true, draftRound: true, draftYear: true, team: true, depthChartOrder: true,
      depthChartPosition: true, injuryStatus: true, injuryBodyPart: true, injuryNotes: true,
    },
  });

  const toSample = (r: { gp: number; fp: number; min: number; usgPct: number | null } | undefined, season: string): SeasonSample | null =>
    r && r.gp > 0
      ? { season, gp: r.gp, fpg: r.fp / r.gp, mpg: r.min / r.gp, usgPct: r.usgPct, teamGames: season === current ? (gamesBySeason.get(season) ?? r.gp) : 82 }
      : null;

  // ---- Pass 1: inputs, comps, current rate & role ----
  type Entry = { p: (typeof players)[number]; input: PlayerModelInput; position: string; compSource: PlayerDetails["compSource"] };
  const entries: Entry[] = [];
  for (const p of players) {
    const samples = byPlayer.get(p.nbaId!);
    const cur = toSample(samples?.get(current), current);
    const previous = prior.map((s) => toSample(samples?.get(s), s)).filter((s): s is SeasonSample => !!s);
    const isRookie = (p.draftYear ?? 0) >= startYear;
    if (!cur && !previous.some((s) => s.season === prior[0]) && !isRookie) continue;

    const age = ageFrom(p.birthDate, now) ?? 26;
    const ageAtRef = ageFrom(p.birthDate, ageRef) ?? age;
    const b = bio.get(p.nbaId!);
    const pick = p.draftRound && p.draftPick ? p.draftPick : null;

    // Profile for comps: current season (double weight) + last season, from season totals.
    const curS = gsBy.get(`${p.nbaId}|${current}`);
    const lastS = gsBy.get(`${p.nbaId}|${prior[0]}`);
    const minutes = (curS?.min ?? 0) + (lastS?.min ?? 0);
    let trajectory: Trajectory | null = null;
    let rookiePrior: PlayerModelInput["rookiePrior"] = null;
    let compSource: PlayerDetails["compSource"] = "none";
    const bioFeatures = {
      nbaId: p.nbaId!, name: p.fullName, year: startYear, age: ageAtRef, heightIn: b?.heightIn ?? null,
      weightLb: b?.weightLb ?? null, wingspanPlus: wing.get(p.nbaId!) ?? null, pick, rookie: isRookie,
    };

    if (minutes >= cfg.comps.rookieMinutesThreshold) {
      const tot = (k: "min" | "gp" | "pts" | "reb" | "ast" | "stl" | "blk" | "fg3a" | "fta" | "tov") =>
        2 * (curS?.[k] ?? 0) + (lastS?.[k] ?? 0);
      const m = tot("min");
      const fpTot = 2 * (curS ? fantasyPoints(curS, scoring) : 0) + (lastS ? fantasyPoints(lastS, scoring) : 0);
      const target: SeasonFeatures = {
        ...bioFeatures, minutes: m, mpg: tot("gp") ? m / tot("gp") : 0, fp36: (fpTot / m) * 36,
        pts36: (tot("pts") / m) * 36, reb36: (tot("reb") / m) * 36, ast36: (tot("ast") / m) * 36,
        stl36: (tot("stl") / m) * 36, blk36: (tot("blk") / m) * 36, fg3a36: (tot("fg3a") / m) * 36,
        fta36: (tot("fta") / m) * 36, tov36: (tot("tov") / m) * 36,
        usg: curS?.usgPct ?? lastS?.usgPct ?? null, ts: curS?.tsPct ?? lastS?.tsPct ?? null,
      };
      trajectory = findComps({ target, pool, history, weights: cfg.comps.statWeights, scales: statScales, lastCompletedYear: lastCompleted, horizon, cfg: cfg.comps, ageCurve: (a, y) => ageCurveCumulative(a, y, cfg) });
      compSource = "stats";
    } else {
      const target = { ...bioFeatures, minutes: 0, mpg: 0, fp36: 0, pts36: 0, reb36: 0, ast36: 0, stl36: 0, blk36: 0, fg3a36: 0, fta36: 0, tov36: 0, usg: null, ts: null } as SeasonFeatures;
      trajectory = findComps({ target, pool: rookiePool, history, weights: cfg.comps.rookieWeights, scales: rookieScales, lastCompletedYear: lastCompleted, horizon, cfg: cfg.comps, ageCurve: (a, y) => ageCurveCumulative(a, y, cfg) });
      rookiePrior = rookiePriorFrom(trajectory, history);
      compSource = "rookie";
    }
    if (trajectory && trajectory.comps.length === 0) {
      trajectory = null;
      compSource = "none";
    }

    entries.push({
      p,
      position: primaryPositionOf(p),
      compSource,
      input: {
        sleeperId: p.sleeperId, age, draftPick: pick, current: cur, previous,
        depthOrder: p.depthChartOrder, logjamBlockers: 0,
        injury: reconstructed
          ? { status: null, bodyPart: null, notes: null }
          : { status: p.injuryStatus, bodyPart: p.injuryBodyPart, notes: p.injuryNotes },
        trajectory, rookiePrior,
        talentMultiplier: cfg.scoutingAdjustments[p.sleeperId] ?? 1,
      },
    });
  }

  // Prior rate for veterans with thin samples: the rate of the ~replacement-level rotation player.
  const establishedRates = entries
    .filter((e) => [e.input.current, ...e.input.previous].reduce((n, s) => n + (s ? s.gp * s.mpg : 0), 0) >= 500)
    .map((e) => baselineRate(e.input, 0, { ...cfg, baseline: { ...cfg.baseline, priorMinutes: 0 } }));
  const priorRate = replacementLevel(establishedRates, Math.round(establishedRates.length * 0.6));

  // ---- Pass 2: positional logjam on each NBA team ----
  const now1 = entries.map((e) => ({ e, rate: baselineRate(e.input, priorRate, cfg), mpg: roleMinutes(e.input, cfg) }));
  const blockersOf = new Map<string, string[]>();
  for (const a of now1) {
    const blockers = now1.filter(
      (b) =>
        b !== a && b.e.p.team && b.e.p.team === a.e.p.team && b.e.position === a.e.position &&
        b.e.input.age <= cfg.logjam.maxAge && b.mpg >= cfg.logjam.minMpg && b.rate >= a.rate && b.mpg > a.mpg,
    );
    a.e.input.logjamBlockers = blockers.length;
    blockersOf.set(a.e.p.sleeperId, blockers.map((b) => b.e.p.fullName));
  }

  // ---- Projections, replacement level, values ----
  const projected = entries.map((e) => ({ e, proj: projectPlayer(e.input, priorRate, cfg) }));

  // ---- Lock-In: one game per player per week counts (the best one, if locked optimally) ----
  const lockInBy = new Map<string, NonNullable<PlayerDetails["lockIn"]>>();
  if (format === "lockin") {
    const lk = await lockInInputs(scoring, [current, prior[0]], current, reconstructed ? now : undefined);
    const n = cfg.lockIn.gamesPerWeek;
    // League-typical multiplier / curve (players with solid samples) for shrinking small samples.
    const solid = [...lk.rel.entries()].filter(([, r]) => r.length >= 30);
    const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] ?? 1;
    const typical = median(solid.map(([, r]) => lockInMultiplier(r, n)));
    const typicalCurve = [1, 2, 3, 4, 5].map((k) => median(solid.map(([, r]) => lockInMultiplier(r, k))));
    for (const { e, proj } of projected) {
      const rel = lk.rel.get(e.p.nbaId!) ?? [];
      const g = rel.length;
      const mult = g ? shrinkMultiplier(lockInMultiplier(rel, n), typical, g, cfg.lockIn.priorGames) : typical;
      const curve = typicalCurve.map((t, i) => (g ? shrinkMultiplier(lockInMultiplier(rel, i + 1), t, g, cfg.lockIn.priorGames) : t));
      proj.mid = proj.mid.map((m) => m * mult);
      proj.low = proj.low.map((m) => m * mult);
      proj.high = proj.high.map((m) => m * mult);
      proj.availability = proj.availability.map((a) => weeklyAvailability(a, lk.k));
      lockInBy.set(e.p.sleeperId, {
        multiplier: Math.round(mult * 1000) / 1000,
        curve: curve.map((c) => Math.round(c * 1000) / 1000),
        weeklyAvailability: Math.round(proj.availability[0] * 1000) / 1000,
        games: g,
      });
    }
  }

  const replacement = replacementLevel(projected.map((x) => x.proj.mid[0]), cfg.value.replacementRank);
  const weights = cfg.value.yearWeights;
  const computed = projected.map(({ e, proj }) => {
    const yv = yearValues(proj, replacement, cfg);
    const dynastyRaw = weightedValue(yv, weights) + longevityValue(yv, e.input.age, cfg);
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
  const dynTiers = new Map(dynSorted.map((r, i, arr) => [r, assignTiers(arr.map((x) => x.dynastyValue), cfg)[i]]));
  const tiersD = assignTiers(dynSorted.map((x) => x.dynastyValue), cfg);
  const tiersR = assignTiers(redSorted.map((x) => x.redraftValue), cfg);
  dynSorted.forEach((r, i) => dynTiers.set(r, tiersD[i]));
  const redTiers = new Map(redSorted.map((r, i) => [r, tiersR[i]]));

  const values: PlayerValue[] = rows.map((r) => {
    const curS = gsBy.get(`${r.e.p.nbaId}|${current}`);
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
        comps: (t?.comps ?? []).slice(0, 6).map((c) => ({ nbaId: c.nbaId, name: c.name, season: seasonLabel(c.year), age: c.age })),
        role: {
          mpgNow: Math.round(r.projection.mpg[0] * 10) / 10,
          gamesStarted: curS?.gs ?? null,
          gamesPlayed: curS?.gp ?? null,
          depthPosition: r.e.p.depthChartPosition,
          depthOrder: r.e.p.depthChartOrder,
          blockers: blockersOf.get(r.e.p.sleeperId) ?? [],
        },
        injuryNote: r.projection.injuryNote,
        lockIn: lockInBy.get(r.e.p.sleeperId) ?? null,
      },
    };
  });

  // Pick values: built from the real values of the current rookie class.
  const rookieValues = values
    .filter((v) => (players.find((p) => p.sleeperId === v.sleeperId)?.draftYear ?? 0) >= startYear)
    .map((v) => v.dynastyValue);
  const curve = pickValueCurve(rookieValues, 60, cfg);
  const pickCurves: Record<string, number[]> = {};
  for (let i = 1; i <= cfg.picks.seasonsAhead; i++) {
    const season = String(startYear + i);
    const mult = (cfg.picks.classStrength[season] ?? 1) * (cfg.picks.yearDiscount[i - 1] ?? cfg.picks.yearDiscount.at(-1) ?? 1);
    pickCurves[season] = curve.map((v) => Math.round(v * mult));
  }

  return { values, replacement, season: current, pickCurves, rookieClass: rookieValues.length };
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
          yearValues: round2(v.projection.yearValues), rate36: round2(v.projection.rate36),
          mpg: round2(v.projection.mpg), availability: round2(v.projection.availability),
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
 * Roughly halves daily growth, which keeps a free hosted database from filling up.
 */
export async function slimOldSnapshots(profile: string) {
  // Opt-in: permanently drops old write-ups, so it only runs when SLIM_SNAPSHOTS=1 is set.
  if (process.env.SLIM_SNAPSHOTS !== "1") return;
  const latest = await prisma.valueSnapshot.findFirst({ where: { profile }, orderBy: { date: "desc" }, select: { date: true } });
  if (!latest) return;
  await prisma.$executeRaw`UPDATE "ValueSnapshot" SET details = '{}'::jsonb
    WHERE profile = ${profile} AND date < ${latest.date} AND details <> '{}'::jsonb`;
}

async function scoringForLeague(l: { scoringType: string; scoringSettings: unknown }, cfg: ModelConfig) {
  // Category leagues use default points values until the category model lands.
  return l.scoringType === "POINTS" ? (l.scoringSettings as Record<string, number>) : cfg.defaultScoring;
}

/** Profile id for default scoring in a given format. */
export const defaultProfile = (format: GameFormat) => (format === "lockin" ? "default-lockin" : "default");

/** Every value profile: default scoring in both formats, plus each league with its own scoring and format. */
async function allProfiles(cfg: ModelConfig) {
  const leagues = await prisma.league.findMany({ select: { id: true, scoringType: true, scoringSettings: true, settings: true } });
  return [
    { profile: "default", scoring: cfg.defaultScoring, format: "standard" as GameFormat },
    { profile: "default-lockin", scoring: cfg.defaultScoring, format: "lockin" as GameFormat },
    ...(await Promise.all(
      leagues.map(async (l) => ({
        profile: l.id,
        scoring: await scoringForLeague(l, cfg),
        format: leagueFormat(l.settings as Record<string, unknown>),
      })),
    )),
  ];
}

/** Recompute every profile. */
export async function runModel(now = new Date()) {
  const cfg = await getModelConfig();
  const results: { profile: string; players: number; replacement: number; rookieClass: number }[] = [];
  for (const p of await allProfiles(cfg)) {
    const r = await computeValues(p.scoring, cfg, now, false, p.format);
    await writeSnapshot(p.profile, r, now);
    results.push({ profile: `${p.profile} (${p.format})`, players: r.values.length, replacement: r.replacement, rookieClass: r.rookieClass });
  }
  return results;
}

/** Recompute one league's profile (right after import so values show immediately). */
export async function runLeagueModel(leagueId: string, now = new Date()) {
  const cfg = await getModelConfig();
  const l = await prisma.league.findUnique({ where: { id: leagueId }, select: { scoringType: true, scoringSettings: true, settings: true } });
  if (!l) return;
  if (!(await prisma.playerGameLog.findFirst({ select: { nbaId: true } }))) return; // no stats loaded yet
  const r = await computeValues(await scoringForLeague(l, cfg), cfg, now, false, leagueFormat(l.settings as Record<string, unknown>));
  await writeSnapshot(leagueId, r, now);
}

/**
 * Rebuild daily snapshots for past dates that have none, from box scores up to each date.
 * Marked reconstructed (no injury or depth-chart history). Used to seed value history.
 */
export async function backfillHistory(fromDate: Date, toDate: Date, onDay?: (d: string) => void) {
  const cfg = await getModelConfig();
  const profiles = await allProfiles(cfg);
  for (let d = new Date(fromDate); d <= toDate; d = new Date(d.getTime() + 86_400_000)) {
    const date = todayUtc(d);
    const asOfEnd = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 23, 59));
    for (const p of profiles) {
      const exists = await prisma.valueSnapshot.findFirst({ where: { profile: p.profile, date }, select: { date: true } });
      if (exists) continue;
      const r = await computeValues(p.scoring, cfg, asOfEnd, true, p.format);
      await writeSnapshot(p.profile, r, asOfEnd, true);
    }
    onDay?.(date.toISOString().slice(0, 10));
  }
}

/**
 * Lock-In inputs: each player's game scores relative to his own average (current + last season),
 * and k for weekly availability, calibrated from real weeks (Mon–Sun) of last season.
 */
async function lockInInputs(scoring: Record<string, number>, seasons: string[], current: string, asOf?: Date) {
  const { sql } = fantasyPointsSql(scoring);
  const rows = await prisma.$queryRawUnsafe<{ nbaId: number; season: string; team: string; gameDate: Date; fp: number }[]>(
    `SELECT g."nbaId", g.season, g.team, g."gameDate", (${sql})::float8 AS fp
     FROM "PlayerGameLog" g WHERE g.season = ANY($1) AND g.min > 0 AND g."gameDate" <= $2`,
    seasons,
    asOf ?? new Date("2999-01-01"),
  );
  const byPlayer = new Map<number, number[]>();
  for (const r of rows) {
    const list = byPlayer.get(r.nbaId) ?? [];
    list.push(r.fp);
    byPlayer.set(r.nbaId, list);
  }
  const rel = new Map<number, number[]>();
  for (const [id, fps] of byPlayer) {
    const mean = fps.reduce((a, b) => a + b, 0) / fps.length;
    if (mean > 0) rel.set(id, fps.map((x) => x / mean));
  }

  // Calibrate weekly availability from last season: games share vs share of weeks with at least one game.
  const monday = (d: Date) => {
    const x = new Date(d);
    x.setUTCDate(x.getUTCDate() - ((x.getUTCDay() + 6) % 7));
    return x.toISOString().slice(0, 10);
  };
  const teamWeeks = new Map<string, Set<string>>();
  const playerWeeks = new Map<number, { team: string; weeks: Set<string>; games: number }>();
  for (const r of rows) {
    if (r.season === current) continue;
    const w = monday(r.gameDate);
    if (!teamWeeks.has(r.team)) teamWeeks.set(r.team, new Set());
    teamWeeks.get(r.team)!.add(w);
    const p = playerWeeks.get(r.nbaId) ?? { team: r.team, weeks: new Set<string>(), games: 0 };
    p.weeks.add(w);
    p.games++;
    playerWeeks.set(r.nbaId, p);
  }
  const pairs = [...playerWeeks.values()]
    .filter((p) => p.games >= 20)
    .map((p) => ({ gameShare: Math.min(1, p.games / 82), weekShare: Math.min(1, p.weeks.size / Math.max(1, teamWeeks.get(p.team)?.size ?? 25)) }));
  return { rel, k: calibrateWeeklyK(pairs) };
}
