import { prisma } from "@/lib/db";
import { sleeper } from "./client";
import type { SleeperPlayer } from "./types";

const SYNC_KEY = "sleeper_players";
const MAX_AGE_MS = 24 * 60 * 60 * 1000;

export interface PlayerSyncResult {
  skipped: boolean;
  count: number;
  lastRunAt: Date;
}

function toInt(v: string | number | null | undefined): number | null {
  const n = Number(v);
  return v != null && v !== "" && Number.isFinite(n) && n > 0 ? Math.round(n) : null;
}

/** Normalize one Sleeper player into DB column values. Exported for tests. */
export function toPlayerRow(p: SleeperPlayer) {
  const first = p.first_name?.trim() ?? "";
  const last = p.last_name?.trim() ?? "";
  const birth = p.birth_date && /^\d{4}-\d{2}-\d{2}$/.test(p.birth_date) ? p.birth_date : null;
  return {
    sleeperId: p.player_id,
    fullName: p.full_name?.trim() || `${first} ${last}`.trim() || `Player ${p.player_id}`,
    firstName: first,
    lastName: last,
    team: p.team || null,
    position: p.position || null,
    fantasyPositions: (p.fantasy_positions ?? []).filter(Boolean),
    birthDate: birth,
    yearsExp: p.years_exp ?? null,
    status: p.status ?? null,
    injuryStatus: p.injury_status || null,
    active: Boolean(p.active),
    searchRank: p.search_rank ?? null,
    injuryBodyPart: p.injury_body_part || null,
    injuryNotes: p.injury_notes || null,
    injuryStartDate: p.injury_start_date && /^\d{4}-\d{2}-\d{2}/.test(p.injury_start_date) ? p.injury_start_date.slice(0, 10) : null,
    depthChartPosition: p.depth_chart_position || null,
    depthChartOrder: p.depth_chart_order ?? null,
    heightIn: toInt(p.height),
    weightLb: toInt(p.weight),
    jerseyNumber: p.number != null && p.number !== "" && Number.isFinite(Number(p.number)) ? Number(p.number) : null,
    sleeperGsisId: p.gsis_id?.trim() || null,
    espnId: toInt(p.espn_id),
    yahooId: toInt(p.yahoo_id),
    newsUpdatedAt: p.news_updated && Number.isFinite(Number(p.news_updated)) ? new Date(Number(p.news_updated)).toISOString() : null,
  };
}

/**
 * Refresh the Player table from Sleeper's /players/nfl.
 * Runs at most once per 24h unless `force` is set.
 */
export async function syncSleeperPlayers({ force = false } = {}): Promise<PlayerSyncResult> {
  const last = await prisma.syncLog.findUnique({ where: { key: SYNC_KEY } });
  if (!force && last?.status === "ok" && Date.now() - last.lastRunAt.getTime() < MAX_AGE_MS) {
    const count = await prisma.player.count();
    return { skipped: true, count, lastRunAt: last.lastRunAt };
  }

  const raw = await sleeper.allPlayers();
  const rows = Object.values(raw)
    .filter((p) => p && p.player_id)
    .map(toPlayerRow);

  // Bulk upsert in chunks via INSERT ... ON CONFLICT (2000+ rows; per-row upserts are slow remotely).
  const COLS = 25;

  // Injury history: record a row whenever a player's injury status / details change.
  const before = new Map(
    (await prisma.player.findMany({ select: { sleeperId: true, injuryStatus: true, injuryBodyPart: true, injuryNotes: true } }))
      .map((p) => [p.sleeperId, p]),
  );
  const events = rows
    .filter((r) => {
      const b = before.get(r.sleeperId);
      if (!b) return !!r.injuryStatus; // first time we see him: record only if injured
      return b.injuryStatus !== r.injuryStatus || b.injuryBodyPart !== r.injuryBodyPart || b.injuryNotes !== r.injuryNotes;
    })
    .map((r) => ({
      sleeperId: r.sleeperId,
      status: r.injuryStatus,
      bodyPart: r.injuryBodyPart,
      notes: r.injuryNotes,
      newsUpdatedAt: r.newsUpdatedAt ? new Date(r.newsUpdatedAt) : null,
    }));
  const CHUNK = 400;
  for (let i = 0; i < rows.length; i += CHUNK) {
    const chunk = rows.slice(i, i + CHUNK);
    const params: unknown[] = [];
    const values = chunk.map((r, idx) => {
      const b = idx * COLS;
      params.push(
        r.sleeperId, r.fullName, r.firstName, r.lastName, r.team, r.position,
        r.fantasyPositions, r.birthDate, r.yearsExp, r.status, r.injuryStatus,
        r.active, r.searchRank, r.injuryBodyPart, r.injuryNotes, r.injuryStartDate,
        r.depthChartPosition, r.depthChartOrder, r.heightIn, r.weightLb, r.newsUpdatedAt, r.jerseyNumber,
        r.sleeperGsisId, r.espnId, r.yahooId,
      );
      const ph = Array.from({ length: COLS }, (_, k) => `$${b + k + 1}`);
      ph[7] = `${ph[7]}::date`;
      ph[15] = `${ph[15]}::date`;
      ph[20] = `${ph[20]}::timestamp`;
      return `(${ph.join(",")}, now())`;
    });
    await prisma.$executeRawUnsafe(
      `INSERT INTO "Player" ("sleeperId","fullName","firstName","lastName","team","position",
         "fantasyPositions","birthDate","yearsExp","status","injuryStatus","active","searchRank","injuryBodyPart","injuryNotes","injuryStartDate",
         "depthChartPosition","depthChartOrder","heightIn","weightLb","newsUpdatedAt","jerseyNumber",
         "sleeperGsisId","espnId","yahooId","updatedAt")
       VALUES ${values.join(",")}
       ON CONFLICT ("sleeperId") DO UPDATE SET
         "fullName"=EXCLUDED."fullName","firstName"=EXCLUDED."firstName","lastName"=EXCLUDED."lastName",
         "team"=EXCLUDED."team","position"=EXCLUDED."position","fantasyPositions"=EXCLUDED."fantasyPositions",
         "birthDate"=EXCLUDED."birthDate","yearsExp"=EXCLUDED."yearsExp","status"=EXCLUDED."status",
         "injuryStatus"=EXCLUDED."injuryStatus","active"=EXCLUDED."active","searchRank"=EXCLUDED."searchRank",
         "injuryBodyPart"=EXCLUDED."injuryBodyPart","injuryNotes"=EXCLUDED."injuryNotes",
         "injuryStartDate"=EXCLUDED."injuryStartDate","depthChartPosition"=EXCLUDED."depthChartPosition",
         "depthChartOrder"=EXCLUDED."depthChartOrder","heightIn"=EXCLUDED."heightIn","weightLb"=EXCLUDED."weightLb",
         "newsUpdatedAt"=EXCLUDED."newsUpdatedAt","jerseyNumber"=EXCLUDED."jerseyNumber",
         "sleeperGsisId"=EXCLUDED."sleeperGsisId","espnId"=EXCLUDED."espnId","yahooId"=EXCLUDED."yahooId","updatedAt"=now()`,
      ...params,
    );
  }

  if (events.length) await prisma.injuryEvent.createMany({ data: events });

  const now = new Date();
  await prisma.syncLog.upsert({
    where: { key: SYNC_KEY },
    create: { key: SYNC_KEY, lastRunAt: now, status: "ok", detail: `${rows.length} players` },
    update: { lastRunAt: now, status: "ok", detail: `${rows.length} players` },
  });
  return { skipped: false, count: rows.length, lastRunAt: now };
}
