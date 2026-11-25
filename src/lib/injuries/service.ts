/** Injury Impact Tracker data (reads our DB only). */
import { MODEL_CONFIG } from "@/config/model";
import { prisma } from "@/lib/db";
import { fantasyPoints } from "@/lib/model/scoring-sql";
import { currentNbaSeason } from "@/lib/model/season";
import { resolveProfile, valueMap } from "@/lib/values/queries";
import { depthChartBeneficiaries, severity, withWithoutSplits, type TeamGameLine } from "./impact";

const MIN_GAMES_WITHOUT = 2;

export async function injuryReport(leagueId: string | null) {
  const season = currentNbaSeason();
  const profile = await resolveProfile(leagueId);
  const [values, league] = await Promise.all([
    valueMap(profile),
    leagueId ? prisma.league.findUnique({ where: { id: leagueId }, include: { users: true, rosters: { include: { players: true } } } }) : null,
  ]);
  const scoring =
    league && league.scoringType === "POINTS" ? (league.scoringSettings as Record<string, number>) : MODEL_CONFIG.defaultScoring;

  const injured = await prisma.player.findMany({
    where: { active: true, team: { not: null }, nbaId: { not: null }, injuryStatus: { not: null } },
  });
  const teams = [...new Set(injured.map((p) => p.team!))];
  const teamPlayers = await prisma.player.findMany({
    where: { active: true, team: { in: teams }, nbaId: { not: null } },
    select: {
      sleeperId: true, nbaId: true, fullName: true, team: true, fantasyPositions: true, primaryPosition: true,
      depthChartPosition: true, depthChartOrder: true, injuryStatus: true,
    },
  });
  const sleeperByNba = new Map(teamPlayers.map((p) => [p.nbaId!, p.sleeperId]));
  const logs = await prisma.playerGameLog.findMany({ where: { season, team: { in: teams } } });

  // Ownership in the selected league.
  const ownerOf = new Map<string, string>();
  if (league) {
    const userBy = new Map(league.users.map((u) => [u.userId, u]));
    for (const r of league.rosters) {
      const u = r.ownerId ? userBy.get(r.ownerId) : undefined;
      for (const p of r.players) ownerOf.set(p.playerId, u?.teamName || u?.displayName || `Team ${r.rosterId}`);
    }
  }

  // First time we observed the current status (from our daily syncs).
  const events = await prisma.injuryEvent.findMany({
    where: { sleeperId: { in: injured.map((p) => p.sleeperId) } },
    orderBy: { observedAt: "asc" },
  });
  const firstSeen = new Map<string, Date>();
  for (const e of events) {
    const p = injured.find((x) => x.sleeperId === e.sleeperId);
    if (p && e.status === p.injuryStatus && !firstSeen.has(e.sleeperId)) firstSeen.set(e.sleeperId, e.observedAt);
  }

  const rows = injured.map((p) => {
    const teamLogs = logs.filter((l) => l.team === p.team);
    const lines: TeamGameLine[] = teamLogs
      .filter((l) => sleeperByNba.has(l.nbaId))
      .map((l) => ({ gameId: l.gameId, playerId: sleeperByNba.get(l.nbaId)!, min: l.min, fp: fantasyPoints(l, scoring) }));
    const teamGames = [...new Set(teamLogs.map((l) => l.gameId))];
    const mates = teamPlayers.filter((t) => t.team === p.team && t.sleeperId !== p.sleeperId);
    const splits = withWithoutSplits(teamGames, lines, p.sleeperId, mates.map((m) => m.sleeperId));
    const mine = lines.filter((l) => l.playerId === p.sleeperId && l.min > 0);
    const mpg = mine.length ? mine.reduce((s, l) => s + l.min, 0) / mine.length : 0;
    const fpg = mine.length ? mine.reduce((s, l) => s + l.fp, 0) / mine.length : 0;
    const gamesWithout = teamGames.length - mine.length;

    const observed = splits
      .filter((s) => s.gamesWithout >= MIN_GAMES_WITHOUT && s.gamesWith >= 1 && s.fpgDelta > 0.5)
      .sort((a, b) => b.fpgDelta - a.fpgDelta)
      .slice(0, 4);
    const depth = depthChartBeneficiaries(
      { playerId: p.sleeperId, depthPosition: p.depthChartPosition, depthOrder: p.depthChartOrder, mpg },
      mates.map((m) => ({ playerId: m.sleeperId, depthPosition: m.depthChartPosition, depthOrder: m.depthChartOrder })),
    );
    const info = (id: string) => {
      const m = mates.find((x) => x.sleeperId === id)!;
      const v = values.get(id);
      return {
        sleeperId: id, nbaId: m.nbaId, name: m.fullName, positions: m.fantasyPositions, injuryStatus: m.injuryStatus,
        rosteredBy: league ? ownerOf.get(id) ?? null : undefined,
        dynastyValue: v?.dynastyValue ?? 0, redraftValue: v?.redraftValue ?? 0,
      };
    };
    const v = values.get(p.sleeperId);
    return {
      sleeperId: p.sleeperId,
      nbaId: p.nbaId,
      name: p.fullName,
      team: p.team!,
      position: v?.position ?? p.primaryPosition ?? p.position,
      status: p.injuryStatus!,
      bodyPart: p.injuryBodyPart,
      notes: p.injuryNotes,
      newsUpdatedAt: p.newsUpdatedAt,
      firstSeen: firstSeen.get(p.sleeperId) ?? null,
      severity: severity(p.injuryStatus),
      mpg: Math.round(mpg * 10) / 10,
      fpg: Math.round(fpg * 10) / 10,
      gamesPlayed: mine.length,
      gamesWithout,
      dynastyValue: v?.dynastyValue ?? 0,
      redraftValue: v?.redraftValue ?? 0,
      rosteredBy: league ? ownerOf.get(p.sleeperId) ?? null : undefined,
      observed: observed.map((s) => ({ ...info(s.playerId), ...s })),
      projected: depth.map((d) => ({ ...info(d.playerId), ...d })),
    };
  });

  rows.sort((a, b) => b.severity - a.severity || b.redraftValue - a.redraftValue);
  const recent = await prisma.injuryEvent.findMany({ orderBy: { observedAt: "desc" }, take: 25 });
  const recentNames = new Map(
    (await prisma.player.findMany({ where: { sleeperId: { in: recent.map((r) => r.sleeperId) } }, select: { sleeperId: true, fullName: true, team: true } }))
      .map((p) => [p.sleeperId, p]),
  );
  const lastSync = await prisma.syncLog.findUnique({ where: { key: "sleeper_players" } });

  return {
    league: league ? { id: league.id, name: league.name, scoringType: league.scoringType } : null,
    rows,
    recent: recent.map((r) => ({ ...r, name: recentNames.get(r.sleeperId)?.fullName ?? r.sleeperId, team: recentNames.get(r.sleeperId)?.team ?? null })),
    lastSync: lastSync?.lastRunAt ?? null,
  };
}
