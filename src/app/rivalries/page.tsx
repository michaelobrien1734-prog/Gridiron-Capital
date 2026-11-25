import { isLeagueId } from "@/lib/league/ids";
import { GLYPHS, PageHero } from "@/components/PageHero";
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { CopyLinkButton } from "@/components/CopyLinkButton";
import { prisma } from "@/lib/db";
import { allRivalries, rivalry } from "@/lib/history/rivalry";
import { historyGames, loadHistory, managerNames } from "@/lib/history/service";

export const metadata: Metadata = { title: "Rivalry Tracker" };

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default async function RivalriesPage({ searchParams }: PageProps<"/rivalries">) {
  await connection();
  const sp = await searchParams;
  const demo = one(sp.demo) === "1";
  const leagues = await prisma.league.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } });
  const lp = one(sp.league);
  const leagueId = lp && isLeagueId(lp) ? lp : leagues[0]?.id ?? null;
  const h = await loadHistory(leagueId, demo);
  if (!h) return <p className="text-zinc-400">No league history imported yet. Import or refresh a league first.</p>;
  const games = historyGames(h);
  const names = managerNames(h);
  const label = (k: string) => names.get(k)?.team ?? names.get(k)?.name ?? k;
  const list = allRivalries(games);
  const a = one(sp.a);
  const b = one(sp.b);
  const detail = a && b ? rivalry(games, a, b) : null;
  const base = (patch: Record<string, string>) => {
    const p = new URLSearchParams({ ...(leagueId ? { league: leagueId } : {}), ...(demo ? { demo: "1" } : {}), ...patch });
    return `/rivalries?${p}`;
  };
  const cardUrl = detail ? `/api/rivalry-card?${new URLSearchParams({ ...(leagueId ? { league: leagueId } : {}), ...(demo ? { demo: "1" } : {}), a: detail.a, b: detail.b })}` : null;
  const seasonsDone = h.seasons.filter((s) => s.status === "complete").length;

  return (
    <div className="space-y-6">
      <PageHero eyebrow="Rivalry Tracker" title="Settle the" accent="score." glyph={GLYPHS.rivalries}>
        
        <p className="text-sm text-zinc-400">
          Head-to-head history between managers, from imported Sleeper matchups only ({h.seasons.map((s) => s.season).join(", ")}; {games.length} completed games).
        </p>
      </PageHero>

      {demo ? (
        <div role="note" className="rounded-lg border border-fuchsia-500/50 bg-fuchsia-500/10 p-3 text-sm text-fuchsia-200">
          <span className="font-bold">DEMO DATA</span>: a made-up 8-team league with 3 seasons, to preview how multi-season rivalries look. Not your league.{" "}
          <Link href={base({ demo: "0" })} className="underline">Back to your league</Link>
        </div>
      ) : (
        seasonsDone === 0 && (
          <div role="note" className="rounded-lg border border-zinc-700 bg-zinc-900/60 p-3 text-sm text-zinc-300">
            This league&apos;s Sleeper history starts this season, so rivalries cover {h.seasons.at(-1)?.season} regular-season games so far.
            Playoff meetings and multi-season records appear automatically as seasons finish (or if Sleeper links previous seasons).{" "}
            <Link href={base({ demo: "1" })} className="text-orange-400 underline">Preview with demo data</Link>
          </div>
        )
      )}

      {detail && detail.meetings.length > 0 && cardUrl && (
        <section className="space-y-3 fcf-card p-4" aria-labelledby="pair">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="pair" className="fcf-h2">{label(detail.a)} vs {label(detail.b)}</h2>
            <Link href={base({})} className="text-sm text-zinc-400 hover:text-orange-400">All rivalries</Link>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            {[
              ["Series", `${detail.aWins}–${detail.bWins}${detail.ties ? `–${detail.ties}` : ""}`],
              ["Rivalry score", `${detail.score}/100`],
              ["Points", `${detail.aPoints.toFixed(0)}–${detail.bPoints.toFixed(0)}`],
              ["Avg margin", detail.avgMargin.toFixed(1)],
              ["Streak", detail.streak.who ? `${label(detail.streak.who === "a" ? detail.a : detail.b)} ${detail.streak.length}` : "—"],
            ].map(([k, v]) => (
              <div key={k} className="rounded-md border border-zinc-800 p-2">
                <div className="text-xs text-zinc-400">{k}</div>
                <div className="font-mono text-lg font-semibold">{v}</div>
              </div>
            ))}
          </div>
          <p className="text-xs text-zinc-500">
            Score parts: volume {detail.parts.volume.toFixed(0)}/35 · closeness {detail.parts.closeness.toFixed(0)}/30 · balance {detail.parts.balance.toFixed(0)}/20 · playoffs {detail.parts.playoffs.toFixed(0)}/15.
            Upset = the winner&apos;s season win% entering the week was at least .250 below the loser&apos;s.
          </p>

          <h3 className="fcf-h2 fcf-h2-sm pt-2">Matchup timeline</h3>
          <ol className="relative space-y-2 border-l border-zinc-700 pl-4">
            {detail.meetings.map((m, i) => (
              <li key={i} className="text-sm">
                <span className={`absolute -left-[5px] mt-1.5 h-2.5 w-2.5 rounded-full ${m.winner === "a" ? "bg-sky-400" : m.winner === "b" ? "bg-orange-400" : "bg-zinc-400"}`} aria-hidden />
                <span className="text-zinc-400">{m.season} · week {m.week}{m.kind === "playoff" ? (m.titleGame ? " · 🏆 championship" : " · playoffs") : ""}</span>{" "}
                <span className="font-mono">
                  <span className={m.winner === "a" ? "font-bold text-zinc-50" : "text-zinc-400"}>{m.aPts.toFixed(1)}</span>–
                  <span className={m.winner === "b" ? "font-bold text-zinc-50" : "text-zinc-400"}>{m.bPts.toFixed(1)}</span>
                </span>{" "}
                <span className="text-zinc-300">{m.winner === "tie" ? "tie" : `${label(m.winner === "a" ? detail.a : detail.b)} by ${m.margin.toFixed(1)}`}</span>
                {m.upset && <span className="ml-2 rounded bg-amber-400 px-1 text-xs font-bold text-zinc-950">UPSET</span>}
                {detail.closest === m && <span className="ml-2 rounded bg-sky-500/20 px-1 text-xs font-bold text-sky-300">CLOSEST</span>}
              </li>
            ))}
          </ol>

          <h3 className="fcf-h2 fcf-h2-sm pt-2">Shareable card</h3>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={cardUrl} alt={`Rivalry card: ${label(detail.a)} vs ${label(detail.b)}, ${detail.aWins}-${detail.bWins}`} className="w-full max-w-xl fcf-card" />
          <div className="flex flex-wrap gap-2">
            <a href={cardUrl} download="rivalry.png" className="rounded-md bg-orange-500 px-3 py-1.5 text-sm font-medium text-zinc-950 hover:bg-orange-400">Download image</a>
            <CopyLinkButton path={cardUrl} />
          </div>
        </section>
      )}

      <section className="space-y-2" aria-labelledby="list">
        <h2 id="list" className="fcf-h2">Top rivalries</h2>
        <div className="overflow-x-auto fcf-card">
          <table className="w-full text-sm">
            <thead className="bg-zinc-900 text-xs uppercase tracking-wide text-zinc-400">
              <tr>
                <th className="px-3 py-2 text-left">Matchup</th>
                <th className="px-2 py-2 text-center">Series</th>
                <th className="px-2 py-2 text-right">Score</th>
                <th className="px-2 py-2 text-right">Avg margin</th>
                <th className="px-2 py-2 text-right">Closest</th>
                <th className="px-2 py-2 text-center">Upsets</th>
                <th className="px-2 py-2 text-center">Playoff games</th>
              </tr>
            </thead>
            <tbody>
              {list.slice(0, 25).map((r) => (
                <tr key={`${r.a}|${r.b}`} className="border-t border-zinc-800/70">
                  <td className="px-3 py-1.5">
                    <Link href={base({ a: r.a, b: r.b })} className="font-medium hover:text-orange-400">{label(r.a)} vs {label(r.b)}</Link>
                  </td>
                  <td className="px-2 py-1.5 text-center font-mono">{r.aWins}–{r.bWins}{r.ties ? `–${r.ties}` : ""}</td>
                  <td className="px-2 py-1.5 text-right font-mono font-semibold">{r.score}</td>
                  <td className="px-2 py-1.5 text-right font-mono">{r.avgMargin.toFixed(1)}</td>
                  <td className="px-2 py-1.5 text-right font-mono">{r.closest?.margin.toFixed(1) ?? "—"}</td>
                  <td className="px-2 py-1.5 text-center font-mono">{r.upsets}</td>
                  <td className="px-2 py-1.5 text-center font-mono">{r.playoffMeetings}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!list.length && <p className="p-4 text-sm text-zinc-500">No completed head-to-head games yet.</p>}
        </div>
        <p className="text-xs text-zinc-500">Rivalry score (0–100) = volume 35 + closeness 30 + balance 20 + playoff meetings 15. Click a matchup for its timeline and card.</p>
      </section>
    </div>
  );
}
