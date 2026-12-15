import { isLeagueId } from "@/lib/league/ids";
import { GLYPHS, PageHero } from "@/components/PageHero";
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { PlayerAvatar } from "@/components/PlayerAvatar";
import { TeamLogo } from "@/components/TeamLogo";
import { prisma } from "@/lib/db";
import { matchupGrade } from "@/lib/schedule/core";
import { currentWeek, defenseTable, leagueScheduleView, loadSchedule, weekDates } from "@/lib/schedule/service";

export const metadata: Metadata = { title: "Schedule Advantage" };

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const dayLabel = (d: string) =>
  new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "numeric", day: "numeric", timeZone: "UTC" });

/** Diverging matchup color: green = soft defense (more points), red = tough. Text always says the grade too. */
const GRADE_STYLE: Record<string, string> = {
  great: "bg-emerald-500/30 text-emerald-200",
  good: "bg-emerald-500/15 text-emerald-300",
  neutral: "bg-white/5 text-zinc-300",
  tough: "bg-red-500/15 text-red-300",
  brutal: "bg-red-500/30 text-red-200",
};

function GradeChip({ grade, label }: { grade: string | null; label: string }) {
  if (!grade) return <span className="rounded px-1.5 py-0.5 text-xs font-semibold text-amber-300 ring-1 ring-amber-500/40">{label}</span>;
  return <span className={`rounded px-1.5 py-0.5 text-xs font-semibold ${GRADE_STYLE[grade]}`} title={`${grade} matchup`}>{label}</span>;
}

export default async function SchedulePage({ searchParams }: PageProps<"/schedule">) {
  await connection(); // uses today's date: always render fresh
  const sp = await searchParams;
  const schedule = await loadSchedule();
  if (!schedule) {
    return <p className="text-zinc-400">No NFL schedule loaded yet. Run <code>npm run daily</code>.</p>;
  }
  const cur = currentWeek(schedule);
  const weekNum = Number(one(sp.week)) || cur;
  const week = schedule.weeks.includes(weekNum) ? weekNum : cur;
  const dates = weekDates(schedule, week);
  const leagues = await prisma.league.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } });
  const leagueId = one(sp.league) && isLeagueId(one(sp.league)!) ? one(sp.league)! : leagues[0]?.id ?? null;
  const rosterId = Number(one(sp.team)) || null;
  const [view, defenses] = await Promise.all([
    leagueId ? leagueScheduleView(leagueId, week, rosterId, schedule) : null,
    defenseTable(schedule),
  ]);
  const q = (patch: Record<string, string | number | null>) => {
    const p = new URLSearchParams();
    const base = { league: leagueId, team: view?.me?.rosterId ?? rosterId, week, ...patch };
    for (const [k, v] of Object.entries(base)) if (v != null && v !== "") p.set(k, String(v));
    return `/schedule?${p}`;
  };
  const games = schedule.games.filter((g) => g.week === week);
  const onBye = [...schedule.byes.entries()].filter(([, b]) => b === week).map(([t]) => t).sort();

  return (
    <div className="space-y-6">
      <PageHero eyebrow="Schedule Advantage" title="Own the" accent="calendar." glyph={GLYPHS.schedule}>
        <p className="text-sm text-zinc-400">
          Matchups, bye weeks and your fantasy playoff schedule. A matchup grade compares the fantasy points a defense allows to
          each position with the league average (this season, shrunk toward average while the sample is small).
        </p>
      </PageHero>

      <nav aria-label="Week" className="fcf-card flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
        <div className="flex items-center gap-2">
          <Link href={q({ week: Math.max(schedule.weeks[0], week - 1) })} className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 bg-zinc-900/80 text-lg hover:border-brand-400 hover:text-brand-300" aria-label="Previous week">‹</Link>
          <div className="min-w-[9rem] px-2 text-center">
            <div className="font-[family-name:var(--font-display)] text-2xl uppercase leading-none tracking-tight">Week {week}</div>
            {dates && <div className="mt-1 text-xs text-zinc-400">{dayLabel(dates.start)} – {dayLabel(dates.end)}</div>}
          </div>
          <Link href={q({ week: Math.min(schedule.weeks[schedule.weeks.length - 1], week + 1) })} className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 bg-zinc-900/80 text-lg hover:border-brand-400 hover:text-brand-300" aria-label="Next week">›</Link>
        </div>
        {week !== cur && <Link href={q({ week: cur })} className="rounded-full bg-brand-500/15 px-3 py-1 text-sm font-semibold text-brand-300 ring-1 ring-brand-500/40 hover:bg-brand-500/25">Back to this week</Link>}
        {onBye.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 text-sm text-zinc-400 sm:ml-auto">
            <span className="fcf-label">Byes</span>
            {onBye.map((t) => <TeamLogo key={t} team={t} size={18} />)}
          </div>
        )}
      </nav>

      {view && (
        <form action="/schedule" className="fcf-card fcf-toolbar">
          <input type="hidden" name="week" value={week} />
          <label className="fcf-field flex-1" htmlFor="league">
            <span className="fcf-label">League</span>
            <select id="league" name="league" defaultValue={leagueId ?? ""} className="fcf-select">
              {leagues.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select>
          </label>
          <label className="fcf-field flex-1" htmlFor="team">
            <span className="fcf-label">Your team</span>
            <select id="team" name="team" defaultValue={view.me?.rosterId ?? ""} className="fcf-select">
              {view.rosters.map((r) => <option key={r.rosterId} value={r.rosterId}>{r.name}</option>)}
            </select>
          </label>
          <button className="fcf-btn">Show my week</button>
        </form>
      )}
      {!view && (
        <p className="fcf-card p-4 text-sm text-zinc-400">
          <Link href="/" className="text-brand-400 hover:underline">Import a league</Link> to see your matchup, byes, streamers and playoff schedule.
          The defense table below works without one.
        </p>
      )}

      {view?.me && (
        <section className="space-y-3" aria-labelledby="my-week">
          <h2 id="my-week" className="fcf-h2">Week {week}: {view.me.name}{view.opponent ? ` vs. ${view.opponent.name}` : ""}</h2>
          {!view.opponent && <p className="text-sm text-zinc-400">No opponent this week (a playoff bye, or you&apos;re out of the bracket). Your lineup is projected below.</p>}
          <div className="grid gap-3 lg:grid-cols-2">
            {[view.me, view.opponent].filter((t): t is NonNullable<typeof t> => !!t).map((t) => (
              <div key={t.rosterId} className="fcf-card overflow-hidden">
                <div className="flex items-baseline justify-between px-3 py-2">
                  <span className="font-semibold">{t.name}</span>
                  <span className="text-sm text-zinc-400">Projected <span className="text-xl font-semibold tabular-nums text-zinc-100">{t.projected.toFixed(1)}</span></span>
                </div>
                <table className="w-full table-fixed text-sm">
                  <colgroup><col /><col className="w-[5.5rem]" /><col className="w-[4.25rem]" /></colgroup>
                  <thead className="bg-zinc-900 text-xs text-zinc-400">
                    <tr><th className="px-3 py-1.5 text-left">Player</th><th className="px-2 text-left">Matchup</th><th className="px-3 text-right">Proj.</th></tr>
                  </thead>
                  <tbody>
                    {t.rows.filter((r) => r.pts > 0 || r.starting || r.opponent === "BYE").slice(0, 16).map((r) => (
                      <tr key={r.sleeperId} className={`border-t border-zinc-800/70 ${r.starting ? "" : "text-zinc-500"}`}>
                        <td className="px-3 py-1.5">
                          <span className="flex min-w-0 items-center gap-2">
                            <span className={`fcf-pos fcf-pos-${r.position} !min-w-[1.9rem] shrink-0 !text-[11px]`}>{r.position}</span>
                            <span className="hidden shrink-0 sm:inline-flex"><PlayerAvatar sleeperId={r.sleeperId} name={r.name} team={r.team} size={22} /></span>
                            <Link href={`/player/${r.sleeperId}?league=${leagueId}`} className="min-w-0 truncate hover:text-brand-400">{r.name}</Link>
                            {r.injuryStatus && <span className="shrink-0 text-xs text-red-400">{r.injuryStatus}</span>}
                          </span>
                        </td>
                        <td className="px-2"><GradeChip grade={r.grade} label={r.opponent} /></td>
                        <td className="px-3 text-right font-mono">{r.pts ? r.pts.toFixed(1) : "—"}{r.played && <span className="ml-1 text-xs text-zinc-500" title="Game already played">✓</span>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}
          </div>
          <p className="text-xs text-zinc-500">
            Bright rows start in the best lineup for this week; dimmed rows are bench. Projection = rest-of-season FP/G × chance he plays × matchup.
            Green chips are soft matchups, red are tough ones.
          </p>
        </section>
      )}

      {view?.me && (
        <section className="space-y-2" aria-labelledby="streamers">
          <h2 id="streamers" className="fcf-h2">Waiver pickups that would start for you in week {week}</h2>
          <p className="text-xs text-zinc-500">Unrostered players whose matchup-adjusted projection beats one of your starters, ranked by points added.</p>
          {view.streamers.length ? (
            <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {view.streamers.map((st) => (
                <li key={st.sleeperId} className="flex items-center gap-2 rounded-md border border-zinc-800 px-3 py-2 text-sm">
                  <PlayerAvatar sleeperId={st.sleeperId} name={st.name} team={st.team} size={28} />
                  <div className="min-w-0 flex-1">
                    <Link href={`/player/${st.sleeperId}?league=${leagueId}`} className="block truncate font-medium hover:text-brand-400">{st.name}</Link>
                    <span className="flex items-center gap-1 text-xs text-zinc-400">{st.position} · {st.team} · <GradeChip grade={st.grade} label={st.opponent} /></span>
                  </div>
                  <div className="text-right font-mono text-xs text-emerald-400">+{st.addedPoints} pts</div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-zinc-500">No free agent beats one of your starters this week.</p>
          )}
        </section>
      )}

      {view?.me && view.outlook.length > 0 && (
        <section className="space-y-2" aria-labelledby="outlook">
          <h2 id="outlook" className="fcf-h2">Rest of the season: your lineup by week</h2>
          <div className="overflow-x-auto fcf-card">
            <table className="w-full text-sm">
              <thead className="bg-zinc-900 text-xs text-zinc-400">
                <tr><th className="px-3 py-2 text-left">Week</th><th className="px-3 text-right">Projected</th><th className="px-3 text-left">Starters on bye</th><th className="px-3 text-right">Empty slots</th></tr>
              </thead>
              <tbody>
                {view.outlook.map((w) => (
                  <tr key={w.week} className={`border-t border-zinc-800/70 ${w.playoff ? "bg-brand-500/5" : ""}`}>
                    <td className="px-3 py-1.5">Week {w.week}{w.playoff && <span className="ml-2 rounded bg-brand-500/20 px-1.5 text-xs font-semibold text-brand-300">Playoffs</span>}</td>
                    <td className="px-3 text-right font-mono">{w.projected.toFixed(1)}</td>
                    <td className="px-3 text-zinc-300">{w.onBye.length ? w.onBye.join(", ") : <span className="text-zinc-600">—</span>}</td>
                    <td className={`px-3 text-right font-mono ${w.emptySlots ? "font-semibold text-red-400" : "text-zinc-500"}`}>{w.emptySlots}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {view?.playoff && (
        <section className="space-y-2" aria-labelledby="playoffs">
          <h2 id="playoffs" className="fcf-h2">Fantasy playoff schedule</h2>
          <div className="overflow-x-auto fcf-card">
            <table className="w-full text-sm">
              <thead className="bg-zinc-900 text-xs text-zinc-400">
                <tr>
                  <th className="px-3 py-2 text-left">Player</th>
                  {view.playoff.weeks.map((w) => <th key={w} className="px-3 py-2 text-center">Week {w}</th>)}
                </tr>
              </thead>
              <tbody>
                {view.playoff.players.map((p) => (
                  <tr key={p.sleeperId} className="border-t border-zinc-800/70">
                    <td className="px-3 py-1.5">
                      <span className="flex items-center gap-2">
                        <span className={`fcf-pos fcf-pos-${p.position} !min-w-[1.9rem] !text-[11px]`}>{p.position}</span>
                        <PlayerAvatar sleeperId={p.sleeperId} name={p.name} team={p.team} size={20} />
                        {p.name} <span className="text-xs text-zinc-500">{p.team}</span>
                      </span>
                    </td>
                    {p.weeks.map((w, i) => (
                      <td key={i} className="px-3 py-1.5 text-center">{w ? <GradeChip grade={w.grade} label={w.opponent} /> : <GradeChip grade={null} label="BYE" />}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <section className="space-y-2" aria-labelledby="games">
        <h2 id="games" className="fcf-h2">NFL week {week}</h2>
        <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {games.map((g) => (
            <li key={g.gameId} className="fcf-card flex items-center justify-between gap-2 px-3 py-2 text-sm">
              <TeamLogo team={g.away} size={20} />
              <span className="text-center text-xs text-zinc-500">at<span className="block">{dayLabel(g.date)}{g.final ? " · final" : ""}</span></span>
              <span className="flex items-center gap-1.5">{g.home} <TeamLogo team={g.home} size={20} showAbbr={false} /></span>
            </li>
          ))}
        </ul>
      </section>

      <section className="space-y-2" aria-labelledby="defenses">
        <h2 id="defenses" className="fcf-h2">Defense vs. position</h2>
        <div className="overflow-x-auto fcf-card">
          <table className="w-full text-sm">
            <thead className="bg-zinc-900 text-xs text-zinc-400">
              <tr>
                <th className="px-3 py-2 text-left">Defense</th>
                {(["QB", "RB", "WR", "TE"] as const).map((p) => <th key={p} className="px-2 py-2 text-center">vs {p}</th>)}
                <th className="px-3 py-2 text-center">Bye</th>
              </tr>
            </thead>
            <tbody>
              {defenses.map((d) => (
                <tr key={d.team} className="border-t border-zinc-800/70">
                  <td className="px-3 py-1"><TeamLogo team={d.team} size={20} /></td>
                  {(["QB", "RB", "WR", "TE"] as const).map((p) => {
                    const m = d.pos[p];
                    return (
                      <td key={p} className="px-1 py-1 text-center">
                        <div className={`rounded py-0.5 font-mono ${GRADE_STYLE[matchupGrade(m.mult)]}`} title={`${m.allowedPg.toFixed(1)} FP allowed per game to ${p}s`}>
                          {m.mult >= 1 ? "+" : ""}{Math.round((m.mult - 1) * 100)}%
                        </div>
                      </td>
                    );
                  })}
                  <td className="px-3 py-1 text-center font-mono text-zinc-400">{d.bye ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="border-t border-zinc-800 px-3 py-2 text-xs text-zinc-500">
            Fantasy points allowed vs. the league average for each position (default full-PPR scoring). +20% = players facing this defense score
            20% more than usual. Source: nflverse box scores, refreshed daily.
          </p>
        </div>
      </section>
    </div>
  );
}
