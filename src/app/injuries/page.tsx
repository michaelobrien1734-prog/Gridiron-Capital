import { GLYPHS, PageHero } from "@/components/PageHero";
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { PlayerAvatar } from "@/components/PlayerAvatar";
import { prisma } from "@/lib/db";
import { injuryReport } from "@/lib/injuries/service";

export const metadata: Metadata = { title: "Injury Impact" };

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const when = (d: Date | null) =>
  d
    ? d.toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/New_York" }) + " ET"
    : "—";

const STATUS_STYLE: Record<string, string> = {
  Out: "bg-red-600 text-red-50",
  IR: "bg-red-800 text-red-50",
  Sus: "bg-zinc-600 text-zinc-50",
  Doubtful: "bg-orange-600 text-orange-50",
  Questionable: "bg-amber-400 text-zinc-950",
  DTD: "bg-amber-400 text-zinc-950",
};

function Avail({ rosteredBy }: { rosteredBy: string | null | undefined }) {
  if (rosteredBy === undefined) return null;
  return rosteredBy ? (
    <span className="text-[11px] text-zinc-500">on {rosteredBy}</span>
  ) : (
    <span className="rounded bg-emerald-500/15 px-1 text-[11px] font-semibold text-emerald-300">waiver</span>
  );
}

export default async function InjuriesPage({ searchParams }: PageProps<"/injuries">) {
  await connection(); // uses today's date: always render fresh
  const sp = await searchParams;
  const leagues = await prisma.league.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } });
  const leagueParam = one(sp.league);
  const leagueId = leagueParam === "none" ? null : leagueParam && /^\d{6,25}$/.test(leagueParam) ? leagueParam : leagues[0]?.id ?? null;
  const showAll = one(sp.all) === "1";
  const report = await injuryReport(leagueId);
  const significant = report.rows.filter((r) => r.mpg >= 15 || r.redraftValue >= 800 || r.dynastyValue >= 1500);
  const minor = report.rows.filter((r) => !significant.includes(r));
  const href = (patch: Record<string, string>) => {
    const p = new URLSearchParams({ league: leagueId ?? "none", ...(showAll ? { all: "1" } : {}), ...patch });
    return `/injuries?${p}`;
  };

  return (
    <div className="space-y-6">
      <PageHero eyebrow="Injury Impact" title="Next man" accent="up." glyph={GLYPHS.injuries}>
        
        <p className="text-sm text-zinc-400">
          <span className="font-semibold text-zinc-200">Reported</span> = injury status as published in Sleeper&apos;s NBA player feed (synced {when(report.lastSync)}).{" "}
          <span className="font-semibold text-zinc-200">Projected effect</span> = our model: who gains minutes, from this season&apos;s
          games without the player and from the depth chart. Projections are estimates, not news.
        </p>
      </PageHero>

      <div className="flex flex-wrap gap-1 text-sm">
        <Link href={href({ league: "none" })} className={`rounded-md px-3 py-1 ${!leagueId ? "bg-zinc-700" : "text-zinc-300 hover:bg-zinc-800"}`}>No league</Link>
        {leagues.map((l) => (
          <Link key={l.id} href={href({ league: l.id })} className={`rounded-md px-3 py-1 ${leagueId === l.id ? "bg-zinc-700" : "text-zinc-300 hover:bg-zinc-800"}`}>
            {l.name} (waiver availability)
          </Link>
        ))}
      </div>

      <section className="space-y-3" aria-labelledby="sig">
        <h2 id="sig" className="fcf-h2">Fantasy-relevant injuries ({significant.length})</h2>
        <ul className="grid gap-3 lg:grid-cols-2">
          {significant.map((r) => (
            <li key={r.sleeperId} className="fcf-card p-4">
              <div className="flex items-start gap-3">
                <PlayerAvatar sleeperId={r.sleeperId} nbaId={r.nbaId} name={r.name} team={r.team} size={44} />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link href={`/player/${r.sleeperId}${leagueId ? `?league=${leagueId}` : ""}`} className="font-semibold hover:text-orange-400">{r.name}</Link>
                    <span className="text-xs text-zinc-400">{r.position} · {r.team}</span>
                    <Avail rosteredBy={r.rosteredBy} />
                  </div>
                  <div className="mt-1 text-xs text-zinc-400">{r.mpg} min · {r.fpg} FP/G in {r.gamesPlayed} games · missed {r.gamesWithout} team games</div>
                </div>
              </div>

              <div className="mt-3 rounded-md border border-zinc-800 p-2">
                <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-zinc-500">Reported · Sleeper injury feed</div>
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <span className={`rounded px-1.5 py-0.5 text-xs font-semibold ${STATUS_STYLE[r.status] ?? "bg-zinc-700"}`}>{r.status}</span>
                  {[r.bodyPart, r.notes].filter(Boolean).join(" · ") || <span className="text-zinc-500">no details</span>}
                </div>
                <div className="mt-1 text-[11px] text-zinc-500">
                  Updated {when(r.newsUpdatedAt)}{r.firstSeen ? ` · first seen by us ${when(r.firstSeen)}` : ""}
                </div>
              </div>

              <div className="mt-2 rounded-md border border-dashed border-zinc-700 p-2">
                <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-sky-400">Projected fantasy effect · model estimate</div>
                {r.observed.length > 0 && (
                  <>
                    <div className="text-xs text-zinc-400">Observed this season in games without {r.name.split(" ").slice(-1)}:</div>
                    <ul className="mt-1 space-y-1">
                      {r.observed.map((o) => (
                        <li key={o.sleeperId} className="flex items-center gap-2 text-sm">
                          <PlayerAvatar sleeperId={o.sleeperId} nbaId={o.nbaId} name={o.name} team={r.team} size={20} />
                          <Link href={`/player/${o.sleeperId}${leagueId ? `?league=${leagueId}` : ""}`} className="truncate hover:text-orange-400">{o.name}</Link>
                          <Avail rosteredBy={o.rosteredBy} />
                          <span className="ml-auto whitespace-nowrap font-mono text-xs">
                            <span className="text-emerald-400">+{o.fpgDelta.toFixed(1)} FP/G</span>{" "}
                            <span className="text-zinc-400">({o.mpgWith.toFixed(0)}→{o.mpgWithout.toFixed(0)} min, {o.gamesWithout} g)</span>
                          </span>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
                {r.projected.length > 0 && (
                  <>
                    <div className="mt-2 text-xs text-zinc-400">Next on the depth chart (share of his ~{r.mpg} min):</div>
                    <ul className="mt-1 space-y-1">
                      {r.projected.map((o) => (
                        <li key={o.sleeperId} className="flex items-center gap-2 text-sm">
                          <PlayerAvatar sleeperId={o.sleeperId} nbaId={o.nbaId} name={o.name} team={r.team} size={20} />
                          <Link href={`/player/${o.sleeperId}${leagueId ? `?league=${leagueId}` : ""}`} className="truncate hover:text-orange-400">{o.name}</Link>
                          <Avail rosteredBy={o.rosteredBy} />
                          {o.injuryStatus && <span className="text-[10px] text-red-400">{o.injuryStatus}</span>}
                          <span className="ml-auto font-mono text-xs text-zinc-400">+{o.projectedExtraMinutes} min</span>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
                {!r.observed.length && !r.projected.length && <p className="text-xs text-zinc-500">Not enough data to project a beneficiary.</p>}
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section className="space-y-2" aria-labelledby="minor">
        <div className="flex items-center justify-between">
          <h2 id="minor" className="fcf-h2">Other reported injuries ({minor.length})</h2>
          <Link href={href(showAll ? {} : { all: "1" })} className="text-sm text-orange-400 hover:underline">{showAll ? "Show fewer" : "Show all"}</Link>
        </div>
        <div className="overflow-x-auto fcf-card">
          <table className="w-full text-sm">
            <thead className="bg-zinc-900 text-xs text-zinc-400">
              <tr><th className="px-3 py-2 text-left">Player</th><th className="px-3 py-2 text-left">Status</th><th className="px-3 py-2 text-left">Details</th><th className="px-3 py-2 text-left">Updated</th></tr>
            </thead>
            <tbody>
              {(showAll ? minor : minor.slice(0, 15)).map((r) => (
                <tr key={r.sleeperId} className="border-t border-zinc-800/70">
                  <td className="px-3 py-1.5">
                    <span className="flex items-center gap-2">
                      <PlayerAvatar sleeperId={r.sleeperId} nbaId={r.nbaId} name={r.name} team={r.team} size={20} />
                      {r.name} <span className="text-xs text-zinc-500">{r.team}</span>
                    </span>
                  </td>
                  <td className="px-3 py-1.5"><span className={`rounded px-1.5 py-0.5 text-xs font-semibold ${STATUS_STYLE[r.status] ?? "bg-zinc-700"}`}>{r.status}</span></td>
                  <td className="px-3 py-1.5 text-zinc-300">{[r.bodyPart, r.notes].filter(Boolean).join(" · ") || "—"}</td>
                  <td className="px-3 py-1.5 text-xs text-zinc-500">{when(r.newsUpdatedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="space-y-2" aria-labelledby="recent">
        <h2 id="recent" className="fcf-h2">Recent status changes we observed</h2>
        {report.recent.length ? (
          <ol className="space-y-1 text-sm">
            {report.recent.map((e) => (
              <li key={e.id} className="flex flex-wrap gap-2">
                <span className="w-36 shrink-0 text-xs text-zinc-500">{when(e.observedAt)}</span>
                <span className="font-medium">{e.name}</span>
                <span className="text-xs text-zinc-500">{e.team}</span>
                <span>{e.status ? `${e.status}${e.bodyPart ? ` (${e.bodyPart}${e.notes ? `, ${e.notes}` : ""})` : ""}` : <span className="text-emerald-400">cleared</span>}</span>
              </li>
            ))}
          </ol>
        ) : (
          <p className="text-sm text-zinc-500">History starts with our first sync and builds up daily.</p>
        )}
      </section>
    </div>
  );
}
