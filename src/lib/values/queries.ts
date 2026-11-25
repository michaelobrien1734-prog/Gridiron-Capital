/** Read-side queries over ValueSnapshot for rankings, player, league and trade pages. */
import { MODEL_CONFIG } from "@/config/model";
import { prisma } from "@/lib/db";
import { ageFrom } from "@/lib/format";
import type { PlayerDetails } from "@/lib/model/run";
import { currentNbaSeason, seasonStartYear } from "@/lib/model/season";

export type Mode = "dynasty" | "redraft";

export interface ProjectionJson {
  mid: number[];
  low: number[];
  high: number[];
  yearValues: number[];
  rate36: number[];
  mpg: number[];
  availability: number[];
}

export interface RankedPlayer {
  sleeperId: string;
  nbaId: number | null;
  name: string;
  team: string | null;
  position: string; // primary
  positions: string[]; // all eligible
  age: number | null;
  injuryStatus: string | null;
  isRookie: boolean;
  dynastyValue: number;
  redraftValue: number;
  overallRank: number;
  redraftRank: number;
  posRank: number;
  redraftPosRank: number;
  tier: number;
  redraftTier: number;
  projection: ProjectionJson;
  details: PlayerDetails;
  change7: number | null;
  change30: number | null;
}

export async function latestSnapshotDate(profile: string): Promise<Date | null> {
  const row = await prisma.valueSnapshot.findFirst({ where: { profile }, orderBy: { date: "desc" }, select: { date: true } });
  return row?.date ?? null;
}

/** Use the league's profile if it has snapshots, else default. */
export async function resolveProfile(leagueId?: string | null): Promise<string> {
  if (leagueId && (await latestSnapshotDate(leagueId))) return leagueId;
  return "default";
}

const daysBefore = (d: Date, days: number) => new Date(d.getTime() - days * 86_400_000);

/** Values at the latest snapshot on or before `date`. */
async function valuesAsOf(profile: string, date: Date, mode: Mode) {
  const snap = await prisma.valueSnapshot.findFirst({
    where: { profile, date: { lte: date } },
    orderBy: { date: "desc" },
    select: { date: true },
  });
  if (!snap) return null;
  const rows = await prisma.valueSnapshot.findMany({
    where: { profile, date: snap.date },
    select: { sleeperId: true, dynastyValue: true, redraftValue: true },
  });
  return new Map(rows.map((r) => [r.sleeperId, mode === "dynasty" ? r.dynastyValue : r.redraftValue]));
}

export async function getRankings(profile: string, mode: Mode = "dynasty"): Promise<{ date: Date | null; players: RankedPlayer[] }> {
  const date = await latestSnapshotDate(profile);
  if (!date) return { date: null, players: [] };
  const N = MODEL_CONFIG.rankings.rankedPlayerCount;
  const [rows, week, month] = await Promise.all([
    prisma.valueSnapshot.findMany({
      where: { profile, date, ...(mode === "dynasty" ? { overallRank: { lte: N } } : { redraftRank: { lte: N } }) },
      orderBy: mode === "dynasty" ? { overallRank: "asc" } : { redraftRank: "asc" },
    }),
    valuesAsOf(profile, daysBefore(date, 7), mode),
    valuesAsOf(profile, daysBefore(date, 30), mode),
  ]);
  const players = await prisma.player.findMany({ where: { sleeperId: { in: rows.map((r) => r.sleeperId) } } });
  const byId = new Map(players.map((p) => [p.sleeperId, p]));
  const rookieYear = seasonStartYear(currentNbaSeason());

  return {
    date,
    players: rows.map((r) => {
      const p = byId.get(r.sleeperId)!;
      const value = mode === "dynasty" ? r.dynastyValue : r.redraftValue;
      const change = (m: Map<string, number> | null) => {
        const prev = m?.get(r.sleeperId);
        return prev == null ? null : value - prev;
      };
      return {
        sleeperId: r.sleeperId,
        nbaId: p.nbaId,
        name: p.fullName,
        team: p.team,
        position: r.position,
        positions: p.fantasyPositions,
        age: ageFrom(p.birthDate),
        injuryStatus: p.injuryStatus,
        isRookie: (p.draftYear ?? 0) >= rookieYear || p.yearsExp === 0,
        dynastyValue: r.dynastyValue,
        redraftValue: r.redraftValue,
        overallRank: r.overallRank,
        redraftRank: r.redraftRank,
        posRank: r.posRank,
        redraftPosRank: r.redraftPosRank,
        tier: r.tier,
        redraftTier: r.redraftTier,
        projection: r.projection as unknown as ProjectionJson,
        details: r.details as unknown as PlayerDetails,
        change7: change(week),
        change30: change(month),
      };
    }),
  };
}

export interface ValueRow {
  sleeperId: string;
  position: string;
  dynastyValue: number;
  redraftValue: number;
  overallRank: number;
  redraftRank: number;
  posRank: number;
  tier: number;
  yearValues: number[];
  mid: number[];
  availability: number[];
  /** Lock-In profiles only */
  lockIn: { multiplier: number; curve: number[]; weeklyAvailability: number } | null;
}

/** sleeperId -> current values for a profile (league, team and trade pages). */
export async function valueMap(profile: string): Promise<Map<string, ValueRow>> {
  const date = await latestSnapshotDate(profile);
  if (!date) return new Map();
  const rows = await prisma.valueSnapshot.findMany({
    where: { profile, date },
    select: { sleeperId: true, position: true, dynastyValue: true, redraftValue: true, overallRank: true, redraftRank: true, posRank: true, tier: true, projection: true, details: true },
  });
  return new Map(
    rows.map((r) => {
      const proj = r.projection as unknown as ProjectionJson;
      const { details, ...rest } = r;
      const lockIn = (details as { lockIn?: ValueRow["lockIn"] } | null)?.lockIn ?? null;
      return [r.sleeperId, { ...rest, yearValues: proj.yearValues, mid: proj.mid, availability: proj.availability, lockIn }];
    }),
  );
}

/** Pick value curves (value per overall rookie-draft pick) by draft season. */
export async function pickCurves(profile: string): Promise<Record<string, number[]>> {
  const date = await latestSnapshotDate(profile);
  if (!date) return {};
  const rows = await prisma.pickValueSnapshot.findMany({ where: { profile, date } });
  return Object.fromEntries(rows.map((r) => [r.season, r.values as number[]]));
}

export async function playerHistory(profile: string, sleeperId: string) {
  return prisma.valueSnapshot.findMany({
    where: { profile, sleeperId },
    orderBy: { date: "asc" },
    select: { date: true, overallRank: true, dynastyValue: true, redraftRank: true, reconstructed: true },
  });
}
