import { GLYPHS, PageHero } from "@/components/PageHero";
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { OutlookBadge } from "@/components/OutlookBadge";
import { PlayerAvatar } from "@/components/PlayerAvatar";
import { prisma } from "@/lib/db";
import { pickLabel } from "@/lib/model/picks";
import { pickPredictor } from "@/lib/picks/service";

export const metadata: Metadata = { title: "Draft Pick Predictor" };

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const pct = (x: number) => (x >= 0.995 ? "99%" : x < 0.005 ? (x > 0 ? "<1%" : "—") : `${Math.round(x * 100)}%`);

export default async function PicksPage({ searchParams }: PageProps<"/picks">) {
  await connection();
  const sp = await searchParams;
  const leagues = await prisma.league.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } });
  const lp = one(sp.league);
  const leagueId = lp && /^\d{6,25}$/.test(lp) ? lp : leagues[0]?.id;
  if (!leagueId) return <p className="text-zinc-400">Import a league first to predict its draft picks.</p>;
  const data = await pickPredictor(leagueId);
  if (!data) return <p className="text-zinc-400">League not found.</p>;
  const teamFilter = Number(one(sp.team)) || null;
  const picks = teamFilter ? data.picks.filter((p) => p.ownerRosterId === teamFilter) : data.picks;
  const n = data.league.teams;
  const seasons = Object.keys(data.curves).sort();

  return (
    <div className="space-y-6">
      <PageHero eyebrow="Draft Pick Predictor" title="Know your" accent="picks." glyph={GLYPHS.picks}>
        
        <p className="text-sm text-zinc-400">
          {data.league.name}: every owned rookie pick, its likely slot, and its value on the same 0–10,000 scale as players.
          {data.nextSeason} picks use a {data.sim?.runs.toLocaleString() ?? ""}-run simulation of the rest of the season; later drafts use projected team strength.
          Draft order assumed to be reverse regular-season standings.
        </p>
      </PageHero>

      {data.order && (
        <section className="space-y-2" aria-labelledby="order">
          <h2 id="order" className="fcf-h2">Projected {data.nextSeason} draft order</h2>
          <div className="overflow-x-auto fcf-card">
            <table className="w-full text-sm">
              <caption className="sr-only">Probability each team&apos;s own pick lands in each slot</caption>
              <thead className="bg-zinc-900 text-xs text-zinc-400">
                <tr>
                  <th className="px-3 py-2 text-left">Original team</th>
                  <th className="px-2 py-2 text-center">Record</th>
                  {Array.from({ length: n }, (_, i) => <th key={i} className="px-1 py-2 text-center">{pickLabel(1, i + 1)}</th>)}
                  <th className="px-2 py-2 text-center">Avg slot</th>
                </tr>
              </thead>
              <tbody>
                {data.order.map((t) => (
                  <tr key={t.rosterId} className="border-t border-zinc-800/70">
                    <td className="px-3 py-1.5 font-medium">{t.name}</td>
                    <td className="px-2 py-1.5 text-center font-mono text-xs">{t.record}</td>
                    {t.dist.map((p, i) => (
                      <td key={i} className="px-1 py-1 text-center">
                        <div className="rounded py-0.5 font-mono text-[11px] text-zinc-50" style={{ backgroundColor: p > 0.005 ? `rgba(57,135,229,${0.1 + 0.8 * Math.min(1, p / 0.6)})` : "transparent" }}>
                          {pct(p)}
                        </div>
                      </td>
                    ))}
                    <td className="px-2 py-1.5 text-center font-mono">{t.expectedSlot.toFixed(1)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <section className="space-y-2" aria-labelledby="values">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="values" className="fcf-h2">Pick values</h2>
          <form action="/picks" className="flex items-center gap-2 text-sm">
            <input type="hidden" name="league" value={leagueId} />
            <label htmlFor="team" className="text-zinc-400">Owner</label>
            <select id="team" name="team" defaultValue={teamFilter ?? ""} className="rounded-md border border-zinc-700 bg-zinc-900 px-2 py-1">
              <option value="">All teams</option>
              {data.portfolio.map((t) => <option key={t.rosterId} value={t.rosterId}>{t.name}</option>)}
            </select>
            <button className="rounded-md bg-orange-500 px-3 py-1 font-medium text-zinc-950">Show</button>
          </form>
        </div>
        <div className="overflow-x-auto fcf-card">
          <table className="w-full text-sm">
            <thead className="bg-zinc-900 text-xs uppercase tracking-wide text-zinc-400">
              <tr>
                <th className="px-3 py-2 text-left">Pick</th>
                <th className="px-3 py-2 text-left">Owner</th>
                <th className="px-2 py-2 text-center">Likely slots</th>
                <th className="px-2 py-2 text-right">Value</th>
                <th className="px-3 py-2 text-left" style={{ minWidth: 160 }}>Range (downside → upside)</th>
                <th className="px-3 py-2 text-left">Worth about the same as</th>
              </tr>
            </thead>
            <tbody>
              {picks.map((p) => {
                const max = Math.max(1, ...data.picks.map((x) => x.upside));
                return (
                  <tr key={p.key} className="border-t border-zinc-800/70 align-top">
                    <td className="px-3 py-2">
                      <div className="font-medium">{p.label}</div>
                      <div className="text-[11px] text-zinc-500">
                        {p.originalRosterId !== p.ownerRosterId ? `via ${p.original} · ` : ""}slotted by {p.basis}
                        {p.round === 1 && p.topThreeOdds >= 0.01 ? ` · top-3 odds ${pct(p.topThreeOdds)}` : ""}
                      </div>
                    </td>
                    <td className="px-3 py-2 text-zinc-300">{p.owner}</td>
                    <td className="px-2 py-2 text-center font-mono text-xs">
                      {p.slotRange[0] === p.slotRange[1] ? pickLabel(p.round, p.slotRange[0]) : `${pickLabel(p.round, p.slotRange[0])}–${pickLabel(p.round, p.slotRange[1])}`}
                    </td>
                    <td className="px-2 py-2 text-right font-mono font-semibold">{p.expectedValue.toLocaleString()}</td>
                    <td className="px-3 py-2">
                      <div className="relative h-2.5 rounded bg-zinc-800" role="img" aria-label={`Downside ${p.downside}, expected ${p.expectedValue}, upside ${p.upside}`}>
                        <div className="absolute h-full rounded bg-sky-500/40" style={{ left: `${(p.downside / max) * 100}%`, width: `${Math.max(1, ((p.upside - p.downside) / max) * 100)}%` }} />
                        <div className="absolute top-[-2px] h-[14px] w-0.5 bg-orange-400" style={{ left: `${(p.expectedValue / max) * 100}%` }} />
                      </div>
                      <div className="mt-0.5 font-mono text-[10px] text-zinc-500">{p.downside.toLocaleString()} → {p.upside.toLocaleString()} · ±{p.sd.toLocaleString()}</div>
                    </td>
                    <td className="px-3 py-2">
                      <div className="flex flex-wrap gap-x-3 gap-y-1">
                        {p.equivalents.map((e) => (
                          <Link key={e.sleeperId} href={`/player/${e.sleeperId}?league=${leagueId}`} className="flex items-center gap-1 text-xs hover:text-orange-400">
                            <PlayerAvatar sleeperId={e.sleeperId} nbaId={e.nbaId} name={e.name} team={e.team} size={18} />
                            {e.name} <span className="text-zinc-500">{e.value.toLocaleString()}</span>
                          </Link>
                        ))}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section className="space-y-2" aria-labelledby="portfolio">
        <h2 id="portfolio" className="fcf-h2">Draft-pick portfolios</h2>
        <div className="overflow-x-auto fcf-card">
          <table className="w-full text-sm">
            <thead className="bg-zinc-900 text-xs uppercase tracking-wide text-zinc-400">
              <tr>
                <th className="px-3 py-2 text-left">Team</th>
                <th className="px-2 py-2 text-center">Picks</th>
                <th className="px-2 py-2 text-center">1sts</th>
                <th className="px-2 py-2 text-right">Expected value</th>
                <th className="px-2 py-2 text-right">Downside → upside</th>
                <th className="px-2 py-2 text-right">Picks as % of team value</th>
              </tr>
            </thead>
            <tbody>
              {data.portfolio.map((t) => (
                <tr key={t.rosterId} className="border-t border-zinc-800/70">
                  <td className="px-3 py-1.5">
                    <Link href={`/picks?league=${leagueId}&team=${t.rosterId}`} className="font-medium hover:text-orange-400">{t.name}</Link>{" "}
                    <OutlookBadge label={t.label} className="ml-1" />
                  </td>
                  <td className="px-2 py-1.5 text-center font-mono">{t.count}</td>
                  <td className="px-2 py-1.5 text-center font-mono">{t.firsts}</td>
                  <td className="px-2 py-1.5 text-right font-mono font-semibold">{t.expected.toLocaleString()}</td>
                  <td className="px-2 py-1.5 text-right font-mono text-xs text-zinc-400">{t.downside.toLocaleString()} → {t.upside.toLocaleString()}</td>
                  <td className="px-2 py-1.5 text-right font-mono text-xs">{Math.round((t.expected / Math.max(1, t.expected + t.playerValue)) * 100)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="space-y-2" aria-labelledby="curve">
        <h2 id="curve" className="fcf-h2">Value by slot</h2>
        <p className="text-xs text-zinc-500">
          Built from what the current rookie class is actually worth, scaled by class strength (
          {Object.entries(data.classStrength).map(([y, s]) => `${y}: ${s}`).join(", ")}) and a years-until-draft discount (
          {data.yearDiscount.join(" / ")}). Compare any pick with any player on the same scale.
        </p>
        <div className="overflow-x-auto fcf-card">
          <table className="w-full text-sm">
            <thead className="bg-zinc-900 text-xs text-zinc-400">
              <tr>
                <th className="px-3 py-2 text-left">Draft</th>
                {Array.from({ length: Math.min(n * 2, 24) }, (_, i) => <th key={i} className="px-1.5 py-2 text-center">{pickLabel(Math.floor(i / n) + 1, (i % n) + 1)}</th>)}
              </tr>
            </thead>
            <tbody>
              {seasons.map((s) => (
                <tr key={s} className="border-t border-zinc-800/70">
                  <td className="px-3 py-1.5 font-medium">{s}</td>
                  {data.curves[s].slice(0, Math.min(n * 2, 24)).map((v, i) => <td key={i} className="px-1.5 py-1.5 text-center font-mono text-xs">{v.toLocaleString()}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {data.sim && (
        <details className="fcf-card p-3 text-sm">
          <summary className="cursor-pointer font-medium">Model assumptions</summary>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-zinc-400">
            {data.sim.assumptions.map((a) => <li key={a}>{a}</li>)}
            <li>Draft order = reverse final regular-season standings. If your league uses a lottery or max-points-for order, slots will differ.</li>
            <li>Simulated {new Date(data.sim.generatedAt).toLocaleString("en-US", { timeZone: "America/New_York" })} ET.</li>
          </ul>
        </details>
      )}
    </div>
  );
}
