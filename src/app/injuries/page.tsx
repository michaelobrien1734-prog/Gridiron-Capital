import { isLeagueId } from "@/lib/league/ids";
import { GLYPHS, PageHero } from "@/components/PageHero";
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { PlayerAvatar } from "@/components/PlayerAvatar";
import { TeamLogo } from "@/components/TeamLogo";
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
  Doubtful: "bg-brand-600 text-brand-50",
  Questionable: "bg-amber-400 text-zinc-950",
  DTD: "bg-amber-400 text-zinc-950",
};

function Avail({ rosteredBy }: { rosteredBy: string | null | undefined }) {
  if (rosteredBy === undefined) return null;
  return rosteredBy ? (
    <span className="text-sm text-zinc-400">· on {rosteredBy}</span>
  ) : (
    <span className="rounded-md bg-emerald-500/15 px-2 py-0.5 text-sm font-semibold text-emerald-300">On waivers</span>
  );
}

export default async function InjuriesPage({ searchParams }: PageProps<"/injuries">) {
  await connection(); // uses today's date: always render fresh
  const sp = await searchParams;
  const leagues = await prisma.league.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } });
  const leagueParam = one(sp.league);
  const leagueId = leagueParam === "none" ? null : leagueParam && isLeagueId(leagueParam) ? leagueParam : leagues[0]?.id ?? null;
  const showAll = one(sp.all) === "1";
  const report = await injuryReport(leagueId);
  const significant = report.rows.filter((r) => r.mpg >= 30 || r.redraftValue >= 800 || r.dynastyValue >= 1500);
  const minor = report.rows.filter((r) => !significant.includes(r));
  const href = (patch: Record<string, string>) => {
    const p = new URLSearchParams({ league: leagueId ?? "none", ...(showAll ? { all: "1" } : {}), ...patch });
    return `/injuries?${p}`;
  };

  return (
    <div className="space-y-6">
      <PageHero eyebrow="Injury Impact" title="Next man" accent="up." glyph={GLYPHS.injuries}>
        
        <p className="text-base text-zinc-300">
          Who&apos;s hurt, and who picks up the snaps. Injury status comes from Sleeper (updated {when(report.lastSync)}).
          &quot;Who steps up&quot; is our estimate, based on this season&apos;s games without the player.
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
        <ul className="space-y-5">
          {significant.map((r) => (
            <li key={r.sleeperId} className="fcf-card p-5 sm:p-6">
              {/* Player + status */}
              <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
                <span className="shrink-0"><PlayerAvatar sleeperId={r.sleeperId} gsisId={r.gsisId} name={r.name} team={r.team} size={60} /></span>
                <div className="min-w-[10rem] flex-1">
                  <Link href={`/player/${r.sleeperId}${leagueId ? `?league=${leagueId}` : ""}`} className="text-xl font-bold leading-tight hover:text-brand-400 sm:text-2xl">
                    {r.name}
                  </Link>
                  <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-zinc-300 sm:text-base">
                    <span>{r.position}</span>
                    <TeamLogo team={r.team} size={20} />
                    <Avail rosteredBy={r.rosteredBy} />
                  </div>
                </div>
                <div className="flex w-full items-center gap-3 sm:block sm:w-auto sm:text-right">
                  <span className={`inline-block rounded-lg px-3 py-1 text-base font-bold ${STATUS_STYLE[r.status] ?? "bg-zinc-700"}`}>{r.status}</span>
                  <div className="text-sm text-zinc-200 sm:mt-1 sm:text-base">{[r.bodyPart, r.notes].filter(Boolean).join(" · ") || "No details yet"}</div>
                </div>
              </div>

              {/* Quick stats */}
              <div className="mt-5 grid grid-cols-3 gap-2 sm:gap-3">
                {[
                  ["Snap %", `${Math.round(r.mpg)}%`],
                  ["Fantasy pts / game", String(r.fpg)],
                  ["Games missed", String(r.gamesWithout)],
                ].map(([label, value]) => (
                  <div key={label} className="rounded-xl bg-black/30 px-2 py-3 text-center ring-1 ring-white/5">
                    <div className="text-xl font-bold text-zinc-50 sm:text-2xl">{value}</div>
                    <div className="text-xs leading-tight text-zinc-400 sm:text-sm">{label}</div>
                  </div>
                ))}
              </div>

              {/* Who benefits */}
              <div className="mt-5">
                <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
                  <h3 className="text-lg font-semibold text-zinc-100">Who steps up</h3>
                  <span className="text-sm text-sky-300">Our estimate</span>
                </div>
                {r.observed.length > 0 || r.projected.length > 0 ? (
                  <ul className="divide-y divide-white/5 overflow-hidden rounded-xl ring-1 ring-white/5">
                    {r.observed.map((o) => (
                      <li key={o.sleeperId} className="flex items-center gap-3 bg-white/[0.02] px-3 py-3 sm:px-4">
                        <span className="shrink-0"><PlayerAvatar sleeperId={o.sleeperId} gsisId={o.gsisId} name={o.name} team={r.team} size={36} /></span>
                        <div className="min-w-0 flex-1">
                          <Link href={`/player/${o.sleeperId}${leagueId ? `?league=${leagueId}` : ""}`} className="block truncate text-base font-semibold hover:text-brand-400">{o.name}</Link>
                          <div className="text-xs text-zinc-400 sm:text-sm">
                            {o.mpgWith.toFixed(0)}% → {o.mpgWithout.toFixed(0)}% of snaps without him <Avail rosteredBy={o.rosteredBy} />
                          </div>
                        </div>
                        <span className="shrink-0 whitespace-nowrap rounded-lg bg-emerald-500/15 px-2 py-1 text-sm font-bold text-emerald-300 sm:px-3 sm:text-lg">+{o.fpgDelta.toFixed(1)} FP/G</span>
                      </li>
                    ))}
                    {r.projected.map((o) => (
                      <li key={o.sleeperId} className="flex items-center gap-3 bg-white/[0.02] px-3 py-3 sm:px-4">
                        <span className="shrink-0"><PlayerAvatar sleeperId={o.sleeperId} gsisId={o.gsisId} name={o.name} team={r.team} size={36} /></span>
                        <div className="min-w-0 flex-1">
                          <Link href={`/player/${o.sleeperId}${leagueId ? `?league=${leagueId}` : ""}`} className="block truncate text-base font-semibold hover:text-brand-400">{o.name}</Link>
                          <div className="text-xs text-zinc-400 sm:text-sm">
                            Next on the depth chart <Avail rosteredBy={o.rosteredBy} />
                            {o.injuryStatus && <span className="ml-1 font-semibold text-red-400">{o.injuryStatus}</span>}
                          </div>
                        </div>
                        <span className="shrink-0 whitespace-nowrap rounded-lg bg-sky-500/15 px-2 py-1 text-sm font-bold text-sky-300 sm:px-3 sm:text-lg">+{Math.round(o.projectedExtraMinutes)}%<span className="hidden sm:inline"> snaps</span></span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-base text-zinc-400">Not enough games yet to tell who benefits.</p>
                )}
              </div>

              <div className="mt-4 text-sm text-zinc-500">Injury news updated {when(r.newsUpdatedAt)}</div>
            </li>
          ))}
        </ul>
      </section>

      <section className="space-y-2" aria-labelledby="minor">
        <div className="flex items-center justify-between">
          <h2 id="minor" className="fcf-h2">Other reported injuries ({minor.length})</h2>
          <Link href={href(showAll ? {} : { all: "1" })} className="text-sm text-brand-400 hover:underline">{showAll ? "Show fewer" : "Show all"}</Link>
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
                      <PlayerAvatar sleeperId={r.sleeperId} gsisId={r.gsisId} name={r.name} team={r.team} size={20} />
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
