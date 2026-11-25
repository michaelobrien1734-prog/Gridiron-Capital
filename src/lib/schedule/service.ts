/** Schedule data for the Schedule Advantage Finder (reads our DB only). */
import { prisma } from "@/lib/db";
import { starterSlots, type SlotCounts } from "@/lib/league/roster-slots";
import { currentNbaSeason } from "@/lib/model/season";
import { resolveProfile, valueMap } from "@/lib/values/queries";
import { leagueFormat } from "@/lib/model/lockin";
import {
  backToBacks,
  lockInWeek,
  type LockInPlayer,
  fantasyWeeks,
  fmt,
  gamesPerDay,
  offNights,
  streamerValue,
  teamDays,
  usableStarts,
  weekOf,
  type Game,
  type LineupPlayer,
  type Week,
} from "./core";

export const OFF_NIGHT_MAX_GAMES = 7; // ≤ 7 games (≤ 14 of 30 teams) = off-night
const WEEKS_IN_SEASON = 25;

/** Today's date in US Eastern time (NBA game dates are Eastern). */
export function todayEastern(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(now);
}

export async function loadSchedule(season = currentNbaSeason()) {
  const rows = await prisma.nbaGame.findMany({ where: { season }, orderBy: { gameDate: "asc" } });
  const games: Game[] = rows.map((g) => ({ date: fmt(g.gameDate), home: g.home, away: g.away }));
  if (!games.length) return null;
  const weeks = fantasyWeeks(games[0].date, WEEKS_IN_SEASON).filter((w) => games.some((g) => g.date >= w.start && g.date <= w.end));
  return { games, weeks, byTeam: teamDays(games), perDay: gamesPerDay(games), season };
}

export type Schedule = NonNullable<Awaited<ReturnType<typeof loadSchedule>>>;

export function currentWeek(s: Schedule, today = todayEastern()): Week {
  return weekOf(today, s.weeks) ?? (today < s.weeks[0].start ? s.weeks[0] : s.weeks[s.weeks.length - 1]);
}

/** Per-team summary for a set of weeks: games, back-to-backs, off-night games. */
export function teamWeekGrid(s: Schedule, weeks: Week[]) {
  const teams = [...s.byTeam.keys()].sort();
  return teams.map((team) => {
    const days = s.byTeam.get(team)!;
    return {
      team,
      weeks: weeks.map((w) => ({
        week: w.week,
        games: w.days.filter((d) => days.has(d)).length,
        b2b: backToBacks(days, w.days).length,
        offNight: offNights(s.perDay, w.days, OFF_NIGHT_MAX_GAMES).filter((d) => days.has(d)).length,
      })),
    };
  });
}

/** Fantasy playoff weeks from league settings (one week per round). */
export function playoffWeeks(settings: Record<string, unknown>): number[] {
  const start = Number(settings.playoff_week_start ?? 0);
  const teams = Number(settings.playoff_teams ?? 0);
  if (!start || !teams) return [];
  const rounds = Math.max(1, Math.ceil(Math.log2(teams)));
  return Array.from({ length: rounds }, (_, i) => start + i);
}

/** League view of a week: each team's usable starts, the matchup, streamers and playoff schedule. */
export async function leagueScheduleView(leagueId: string, weekNumber: number, rosterId: number | null, s: Schedule) {
  const league = await prisma.league.findUnique({
    where: { id: leagueId },
    include: { users: true, rosters: { include: { players: { include: { player: true } } } } },
  });
  if (!league) return null;
  const profile = await resolveProfile(leagueId);
  const values = await valueMap(profile);
  const slots = starterSlots(league.slotCounts as SlotCounts);
  const week = s.weeks.find((w) => w.week === weekNumber) ?? s.weeks[0];
  const today = todayEastern();
  const remainingDays = week.days.filter((d) => d >= today);
  const format = leagueFormat(league.settings as Record<string, unknown>);

  const toLineupPlayer = (p: { sleeperId: string; team: string | null; fantasyPositions: string[] }): LineupPlayer => {
    const v = values.get(p.sleeperId);
    return {
      id: p.sleeperId,
      eligible: p.fantasyPositions,
      fpg: (v?.mid[0] ?? 0) * (v?.availability[0] ?? 1),
      days: (p.team && s.byTeam.get(p.team)) || new Set(),
    };
  };
  const toLockIn = (p: { sleeperId: string; team: string | null; fantasyPositions: string[] }): LockInPlayer => {
    const v = values.get(p.sleeperId);
    const mult = v?.lockIn?.multiplier ?? 1;
    return {
      id: p.sleeperId,
      eligible: p.fantasyPositions,
      perGame: (v?.mid[0] ?? 0) / mult,
      curve: v?.lockIn?.curve ?? [1, 1, 1, 1, 1],
      weeklyAvailability: v?.availability[0] ?? 1,
      days: (p.team && s.byTeam.get(p.team)) || new Set(),
    };
  };
  /**
   * Lock-In week in the same shape as usableStarts: "starts" = the lineup (one locked game each);
   * byDay marks each starter's game days as chances to lock and bench players' games as unused.
   */
  const lockInAsStarts = (li: LockInPlayer[], days: string[]) => {
    const r = lockInWeek(li, slots, days);
    const starts = new Map(li.map((p) => [p.id, r.starters.has(p.id) ? 1 : 0]));
    const byDay = days.map((date) => {
      const playing = li.filter((p) => p.days.has(date));
      return { date, started: playing.filter((p) => r.starters.has(p.id)).map((p) => p.id), benched: playing.filter((p) => !r.starters.has(p.id)).map((p) => p.id) };
    });
    const totalGames = [...r.games.values()].reduce((a, b) => a + b, 0);
    const totalStarts = r.starters.size;
    return { starts, games: r.games, byDay, totalStarts, totalGames, wasted: li.filter((p) => !r.starters.has(p.id) && (r.games.get(p.id) ?? 0) > 0).length, projected: r.projected, weekly: r.weekly };
  };
  const userBy = new Map(league.users.map((u) => [u.userId, u]));
  const teamName = (r: (typeof league.rosters)[number]) => {
    const u = r.ownerId ? userBy.get(r.ownerId) : undefined;
    return u?.teamName || u?.displayName || `Team ${r.rosterId}`;
  };
  // Active players only: IR and taxi can't start.
  const active = (r: (typeof league.rosters)[number]) => r.players.filter((rp) => rp.slot === "STARTER" || rp.slot === "BENCH");

  const teams = league.rosters.map((r) => {
    const lp = active(r).map((rp) => toLineupPlayer(rp.player));
    const li = active(r).map((rp) => toLockIn(rp.player));
    const res = format === "lockin" ? lockInAsStarts(li, week.days) : { ...usableStarts(lp, slots, week.days), weekly: null };
    return { rosterId: r.rosterId, name: teamName(r), ...res, lineupPlayers: lp, lockInPlayers: li, roster: r };
  });
  const me = teams.find((t) => t.rosterId === rosterId) ?? null;

  const matchups = await prisma.matchup.findMany({ where: { leagueId, week: week.week } });
  const myMatch = me ? matchups.find((m) => m.rosterId === me.rosterId) : undefined;
  const oppRosterId = myMatch?.matchupId != null
    ? matchups.find((m) => m.matchupId === myMatch.matchupId && m.rosterId !== myMatch.rosterId)?.rosterId
    : undefined;
  const opponent = teams.find((t) => t.rosterId === oppRosterId) ?? null;

  // Streamers: best unrostered players by extra usable starts over the rest of this week.
  let streamers: { sleeperId: string; nbaId: number | null; name: string; team: string | null; positions: string[]; addedStarts: number; addedPoints: number; games: number }[] = [];
  if (me && remainingDays.length) {
    const rostered = new Set(league.rosters.flatMap((r) => r.players.map((p) => p.playerId)));
    const pool = [...values.values()]
      .filter((v) => !rostered.has(v.sleeperId))
      .sort((a, b) => b.redraftValue - a.redraftValue)
      .slice(0, 150);
    const info = new Map(
      (await prisma.player.findMany({ where: { sleeperId: { in: pool.map((p) => p.sleeperId) } } })).map((p) => [p.sleeperId, p]),
    );
    streamers = pool
      .map((v) => {
        const p = info.get(v.sleeperId);
        if (!p || !p.team) return null;
        const cand = toLineupPlayer(p);
        const sv =
          format === "lockin"
            ? (() => {
                // Lock-In: a pickup only helps if he'd beat a current starter's locked score.
                const base = lockInWeek(me.lockInPlayers, slots, remainingDays);
                const withHim = lockInWeek([...me.lockInPlayers, toLockIn(p)], slots, remainingDays);
                return { addedStarts: withHim.starters.has(p.sleeperId) ? 1 : 0, addedPoints: withHim.projected - base.projected };
              })()
            : streamerValue(me.lineupPlayers, cand, slots, remainingDays);
        return {
          sleeperId: p.sleeperId, nbaId: p.nbaId, name: p.fullName, team: p.team, positions: p.fantasyPositions,
          addedStarts: sv.addedStarts, addedPoints: Math.round(sv.addedPoints * 10) / 10,
          games: remainingDays.filter((d) => cand.days.has(d)).length,
        };
      })
      .filter((x): x is NonNullable<typeof x> => !!x && x.addedStarts > 0 && x.addedPoints > 0.05)
      .sort((a, b) => b.addedPoints - a.addedPoints)
      .slice(0, 12);
  }

  // Playoff weeks: each of my players' games per playoff week.
  const pw = playoffWeeks(league.settings as Record<string, unknown>)
    .map((n) => s.weeks.find((w) => w.week === n))
    .filter((w): w is Week => !!w);
  const playoff = me
    ? {
        weeks: pw,
        players: me.roster.players
          .map((rp) => ({
            sleeperId: rp.playerId,
            nbaId: rp.player.nbaId,
            name: rp.player.fullName,
            team: rp.player.team,
            games: pw.map((w) => (rp.player.team ? w.days.filter((d) => s.byTeam.get(rp.player.team!)?.has(d)).length : 0)),
            fpg: toLineupPlayer(rp.player).fpg,
          }))
          .sort((a, b) => b.fpg - a.fpg),
        starts: pw.map((w) => (format === "lockin" ? lockInAsStarts(me.lockInPlayers, w.days) : usableStarts(me.lineupPlayers, slots, w.days))),
      }
    : null;

  const playerInfo = new Map(league.rosters.flatMap((r) => r.players.map((rp) => [rp.playerId, rp.player])));
  return {
    league: { id: league.id, name: league.name, scoringType: league.scoringType },
    format,
    week,
    remainingDays,
    slots,
    teams: teams.map(({ lineupPlayers, lockInPlayers, roster, ...t }) => { void lineupPlayers; void lockInPlayers; void roster; return t; }),
    me,
    opponent,
    streamers,
    playoff,
    playerInfo,
    rosters: league.rosters.map((r) => ({ rosterId: r.rosterId, name: teamName(r) })),
  };
}
