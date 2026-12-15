/** Schedule data for the Schedule Advantage tool (reads our DB only). */
import { MODEL_CONFIG } from "@/config/model";
import { prisma } from "@/lib/db";
import { starterSlots, type SlotCounts } from "@/lib/league/roster-slots";
import { fantasyPointsSql } from "@/lib/model/scoring-sql";
import { currentNflSeason, previousSeasons } from "@/lib/model/season";
import { resolveProfile, valueMap, type ValueRow } from "@/lib/values/queries";
import {
  bestLineup,
  byeWeeks,
  defenseMultipliers,
  matchupGrade,
  streamerValue,
  teamWeeks,
  type Game,
  type WeekPlayer,
} from "./core";

const fmt = (d: Date) => d.toISOString().slice(0, 10);

/** Today's date in US Eastern time (NFL game dates are Eastern). */
export function todayEastern(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(now);
}

export async function loadSchedule(season = currentNflSeason()) {
  const rows = await prisma.nflGame.findMany({ where: { season, gameType: "REG" }, orderBy: [{ week: "asc" }, { gameDate: "asc" }] });
  const games: Game[] = rows.map((g) => ({
    gameId: g.gameId, week: g.week, date: fmt(g.gameDate), home: g.home, away: g.away, final: g.homeScore != null,
  }));
  if (!games.length) return null;
  const weeks = [...new Set(games.map((g) => g.week))].sort((a, b) => a - b);
  const byTeam = teamWeeks(games);
  return { season, games, weeks, byTeam, byes: byeWeeks(byTeam, weeks) };
}

export type Schedule = NonNullable<Awaited<ReturnType<typeof loadSchedule>>>;

/** The current NFL week: the first week with a game that isn't final (or the last week). */
export function currentWeek(s: Schedule): number {
  return s.games.find((g) => !g.final)?.week ?? s.weeks[s.weeks.length - 1];
}

export function weekDates(s: Schedule, week: number): { start: string; end: string } | null {
  const ds = s.games.filter((g) => g.week === week).map((g) => g.date).sort();
  return ds.length ? { start: ds[0], end: ds[ds.length - 1] } : null;
}

/** Fantasy playoff weeks from league settings (one week per round). */
export function playoffWeeks(settings: Record<string, unknown>): number[] {
  const start = Number(settings.playoff_week_start ?? 0);
  const teams = Number(settings.playoff_teams ?? 0);
  if (!start || !teams) return [];
  const rounds = Math.max(1, Math.ceil(Math.log2(teams)));
  return Array.from({ length: rounds }, (_, i) => start + i);
}

/**
 * Matchup multipliers: fantasy points each defense allows per game to each position. This season's
 * games, plus last season's at a third of the weight while this season's sample is small.
 */
export async function matchupMultipliers(scoring: Record<string, number> = MODEL_CONFIG.defaultScoring, season = currentNflSeason()) {
  const { sql } = fantasyPointsSql(scoring);
  const [last] = previousSeasons(season, 1);
  const rows = await prisma.$queryRawUnsafe<{ defense: string; position: string; gameId: string; season: string; fp: number }[]>(
    `SELECT g.opponent AS defense, g.position, g."gameId", g.season, SUM(${sql})::float8 AS fp
     FROM "PlayerGameLog" g WHERE g.season = ANY($1) GROUP BY g.opponent, g.position, g."gameId", g.season`,
    [season, last],
  );
  const current = rows.filter((r) => r.season === season);
  const weeksPlayed = new Set(current.map((r) => r.gameId)).size / 16;
  // Early in the season last year's defenses still say something; fade them out by week 8.
  const lastWeight = Math.max(0, 1 - weeksPlayed / 8) / 3;
  const mult = defenseMultipliers(current);
  if (lastWeight > 0) {
    const prior = defenseMultipliers(rows.filter((r) => r.season === last));
    for (const [key, p] of prior) {
      const c = mult.get(key);
      if (!c) mult.set(key, { ...p, mult: 1 + (p.mult - 1) * lastWeight });
      else c.mult = (c.mult * (1 - lastWeight) + p.mult * lastWeight);
    }
  }
  return mult;
}

type Mults = Awaited<ReturnType<typeof matchupMultipliers>>;

/** One player's projected points in a week: 0 on a bye or without a team. */
export function weekPoints(
  p: { team: string | null; position: string | null },
  v: Pick<ValueRow, "mid" | "availability" | "position"> | undefined,
  week: number,
  s: Schedule,
  mults: Mults,
) {
  const game = p.team ? s.byTeam.get(p.team)?.get(week) : undefined;
  if (!v || !game) return { pts: 0, game: game ?? null, mult: 1 };
  const mult = mults.get(`${game.opponent}|${v.position}`)?.mult ?? 1;
  return { pts: (v.mid[0] ?? 0) * (v.availability[0] ?? 1) * mult, game, mult };
}

/** League view: your week vs. your opponent, byes, streamers, and the playoff schedule. */
export async function leagueScheduleView(leagueId: string, weekNumber: number, rosterId: number | null, s: Schedule) {
  const league = await prisma.league.findUnique({
    where: { id: leagueId },
    include: { users: true, rosters: { include: { players: { include: { player: true } } } } },
  });
  if (!league) return null;
  const profile = await resolveProfile(leagueId);
  const scoring = league.scoringType === "POINTS" ? (league.scoringSettings as Record<string, number>) : MODEL_CONFIG.defaultScoring;
  const [values, mults] = await Promise.all([valueMap(profile), matchupMultipliers(scoring, s.season)]);
  const slots = starterSlots(league.slotCounts as SlotCounts);
  const week = s.weeks.includes(weekNumber) ? weekNumber : s.weeks[0];
  const today = todayEastern();

  type P = (typeof league.rosters)[number]["players"][number]["player"];
  const toWeek = (p: P, w: number): WeekPlayer => ({ id: p.sleeperId, eligible: p.fantasyPositions, pts: weekPoints(p, values.get(p.sleeperId), w, s, mults).pts });
  const userBy = new Map(league.users.map((u) => [u.userId, u]));
  const teamName = (r: (typeof league.rosters)[number]) => {
    const u = r.ownerId ? userBy.get(r.ownerId) : undefined;
    return u?.teamName || u?.displayName || `Team ${r.rosterId}`;
  };
  // Active players only: IR and taxi can't start.
  const active = (r: (typeof league.rosters)[number]) => r.players.filter((rp) => rp.slot === "STARTER" || rp.slot === "BENCH").map((rp) => rp.player);

  const teams = league.rosters.map((r) => {
    const players = active(r);
    const lineup = bestLineup(players.map((p) => toWeek(p, week)), slots);
    return { rosterId: r.rosterId, name: teamName(r), players, lineup };
  });
  const me = teams.find((t) => t.rosterId === rosterId) ?? teams[0] ?? null;

  const matchups = await prisma.matchup.findMany({ where: { leagueId, week } });
  const myMatch = me ? matchups.find((m) => m.rosterId === me.rosterId) : undefined;
  const oppRosterId = myMatch?.matchupId != null
    ? matchups.find((m) => m.matchupId === myMatch.matchupId && m.rosterId !== myMatch.rosterId)?.rosterId
    : undefined;
  const opponent = teams.find((t) => t.rosterId === oppRosterId) ?? null;

  /** A team's players this week with opponent, grade and projection; starters first. */
  const weekRows = (t: (typeof teams)[number]) =>
    t.players
      .map((p) => {
        const v = values.get(p.sleeperId);
        const wp = weekPoints(p, v, week, s, mults);
        return {
          sleeperId: p.sleeperId, name: p.fullName, team: p.team, position: v?.position ?? p.position ?? "",
          injuryStatus: p.injuryStatus, starting: t.lineup.starters.has(p.sleeperId),
          opponent: wp.game ? `${wp.game.home ? "vs" : "@"} ${wp.game.opponent}` : p.team ? "BYE" : "FA",
          grade: wp.game ? matchupGrade(wp.mult) : null, mult: wp.mult, pts: wp.pts,
          played: !!wp.game && (wp.game.final || wp.game.date < today),
        };
      })
      .sort((a, b) => Number(b.starting) - Number(a.starting) || b.pts - a.pts);

  // Streamers: best unrostered players by points added to my lineup this week.
  let streamers: { sleeperId: string; name: string; team: string | null; position: string; opponent: string; grade: string | null; addedPoints: number }[] = [];
  if (me) {
    const rostered = new Set(league.rosters.flatMap((r) => r.players.map((p) => p.playerId)));
    const pool = [...values.values()].filter((v) => !rostered.has(v.sleeperId)).sort((a, b) => b.redraftValue - a.redraftValue).slice(0, 200);
    const info = new Map((await prisma.player.findMany({ where: { sleeperId: { in: pool.map((p) => p.sleeperId) } } })).map((p) => [p.sleeperId, p]));
    const mine = me.players.map((p) => toWeek(p, week));
    streamers = pool
      .map((v) => {
        const p = info.get(v.sleeperId);
        if (!p || !p.team) return null;
        const wp = weekPoints(p, v, week, s, mults);
        if (!wp.game || wp.game.final || wp.game.date < today) return null;
        const sv = streamerValue(mine, { id: p.sleeperId, eligible: p.fantasyPositions, pts: wp.pts }, slots);
        return {
          sleeperId: p.sleeperId, name: p.fullName, team: p.team, position: v.position,
          opponent: `${wp.game.home ? "vs" : "@"} ${wp.game.opponent}`, grade: matchupGrade(wp.mult),
          addedPoints: Math.round(sv.addedPoints * 10) / 10, wouldStart: sv.wouldStart,
        };
      })
      .filter((x): x is NonNullable<typeof x> => !!x && x.wouldStart && x.addedPoints > 0.2)
      .sort((a, b) => b.addedPoints - a.addedPoints)
      .slice(0, 12);
  }

  // Rest of the regular season + playoffs for my team: projected lineup points and bye holes by week.
  const pw = playoffWeeks(league.settings as Record<string, unknown>).filter((w) => s.weeks.includes(w));
  const ahead = s.weeks.filter((w) => w >= week);
  const outlook = me
    ? ahead.map((w) => {
        const lineup = bestLineup(me.players.map((p) => toWeek(p, w)), slots);
        const onBye = me.players.filter((p) => p.team && s.byes.get(p.team) === w && (values.get(p.sleeperId)?.redraftValue ?? 0) > 0).map((p) => p.fullName);
        return { week: w, projected: lineup.projected, emptySlots: lineup.emptySlots, onBye, playoff: pw.includes(w) };
      })
    : [];

  const playoff = me && pw.length
    ? {
        weeks: pw,
        players: me.players
          .map((p) => {
            const v = values.get(p.sleeperId);
            return {
              sleeperId: p.sleeperId, name: p.fullName, team: p.team, position: v?.position ?? p.position ?? "",
              fpg: (v?.mid[0] ?? 0) * (v?.availability[0] ?? 1),
              weeks: pw.map((w) => {
                const wp = weekPoints(p, v, w, s, mults);
                return wp.game ? { opponent: `${wp.game.home ? "vs" : "@"} ${wp.game.opponent}`, grade: matchupGrade(wp.mult), mult: wp.mult } : null;
              }),
            };
          })
          .filter((p) => p.fpg > 0)
          .sort((a, b) => b.fpg - a.fpg),
      }
    : null;

  return {
    league: { id: league.id, name: league.name, scoringType: league.scoringType },
    week,
    slots,
    me: me ? { rosterId: me.rosterId, name: me.name, projected: me.lineup.projected, rows: weekRows(me) } : null,
    opponent: opponent ? { rosterId: opponent.rosterId, name: opponent.name, projected: opponent.lineup.projected, rows: weekRows(opponent) } : null,
    streamers,
    outlook,
    playoff,
    rosters: league.rosters.map((r) => ({ rosterId: r.rosterId, name: teamName(r) })),
  };
}

/** Defense-vs-position table for all 32 teams (league-independent; default or league scoring). */
export async function defenseTable(s: Schedule, scoring?: Record<string, number>) {
  const mults = await matchupMultipliers(scoring, s.season);
  const teams = [...s.byTeam.keys()].sort();
  return teams.map((team) => ({
    team,
    bye: s.byes.get(team) ?? null,
    pos: Object.fromEntries(
      ["QB", "RB", "WR", "TE"].map((p) => {
        const m = mults.get(`${team}|${p}`);
        return [p, { mult: m?.mult ?? 1, allowedPg: m?.allowedPg ?? 0 }];
      }),
    ) as Record<"QB" | "RB" | "WR" | "TE", { mult: number; allowedPg: number }>,
  }));
}
