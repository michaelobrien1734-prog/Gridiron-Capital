import { isLeagueId } from "@/lib/league/ids";
import { GLYPHS, PageHero } from "@/components/PageHero";
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { PlayerAvatar } from "@/components/PlayerAvatar";
import { prisma } from "@/lib/db";
import { backToBacks, offNights } from "@/lib/schedule/core";
import {
  currentWeek,
  leagueScheduleView,
  loadSchedule,
  OFF_NIGHT_MAX_GAMES,
  teamWeekGrid,
  todayEastern,
} from "@/lib/schedule/service";

export const metadata: Metadata = { title: "Schedule Advantage" };

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const dayLabel = (d: string) =>
  new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "numeric", day: "numeric", timeZone: "UTC" });

/** Sequential blue (validated series-1 hue) by games in a week; the number is always shown. */
function heat(games: number, max = 5): React.CSSProperties {
  if (!games) return { backgroundColor: "transparent" };
  return { backgroundColor: `rgba(57, 135, 229, ${0.12 + 0.68 * Math.min(1, games / max)})` };
}

export default async function SchedulePage({ searchParams }: PageProps<"/schedule">) {
  await connection(); // uses today's date: always render fresh
  const sp = await searchParams;
  const schedule = await loadSchedule();
  if (!schedule) {
    return <p className="text-zinc-400">No NBA schedule loaded yet. Run <code>npm run daily</code>.</p>;
  }
  const cur = currentWeek(schedule);
  const weekNum = Number(one(sp.week)) || cur.week;
  const week = schedule.weeks.find((w) => w.week === weekNum) ?? cur;
  const leagues = await prisma.league.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } });
  const leagueId = one(sp.league) && isLeagueId(one(sp.league)!) ? one(sp.league)! : leagues[0]?.id ?? null;
  const rosterId = Number(one(sp.team)) || null;
  const view = leagueId ? await leagueScheduleView(leagueId, week.week, rosterId ?? 1, schedule) : null;
  const q = (patch: Record<string, string | number | null>) => {
    const p = new URLSearchParams();
    const base = { league: leagueId, team: view?.me?.rosterId ?? rosterId, week: week.week, ...patch };
    for (const [k, v] of Object.entries(base)) if (v != null && v !== "") p.set(k, String(v));
    return `/schedule?${p}`;
  };
  const today = todayEastern();
  const grid = teamWeekGrid(schedule, schedule.weeks.filter((w) => w.week >= week.week).slice(0, 8));
  const offs = new Set(offNights(schedule.perDay, week.days, OFF_NIGHT_MAX_GAMES));
  const points = view?.league.scoringType === "POINTS";
  const lockIn = view?.format === "lockin";

  return (
    <div className="space-y-6">
      <PageHero eyebrow="Schedule Advantage" title="Own the" accent="calendar." glyph={GLYPHS.schedule}>
        
        <p className="text-sm text-zinc-400">
          Games per scoring period, back-to-backs, off-nights, and how many games your lineup can actually use.
          Fantasy weeks run Monday–Sunday (Sleeper NBA); lineups are optimized daily.
          {lockIn && (
            <span className="mt-2 block rounded-md border border-orange-500/30 bg-orange-500/10 px-2 py-1 text-orange-200">
              Your league uses <strong>Lock-In</strong>: each starter scores one game a week (the one you lock, or his last game). Extra games
              don&apos;t add points. They&apos;re extra chances to lock a big night.
            </span>
          )}
        </p>
      </PageHero>

      <nav aria-label="Week" className="flex flex-wrap items-center gap-2 text-sm">
        <Link href={q({ week: Math.max(1, week.week - 1) })} className="rounded-md border border-zinc-700 px-2 py-1 hover:border-orange-400" aria-label="Previous week">←</Link>
        <span className="font-semibold">Week {week.week}</span>
        <span className="text-zinc-400">{dayLabel(week.start)} – {dayLabel(week.end)}</span>
        <Link href={q({ week: week.week + 1 })} className="rounded-md border border-zinc-700 px-2 py-1 hover:border-orange-400" aria-label="Next week">→</Link>
        {week.week !== cur.week && <Link href={q({ week: cur.week })} className="text-orange-400 hover:underline">This week</Link>}
      </nav>

      {view && (
        <form action="/schedule" className="flex flex-wrap items-center gap-2 text-sm">
          <input type="hidden" name="week" value={week.week} />
          <label className="text-zinc-400" htmlFor="league">League</label>
          <select id="league" name="league" defaultValue={leagueId ?? ""} className="rounded-md border border-zinc-700 bg-zinc-900 px-2 py-1">
            {leagues.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
          <label className="text-zinc-400" htmlFor="team">Your team</label>
          <select id="team" name="team" defaultValue={view.me?.rosterId ?? ""} className="rounded-md border border-zinc-700 bg-zinc-900 px-2 py-1">
            {view.rosters.map((r) => <option key={r.rosterId} value={r.rosterId}>{r.name}</option>)}
          </select>
          <button className="rounded-md bg-orange-500 px-3 py-1 font-medium text-zinc-950 hover:bg-orange-400">Show</button>
        </form>
      )}

      {view?.me && (
        <section className="space-y-3" aria-labelledby="my-week">
          <h2 id="my-week" className="fcf-h2">Your week vs. {view.opponent ? view.opponent.name : "—"}</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            {[view.me, view.opponent].filter((t): t is NonNullable<typeof t> => !!t).map((t) => (
              <div key={t.rosterId} className="fcf-card p-3">
                <div className="font-semibold">{t.name}</div>
                <dl className="mt-2 grid grid-cols-4 gap-2 text-center">
                  <div><dt className="text-xs text-zinc-400">Games</dt><dd className="text-xl font-semibold tabular-nums">{t.totalGames}</dd></div>
                  <div><dt className="text-xs text-zinc-400">{lockIn ? "Starters playing" : "Usable starts"}</dt><dd className="text-xl font-semibold tabular-nums">{t.totalStarts}</dd></div>
                  <div><dt className="text-xs text-zinc-400">{lockIn ? "Benched w/ games" : "Wasted"}</dt><dd className="text-xl font-semibold tabular-nums">{t.wasted}</dd></div>
                  <div>
                    <dt className="text-xs text-zinc-400">{points ? "Proj. points" : "Proj. FP (default)"}</dt>
                    <dd className="text-xl font-semibold tabular-nums">{Math.round(t.projected)}</dd>
                  </div>
                </dl>
              </div>
            ))}
          </div>

          <div className="overflow-x-auto fcf-card">
            <table className="w-full text-sm">
              <caption className="sr-only">Your players&apos; games this week: filled = started in the optimal lineup, hollow = game but no open slot</caption>
              <thead className="bg-zinc-900 text-xs text-zinc-400">
                <tr>
                  <th className="px-3 py-2 text-left">Player</th>
                  {week.days.map((d) => (
                    <th key={d} className={`px-2 py-2 text-center ${d === today ? "text-orange-300" : ""}`}>
                      {dayLabel(d)}{offs.has(d) && <span className="block text-xs text-emerald-400">off-night</span>}
                    </th>
                  ))}
                  <th className="px-2 py-2 text-center">Starts</th>
                </tr>
              </thead>
              <tbody>
                {[...view.me.games.entries()]
                  .map(([id, g]) => ({ id, g, p: view.playerInfo.get(id)!, s: view.me!.starts.get(id) ?? 0 }))
                  .sort((a, b) => b.s - a.s || b.g - a.g)
                  .map(({ id, g, p, s }) => (
                    <tr key={id} className="border-t border-zinc-800/70">
                      <td className="px-3 py-1.5">
                        <span className="flex items-center gap-2">
                          <PlayerAvatar sleeperId={id} nbaId={p.nbaId} name={p.fullName} team={p.team} size={22} />
                          <Link href={`/player/${id}?league=${leagueId}`} className="truncate hover:text-orange-400">{p.fullName}</Link>
                          <span className="text-xs text-zinc-500">{p.team ?? "FA"}</span>
                        </span>
                      </td>
                      {view.me!.byDay.map((d) => {
                        const started = d.started.includes(id);
                        const benched = d.benched.includes(id);
                        return (
                          <td key={d.date} className="px-2 py-1.5 text-center" aria-label={started ? "starts" : benched ? "game, no slot" : "no game"}>
                            {started ? <span className="text-emerald-400">●</span> : benched ? <span className="text-amber-400">○</span> : <span className="text-zinc-700">·</span>}
                          </td>
                        );
                      })}
                      <td className="px-2 py-1.5 text-center font-mono">{s}/{g}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
            <p className="border-t border-zinc-800 px-3 py-2 text-xs text-zinc-500">
              {lockIn ? (
                <><span className="text-emerald-400">●</span> a chance to lock for a starter in your best Lock-In lineup · <span className="text-amber-400">○</span> game for a bench player · Starts column = in the lineup (1) or not (0) · IR and taxi excluded.</>
              ) : (
                <><span className="text-emerald-400">●</span> starts in the best lineup · <span className="text-amber-400">○</span> has a game but no open slot (wasted) · IR and taxi players excluded.</>
              )}
            </p>
          </div>
        </section>
      )}

      {view?.me && (
        <section className="space-y-2" aria-labelledby="streamers">
          <h2 id="streamers" className="fcf-h2">{lockIn ? "Waiver pickups that beat a starter this week" : "Waiver streamers for the rest of this week"}</h2>
          <p className="text-xs text-zinc-500">
            {lockIn
              ? `Unrostered players whose Lock-In value over the remaining ${view.remainingDays.length} days beats one of your starters, ranked by points added. Streaming extra games doesn't help in Lock-In.`
              : `Unrostered players ranked by the projected points they add to your lineup on days you have an open slot (${view.remainingDays.length} days left). Assumes you drop a player who wouldn't start.`}
          </p>
          {view.streamers.length ? (
            <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {view.streamers.map((st) => (
                <li key={st.sleeperId} className="flex items-center gap-2 rounded-md border border-zinc-800 px-3 py-2 text-sm">
                  <PlayerAvatar sleeperId={st.sleeperId} nbaId={st.nbaId} name={st.name} team={st.team} size={28} />
                  <div className="min-w-0 flex-1">
                    <Link href={`/player/${st.sleeperId}?league=${leagueId}`} className="block truncate font-medium hover:text-orange-400">{st.name}</Link>
                    <span className="text-xs text-zinc-400">{st.positions.join("/")} · {st.team} · {st.games} games left</span>
                  </div>
                  <div className="text-right font-mono text-xs">
                    <div className="text-emerald-400">{lockIn ? "would start" : `+${st.addedStarts} starts`}</div>
                    <div className="text-zinc-400">+{st.addedPoints} pts</div>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-zinc-500">No streamer adds a usable start this week{view.remainingDays.length ? "" : " (the week is over)"}.</p>
          )}
        </section>
      )}

      {view?.playoff && view.playoff.weeks.length > 0 && (
        <section className="space-y-2" aria-labelledby="playoffs">
          <h2 id="playoffs" className="fcf-h2">Fantasy playoff schedule</h2>
          <div className="overflow-x-auto fcf-card">
            <table className="w-full text-sm">
              <thead className="bg-zinc-900 text-xs text-zinc-400">
                <tr>
                  <th className="px-3 py-2 text-left">Player</th>
                  {view.playoff.weeks.map((w) => (
                    <th key={w.week} className="px-3 py-2 text-center">Week {w.week}<span className="block text-xs">{dayLabel(w.start)}</span></th>
                  ))}
                </tr>
              </thead>
              <tbody>
                <tr className="border-t border-zinc-800 bg-zinc-900/50 font-semibold">
                  <td className="px-3 py-1.5">{lockIn ? "Starters playing (current roster)" : "Usable starts (current roster)"}</td>
                  {view.playoff.starts.map((s, i) => <td key={i} className="px-3 py-1.5 text-center font-mono">{s.totalStarts} / {s.totalGames}</td>)}
                </tr>
                {view.playoff.players.map((p) => (
                  <tr key={p.sleeperId} className="border-t border-zinc-800/70">
                    <td className="px-3 py-1.5">
                      <span className="flex items-center gap-2">
                        <PlayerAvatar sleeperId={p.sleeperId} nbaId={p.nbaId} name={p.name} team={p.team} size={20} />
                        {p.name} <span className="text-xs text-zinc-500">{p.team}</span>
                      </span>
                    </td>
                    {p.games.map((g, i) => <td key={i} className="px-3 py-1.5 text-center font-mono" style={heat(g, 4)}>{g}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <section className="space-y-2" aria-labelledby="calendar">
        <h2 id="calendar" className="fcf-h2">NBA calendar: week {week.week}</h2>
        <div className="overflow-x-auto fcf-card">
          <table className="w-full text-sm">
            <thead className="bg-zinc-900 text-xs text-zinc-400">
              <tr>
                <th className="px-3 py-2 text-left">Team</th>
                {week.days.map((d) => (
                  <th key={d} className="px-2 py-2 text-center">
                    {dayLabel(d)}
                    <span className={`block text-xs ${offs.has(d) ? "text-emerald-400" : ""}`}>
                      {schedule.perDay.get(d) ?? 0} games{offs.has(d) ? " · off-night" : ""}
                    </span>
                  </th>
                ))}
                <th className="px-2 py-2 text-center">Total</th>
              </tr>
            </thead>
            <tbody>
              {[...schedule.byTeam.entries()]
                .sort((a, b) => week.days.filter((d) => b[1].has(d)).length - week.days.filter((d) => a[1].has(d)).length || a[0].localeCompare(b[0]))
                .map(([team, days]) => {
                  const b2b = new Set(backToBacks(days, week.days));
                  return (
                    <tr key={team} className="border-t border-zinc-800/70">
                      <td className="px-3 py-1 font-mono">{team}</td>
                      {week.days.map((d) => (
                        <td key={d} className="px-2 py-1 text-center">
                          {days.has(d) ? (
                            <span className={offs.has(d) ? "text-emerald-400" : "text-sky-400"} title={b2b.has(d) ? "Second night of a back-to-back" : undefined}>
                              ●{b2b.has(d) && <sup className="text-xs text-amber-400">B2B</sup>}
                            </span>
                          ) : (
                            <span className="text-zinc-700">·</span>
                          )}
                        </td>
                      ))}
                      <td className="px-2 py-1 text-center font-mono">{week.days.filter((d) => days.has(d)).length}</td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
        </div>
      </section>

      <section className="space-y-2" aria-labelledby="heatmap">
        <h2 id="heatmap" className="fcf-h2">Games per week, next 8 weeks</h2>
        <div className="overflow-x-auto fcf-card">
          <table className="w-full text-sm">
            <thead className="bg-zinc-900 text-xs text-zinc-400">
              <tr>
                <th className="px-3 py-2 text-left">Team</th>
                {grid[0]?.weeks.map((w) => <th key={w.week} className="px-2 py-2 text-center">Wk {w.week}</th>)}
              </tr>
            </thead>
            <tbody>
              {grid.map((t) => (
                <tr key={t.team} className="border-t border-zinc-800/70">
                  <td className="px-3 py-1 font-mono">{t.team}</td>
                  {t.weeks.map((w) => (
                    <td key={w.week} className="px-1 py-1 text-center">
                      <div className="rounded py-0.5 font-mono font-semibold text-zinc-50" style={heat(w.games)}
                        title={`${w.games} games · ${w.b2b} back-to-back · ${w.offNight} off-night games`}>
                        {w.games}
                        {w.offNight > 0 && <span className="ml-0.5 text-xs text-emerald-300">+{w.offNight}</span>}
                      </div>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <p className="border-t border-zinc-800 px-3 py-2 text-xs text-zinc-500">
            Darker = more games. Green +N = games on off-nights (≤ {OFF_NIGHT_MAX_GAMES} NBA games that day), which are easier to fit into a lineup.
            Source: NBA schedule via nba_api, refreshed daily.
          </p>
        </div>
      </section>
    </div>
  );
}
