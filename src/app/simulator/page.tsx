import { isLeagueId, PROVIDER_LABEL, providerOf } from "@/lib/league/ids";
import { GLYPHS, PageHero } from "@/components/PageHero";
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { FantasyTeamLogo } from "@/components/FantasyTeamLogo";
import { RefreshButton } from "@/components/RefreshButton";
import { WhatIfSimulator } from "@/components/WhatIfSimulator";
import { prisma } from "@/lib/db";
import { hoursSince } from "@/lib/format";
import { simulatorView } from "@/lib/sim/service";

export const metadata: Metadata = { title: "Championship Simulator" };

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const pct = (x: number, d = 1) => (x >= 0.9995 ? ">99.9%" : x > 0 && x < 0.0005 ? "<0.1%" : `${(x * 100).toFixed(d)}%`);
const ordinal = (n: number) => `${n}${["th", "st", "nd", "rd"][((n % 100) - 20) % 10] ?? ["th", "st", "nd", "rd"][n % 100] ?? "th"}`;
/** Brand green for bars and the finish heatmap. */
const heat = (p: number) => (p > 0.005 ? `rgba(105, 190, 40, ${0.12 + 0.7 * Math.min(1, p / 0.5)})` : "transparent");

export default async function SimulatorPage({ searchParams }: PageProps<"/simulator">) {
  await connection();
  const sp = await searchParams;
  const leagues = await prisma.league.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } });
  const lp = one(sp.league);
  const leagueId = lp && isLeagueId(lp) ? lp : leagues[0]?.id;
  if (!leagueId) return <p className="text-zinc-400">Import a league to simulate its season.</p>;
  // Without a schedule (Fantrax's public feed has none) there's nothing honest to simulate.
  const hasSchedule = (await prisma.matchup.count({ where: { leagueId } })) > 0;
  if (!hasSchedule) {
    return (
      <div className="space-y-6">
        <PageHero eyebrow="Championship Simulator" title="Chase the" accent="ring." glyph={GLYPHS.simulator}>
          <p className="text-base text-zinc-300">
            Title odds need the league&apos;s weekly schedule, and {PROVIDER_LABEL[providerOf(leagueId)]} doesn&apos;t share it for this league,
            so there&apos;s nothing reliable to simulate. Power rankings, trades and everything else still work.
          </p>
          {leagues.length > 1 && (
            <div className="flex flex-wrap gap-1 pt-1 text-sm">
              {leagues.filter((l) => l.id !== leagueId).map((l) => (
                <Link key={l.id} href={`/simulator?league=${l.id}`} className="rounded-md px-3 py-1 text-zinc-300 hover:bg-zinc-800">{l.name}</Link>
              ))}
            </div>
          )}
        </PageHero>
      </div>
    );
  }
  const data = await simulatorView(leagueId);
  if (!data) return <p className="text-zinc-400">Simulation unavailable. Make sure the schedule and values are loaded (<code>npm run daily</code>).</p>;
  const { sim, teams } = data;
  const n = teams.length;
  const maxChamp = Math.max(...teams.map((t) => t.champ), 0.01);
  const hoursOld = hoursSince(data.league.lastSyncedAt);
  const weekOver = (sim.currentWeekGamesLeft ?? 1) === 0;

  return (
    <div className="space-y-6">
      <PageHero eyebrow="Championship Simulator" title="Chase the" accent="ring." glyph={GLYPHS.simulator}>
        
        <p className="text-sm text-zinc-400">
          {data.league.name}: the rest of the season simulated {sim.runs.toLocaleString()} times (week {sim.currentWeek} through the
          playoffs, weeks {sim.playoffWeeks.join("–")}). {sim.remainingGames} regular-season games left. Updated{" "}
          {new Date(sim.generatedAt).toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })} ET.
        </p>
        {leagues.length > 1 && (
          <div className="fcf-pills flex max-w-full flex-wrap gap-1 rounded-full bg-black/30 p-1 text-sm ring-1 ring-white/5">
            {leagues.map((l) => (
              <Link key={l.id} href={`/simulator?league=${l.id}`} className={`rounded-full px-3 py-1 font-medium transition ${l.id === leagueId ? "bg-brand-500 text-zinc-950" : "text-zinc-300 hover:bg-white/10"}`}>{l.name}</Link>
            ))}
          </div>
        )}
      </PageHero>

      {hoursOld > 24 && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-200">
          <span>League data was last pulled from {PROVIDER_LABEL[providerOf(leagueId)]} {Math.round(hoursOld / 24)} day{hoursOld >= 48 ? "s" : ""} ago, so standings and this week&apos;s scores may be out of date.</span>
          <RefreshButton leagueId={leagueId} />
        </div>
      )}

      {teams[0] && (
        <section className="grid gap-4 sm:grid-cols-3" aria-label="Favorites">
          {teams.slice(0, 3).map((t, i) => (
            <div key={t.rosterId} className={`fcf-card relative overflow-hidden p-5 ${i === 0 ? "ring-1 ring-brand-500/50" : ""}`}>
              {i === 0 && <div aria-hidden className="absolute -right-10 -top-10 h-32 w-32 rounded-full bg-brand-500/25 blur-3xl" />}
              <div className="flex items-center gap-3">
                <span className={`fcf-medal fcf-medal-${i + 1}`}>{i + 1}</span>
                <FantasyTeamLogo src={t.avatar} name={t.name} size={48} />
                <div className="min-w-0">
                  <Link href={`/league/${leagueId}/team/${t.rosterId}`} className="block truncate text-lg font-bold hover:text-brand-400">{t.name}</Link>
                  <div className="text-sm text-zinc-400">{t.record}{t.owner ? ` · @${t.owner}` : ""}</div>
                </div>
              </div>
              <div className="mt-4 flex items-end justify-between">
                <div>
                  <div className="fcf-label">Title odds</div>
                  <div className="font-[family-name:var(--font-display)] text-4xl tracking-tight text-white">{pct(t.champ)}</div>
                </div>
                <div className="text-right text-sm text-zinc-400">
                  <div>Playoffs <span className="font-mono font-semibold text-zinc-100">{pct(t.playoff, 0)}</span></div>
                  <div>Finals <span className="font-mono font-semibold text-zinc-100">{pct(t.finals, 0)}</span></div>
                </div>
              </div>
            </div>
          ))}
        </section>
      )}

      <section className="grid gap-4" aria-labelledby="odds">
        <div className="overflow-x-auto fcf-card">
          <h2 id="odds" className="sr-only">Odds by team</h2>
          <table className="w-full text-sm">
            <thead className="bg-zinc-900 text-xs uppercase tracking-wide text-zinc-400">
              <tr>
                <th className="px-3 py-2 text-left">Team</th>
                <th className="hidden px-2 py-2 text-center sm:table-cell">Record</th>
                <th className="hidden sm:table-cell px-2 py-2 text-right" title="Expected final regular-season wins">Proj. W</th>
                <th className="hidden sm:table-cell px-2 py-2 text-right" title="Expected regular-season finish">Finish</th>
                <th className="px-2 py-2 text-right">Playoffs</th>
                <th className="hidden sm:table-cell px-2 py-2 text-right">Bye</th>
                <th className="hidden sm:table-cell px-2 py-2 text-right">Finals</th>
                <th className="px-2 py-2 text-right">Title</th>
              </tr>
            </thead>
            <tbody>
              {teams.map((t) => (
                <tr key={t.rosterId} className="border-t border-white/5">
                  <td className="py-2.5 pl-3 pr-1 sm:px-3">
                    <span className="flex items-center gap-3">
                      <span className="shrink-0"><FantasyTeamLogo src={t.avatar} name={t.name} size={36} /></span>
                      <span className="min-w-0">
                        <Link href={`/league/${leagueId}/team/${t.rosterId}`} className="block max-w-[7.5rem] truncate font-semibold sm:max-w-[11rem] text-zinc-100 hover:text-brand-400">{t.name}</Link>
                        <span className="block truncate text-xs text-zinc-500"><span className="sm:hidden">{t.record}{t.owner ? " · " : ""}</span>{t.owner ? `@${t.owner}` : ""}</span>
                      </span>
                    </span>
                  </td>
                  <td className="hidden px-2 py-2.5 text-center font-mono text-sm text-zinc-300 sm:table-cell">{t.record}</td>
                  <td className="hidden sm:table-cell px-2 py-2.5 text-right font-mono">{t.expectedWins.toFixed(1)}</td>
                  <td className="hidden sm:table-cell px-2 py-2.5 text-right font-mono">{t.expectedRank.toFixed(1)}</td>
                  <td className="px-2 py-2.5 text-right font-mono">{pct(t.playoff, 0)}</td>
                  <td className="hidden sm:table-cell px-2 py-2.5 text-right font-mono">{pct(t.bye, 0)}</td>
                  <td className="hidden sm:table-cell px-2 py-2.5 text-right font-mono">{pct(t.finals, 0)}</td>
                  <td className="py-2.5 pl-1 pr-2 text-right sm:px-3" title={`±${(t.champErr * 100).toFixed(1)} pts simulation error`}>
                    <span className="rounded-md bg-brand-500/15 px-1.5 py-0.5 font-mono font-bold text-brand-300 sm:px-2">{pct(t.champ)}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <figure className="fcf-card p-5">
          <figcaption className="fcf-label mb-4">Championship odds</figcaption>
          <ul className="grid gap-x-10 gap-y-2.5 md:grid-cols-2" role="list">
            {teams.map((t) => (
              <li key={t.rosterId} className="grid grid-cols-[1.75rem_minmax(0,8rem)_1fr_3.75rem] items-center gap-2.5 text-sm" title={`${t.name}: ${pct(t.champ)} ± ${(t.champErr * 100).toFixed(1)} pts`}>
                <FantasyTeamLogo src={t.avatar} name={t.name} size={28} />
                <span className="truncate font-medium text-zinc-200">{t.name}</span>
                <span className="h-3 overflow-hidden rounded-full bg-white/5" aria-hidden>
                  <span className="block h-full rounded-full bg-gradient-to-r from-brand-600 to-brand-300" style={{ width: `${Math.max(1, (t.champ / maxChamp) * 100)}%` }} />
                </span>
                <span className="text-right font-mono text-sm font-semibold">{pct(t.champ)}</span>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-zinc-500">Simulation error is under ±{(Math.max(...teams.map((t) => t.champErr)) * 100).toFixed(1)} points for every team.</p>
        </figure>
      </section>

      {data.matchups.length > 0 && (
        <section className="space-y-2" aria-labelledby="week">
          <h2 id="week" className="fcf-h2">
            Week {sim.currentWeek} matchups{weekOver && <span className="ml-2 text-sm font-normal text-zinc-400">(games finished, waiting for Sleeper to finalize)</span>}
          </h2>
          <ul className="grid gap-4 md:grid-cols-2">
            {data.matchups.map((m) => (
              <li key={m.a.rosterId} className="fcf-card p-4">
                {[{ t: m.a, p: m.pA }, { t: m.b, p: 1 - m.pA }].map(({ t, p }) => (
                  <div key={t.rosterId} className="flex items-center gap-3 py-1.5">
                    <FantasyTeamLogo src={t.avatar} name={t.name} size={40} />
                    <span className="min-w-0 flex-1">
                      <span className={`block truncate font-semibold ${p >= 0.5 ? "text-zinc-50" : "text-zinc-300"}`}>{t.name}</span>
                      <span className="block font-mono text-xs text-zinc-500">
                        {t.record ? `${t.record} · ` : ""}{weekOver ? `${Math.round(t.banked)} final` : `${Math.round(t.banked)} so far → ~${Math.round(t.projectedFinal)}`}
                      </span>
                    </span>
                    <span className={`min-w-[3.5rem] rounded-lg px-2 py-1 text-center font-mono text-lg font-bold ${p >= 0.5 ? "bg-brand-500/15 text-brand-300" : "text-zinc-400"}`}>
                      {weekOver ? (p >= 0.5 ? "W" : "L") : `${Math.round(p * 100)}%`}
                    </span>
                  </div>
                ))}
                {!weekOver && (
                  <div className="mt-2 flex h-2 overflow-hidden rounded-full bg-zinc-700/60" aria-hidden>
                    <div className="rounded-full bg-gradient-to-r from-brand-600 to-brand-300" style={{ width: `${m.pA * 100}%` }} />
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="space-y-2" aria-labelledby="finish">
        <h2 id="finish" className="fcf-h2">Projected regular-season finish</h2>
        <div className="overflow-x-auto fcf-card">
          <table className="w-full text-sm">
            <caption className="sr-only">Probability of each final regular-season place</caption>
            <thead className="bg-zinc-900 text-xs text-zinc-400">
              <tr>
                <th className="px-3 py-2 text-left">Team</th>
                {Array.from({ length: n }, (_, i) => (
                  <th key={i} className={`px-1 py-2 text-center ${i < sim.playoffTeams ? "text-brand-300" : ""}`}>{ordinal(i + 1)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {[...teams].sort((a, b) => a.expectedRank - b.expectedRank).map((t) => (
                <tr key={t.rosterId} className="border-t border-white/5">
                  <td className="px-3 py-2">
                    <span className="flex items-center gap-2.5">
                      <FantasyTeamLogo src={t.avatar} name={t.name} size={28} />
                      <span className="max-w-[10rem] truncate font-medium">{t.name}</span>
                    </span>
                  </td>
                  {t.finish.map((p, i) => (
                    <td key={i} className="px-1 py-1 text-center">
                      <div className="rounded-md py-1 font-mono text-xs text-zinc-50" style={{ backgroundColor: heat(p) }}>
                        {p > 0.005 ? `${Math.round(p * 100)}%` : p > 0 ? "<1%" : "—"}
                      </div>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <p className="border-t border-zinc-800 px-3 py-2 text-xs text-zinc-500">Green column headers are playoff spots (top {sim.playoffTeams}).</p>
        </div>
      </section>

      <section className="space-y-2" aria-labelledby="whatif">
        <h2 id="whatif" className="fcf-h2">What-if trade</h2>
        <p className="text-xs text-zinc-500">Move players between two teams and re-run the season to see how everyone&apos;s odds change. Nothing is sent to Sleeper.</p>
        <WhatIfSimulator leagueId={leagueId} rosters={data.rosters} />
      </section>

      <details className="fcf-card p-3 text-sm" open>
        <summary className="cursor-pointer font-medium">Model assumptions & uncertainty</summary>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-zinc-400">
          {sim.assumptions.map((a) => <li key={a}>{a}</li>)}
          <li>
            Two kinds of uncertainty: <span className="text-zinc-200">simulation error</span> (±{(Math.max(...teams.map((t) => t.champErr)) * 100).toFixed(1)} pts at most with{" "}
            {sim.runs.toLocaleString()} runs) and <span className="text-zinc-200">model error</span> (projections can be wrong). The second is larger and isn&apos;t in the ± figure.
          </li>
          <li>Regular-season weeks already scored: through week {sim.lastScoredWeek}. Results refresh when the league is refreshed (cached 10 minutes).</li>
        </ul>
      </details>
    </div>
  );
}
