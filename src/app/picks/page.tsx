import { isLeagueId } from "@/lib/league/ids";
import { GLYPHS, PageHero } from "@/components/PageHero";
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { OutlookBadge } from "@/components/OutlookBadge";
import { FantasyTeamLogo } from "@/components/FantasyTeamLogo";
import { PlayerAvatar } from "@/components/PlayerAvatar";
import { teamAvatars } from "@/lib/league/avatars";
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
  const leagueId = lp && isLeagueId(lp) ? lp : leagues[0]?.id;
  if (!leagueId) return <p className="text-zinc-400">Import a league first to predict its draft picks.</p>;
  const [data, logos] = await Promise.all([pickPredictor(leagueId), teamAvatars(leagueId)]);
  if (!data) return <p className="text-zinc-400">League not found.</p>;
  if (!data.picks.length) {
    return (
      <div className="space-y-6">
        <PageHero eyebrow="Draft Pick Predictor" title="Know your" accent="picks." glyph={GLYPHS.picks}>
          <p className="text-base text-zinc-300">
            {data.league.name} is a redraft league, so there are no future rookie picks to value. Pick a dynasty league to use this page.
          </p>
        </PageHero>
        {leagues.length > 1 && (
          <div className="flex flex-wrap gap-2">
            {leagues.filter((l) => l.id !== leagueId).map((l) => (
              <Link key={l.id} href={`/picks?league=${l.id}`} className="rounded-full bg-white/5 px-4 py-1.5 text-sm ring-1 ring-white/10 hover:ring-orange-400/50">{l.name}</Link>
            ))}
          </div>
        )}
      </div>
    );
  }
  const teamFilter = Number(one(sp.team)) || null;
  const picks = teamFilter ? data.picks.filter((p) => p.ownerRosterId === teamFilter) : data.picks;
  const n = data.league.teams;
  const seasons = Object.keys(data.curves).sort();

  return (
    <div className="space-y-6">
      <PageHero eyebrow="Draft Pick Predictor" title="Know your" accent="picks." glyph={GLYPHS.picks}>
        
        <p className="text-base text-zinc-300">
          Every rookie pick in {data.league.name}: where it&apos;s likely to land and what it&apos;s worth, on the same 0–10,000 scale as players.
          {data.nextSeason} picks come from {data.sim?.runs.toLocaleString() ?? "many"} simulations of the rest of the season.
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
                  <th className="px-4 py-2 text-left">Original team</th>
                  <th className="px-2 py-2 text-center">Record</th>
                  {Array.from({ length: n }, (_, i) => <th key={i} className="px-1 py-2 text-center">{pickLabel(1, i + 1)}</th>)}
                  <th className="px-2 py-2 text-center">Avg slot</th>
                </tr>
              </thead>
              <tbody>
                {data.order.map((t) => (
                  <tr key={t.rosterId} className="border-t border-zinc-800/70">
                    <td className="whitespace-nowrap px-4 py-3 text-base font-semibold text-zinc-50">
                      <span className="flex items-center gap-3"><FantasyTeamLogo src={logos[t.rosterId]} name={t.name} size={32} />{t.name}</span>
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-center font-mono text-sm text-zinc-300">{t.record}</td>
                    {t.dist.map((p, i) => (
                      <td key={i} className="px-1 py-2 text-center">
                        <div className="min-w-[3.25rem] rounded-md px-1 py-1.5 font-mono text-sm text-zinc-50" style={{ backgroundColor: p > 0.005 ? `rgba(57,135,229,${0.1 + 0.8 * Math.min(1, p / 0.6)})` : "transparent" }}>
                          {pct(p)}
                        </div>
                      </td>
                    ))}
                    <td className="px-3 py-3 text-center font-mono text-base font-semibold">{t.expectedSlot.toFixed(1)}</td>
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
        <ul className="grid gap-5 md:grid-cols-2">
          {picks.map((p) => {
            const max = Math.max(1, ...data.picks.map((x) => x.upside));
            const slots = p.slotRange[0] === p.slotRange[1] ? pickLabel(p.round, p.slotRange[0]) : `${pickLabel(p.round, p.slotRange[0])} – ${pickLabel(p.round, p.slotRange[1])}`;
            return (
              <li key={p.key} className="fcf-card flex flex-col p-5">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <div className={`font-[family-name:var(--font-display)] text-4xl uppercase leading-none tracking-tight ${p.round === 1 ? "fcf-sheen" : "text-zinc-100"}`}>{p.label}</div>
                    <div className="mt-2 text-sm text-zinc-400">Likely lands <span className="font-semibold text-zinc-200">{slots}</span></div>
                    {p.round === 1 && p.topThreeOdds >= 0.01 && (
                      <span className="mt-2 inline-block rounded-md bg-orange-500/15 px-2 py-0.5 text-sm font-semibold text-orange-300 ring-1 ring-orange-500/30">
                        {pct(p.topThreeOdds)} chance at a top-3 pick
                      </span>
                    )}
                  </div>
                  <div className="text-right">
                    <div className="text-3xl font-black text-zinc-50">{p.expectedValue.toLocaleString()}</div>
                    <div className="text-sm text-zinc-400">value</div>
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl bg-black/30 px-3 py-2.5 ring-1 ring-white/5">
                  <span className="flex items-center gap-2 text-base font-semibold">
                    <FantasyTeamLogo src={logos[p.ownerRosterId]} name={p.owner} size={30} />{p.owner}
                  </span>
                  {p.originalRosterId !== p.ownerRosterId && (
                    <span className="flex items-center gap-1.5 text-sm text-zinc-400">
                      via <FantasyTeamLogo src={logos[p.originalRosterId]} name={p.original} size={20} />{p.original}
                    </span>
                  )}
                </div>

                <div className="mt-4">
                  <div className="mb-1.5 flex justify-between text-sm text-zinc-400">
                    <span>Worst case <span className="font-semibold text-zinc-200">{p.downside.toLocaleString()}</span></span>
                    <span>Best case <span className="font-semibold text-zinc-200">{p.upside.toLocaleString()}</span></span>
                  </div>
                  <div className="relative h-3 rounded-full bg-zinc-800" role="img" aria-label={`Worst case ${p.downside}, expected ${p.expectedValue}, best case ${p.upside}`}>
                    <div className="absolute h-full rounded-full bg-gradient-to-r from-orange-700/60 to-amber-400/60" style={{ left: `${(p.downside / max) * 100}%`, width: `${Math.max(1, ((p.upside - p.downside) / max) * 100)}%` }} />
                    <div className="absolute -top-1 h-5 w-1 rounded-full bg-white shadow-[0_0_8px_rgba(255,255,255,0.8)]" style={{ left: `${(p.expectedValue / max) * 100}%` }} />
                  </div>
                </div>

                {p.equivalents.length > 0 && (
                  <div className="mt-4">
                    <div className="mb-2 text-sm text-zinc-400">Worth about the same as</div>
                    <div className="flex flex-wrap gap-2">
                      {p.equivalents.map((e) => (
                        <Link key={e.sleeperId} href={`/player/${e.sleeperId}?league=${leagueId}`}
                          className="flex items-center gap-2 rounded-full bg-white/5 py-1 pl-1 pr-3 text-sm ring-1 ring-white/10 hover:ring-orange-400/50">
                          <PlayerAvatar sleeperId={e.sleeperId} nbaId={e.nbaId} name={e.name} team={e.team} size={26} />
                          <span className="font-medium">{e.name}</span>
                          <span className="text-zinc-400">{e.value.toLocaleString()}</span>
                        </Link>
                      ))}
                    </div>
                  </div>
                )}
                <div className="mt-auto pt-3 text-sm text-zinc-500">Slot estimated from {p.basis}</div>
              </li>
            );
          })}
        </ul>
      </section>

      <section className="space-y-2" aria-labelledby="portfolio">
        <h2 id="portfolio" className="fcf-h2">Draft-pick portfolios</h2>
        <ul className="space-y-4">
          {data.portfolio.map((t, i) => {
            const own = data.picks.filter((p) => p.ownerRosterId === t.rosterId);
            const share = Math.round((t.expected / Math.max(1, t.expected + t.playerValue)) * 100);
            return (
              <li key={t.rosterId} className="fcf-card p-5">
                <div className="flex flex-wrap items-center gap-4">
                  <span className="w-6 text-center font-mono text-lg text-zinc-500">{i + 1}</span>
                  <FantasyTeamLogo src={logos[t.rosterId]} name={t.name} size={52} />
                  <div className="min-w-0 flex-1">
                    <Link href={`/picks?league=${leagueId}&team=${t.rosterId}`} className="text-xl font-bold hover:text-orange-400">{t.name}</Link>
                    <div className="mt-1"><OutlookBadge label={t.label} /></div>
                  </div>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    {[
                      ["Total value", t.expected.toLocaleString(), "text-orange-300"],
                      ["Picks", String(t.count), "text-zinc-50"],
                      ["1st-rounders", String(t.firsts), "text-zinc-50"],
                      ["Of team value", `${share}%`, "text-zinc-50"],
                    ].map(([label, value, color]) => (
                      <div key={label} className="min-w-[6.5rem] rounded-xl bg-black/30 px-3 py-2 text-center ring-1 ring-white/5">
                        <div className={`text-xl font-bold ${color}`}>{value}</div>
                        <div className="text-sm text-zinc-400">{label}</div>
                      </div>
                    ))}
                  </div>
                </div>
                {own.length > 0 && (
                  <div className="mt-4 flex flex-wrap gap-2">
                    {own.map((p) => (
                      <span key={p.key} className={`rounded-lg px-2.5 py-1 text-sm font-semibold ring-1 ${p.round === 1 ? "bg-orange-500/15 text-orange-200 ring-orange-500/40" : "bg-white/5 text-zinc-300 ring-white/10"}`}
                        title={`Value ${p.expectedValue.toLocaleString()}`}>
                        {p.label}{p.originalRosterId !== p.ownerRosterId && <span className="font-normal text-zinc-400"> (via {p.original})</span>}
                      </span>
                    ))}
                  </div>
                )}
                <div className="mt-3 text-sm text-zinc-500">Range: {t.downside.toLocaleString()} worst case → {t.upside.toLocaleString()} best case</div>
              </li>
            );
          })}
        </ul>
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
