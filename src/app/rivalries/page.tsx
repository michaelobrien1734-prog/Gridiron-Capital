import { isLeagueId } from "@/lib/league/ids";
import { GLYPHS, PageHero } from "@/components/PageHero";
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { CopyLinkButton } from "@/components/CopyLinkButton";
import { FantasyTeamLogo } from "@/components/FantasyTeamLogo";
import { prisma } from "@/lib/db";
import { allRivalries, rivalry } from "@/lib/history/rivalry";
import { historyGames, historyLogos, loadHistory, managerNames } from "@/lib/history/service";

export const metadata: Metadata = { title: "Rivalry Tracker" };

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/** 0–100 rivalry score as a colored meter. */
function ScoreMeter({ score }: { score: number }) {
  const color = score >= 70 ? "#ef4444" : score >= 45 ? "#f97316" : "#a1a1aa";
  return (
    <div className="flex items-center gap-2" title="Rivalry score, 0–100">
      <div className="h-2 flex-1 overflow-hidden rounded-full bg-white/5">
        <div className="h-full rounded-full" style={{ width: `${Math.max(3, score)}%`, background: color, boxShadow: `0 0 10px ${color}88` }} />
      </div>
      <span className="w-14 text-right text-sm font-bold" style={{ color }}>{score}/100</span>
    </div>
  );
}

export default async function RivalriesPage({ searchParams }: PageProps<"/rivalries">) {
  await connection();
  const sp = await searchParams;
  const demo = one(sp.demo) === "1";
  const leagues = await prisma.league.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } });
  const lp = one(sp.league);
  const leagueId = lp && isLeagueId(lp) ? lp : leagues[0]?.id ?? null;
  const [h, logos] = await Promise.all([loadHistory(leagueId, demo), historyLogos(leagueId, demo)]);
  if (!h) {
    return (
      <div className="space-y-6">
        <PageHero eyebrow="Rivalry Tracker" title="Settle the" accent="score." glyph={GLYPHS.rivalries}>
          <p className="text-base text-zinc-300">No league history yet. Rivalries come from Sleeper leagues: import or refresh one first.</p>
        </PageHero>
      </div>
    );
  }
  const games = historyGames(h);
  const names = managerNames(h);
  const label = (k: string) => names.get(k)?.team ?? names.get(k)?.name ?? k;
  const owner = (k: string) => names.get(k)?.name ?? null;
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
        <p className="text-base text-zinc-300">
          Every head-to-head in {h.leagueName}: who owns who, the closest games and the biggest upsets. {games.length} completed games
          ({h.seasons.map((s) => s.season).join(", ")}).
        </p>
      </PageHero>

      {demo ? (
        <div role="note" className="fcf-card flex flex-wrap items-center gap-3 border-fuchsia-500/40 p-4 text-base text-fuchsia-200">
          <span className="rounded-md bg-fuchsia-500 px-2 py-0.5 text-sm font-bold text-fuchsia-950">DEMO DATA</span>
          A made-up 8-team league with 3 seasons, to preview multi-season rivalries. Not your league.
          <Link href={base({ demo: "0" })} className="font-semibold underline">Back to your league</Link>
        </div>
      ) : (
        seasonsDone === 0 && (
          <div role="note" className="fcf-card p-4 text-base text-zinc-300">
            Your league&apos;s history starts this season, so rivalries cover {h.seasons.at(-1)?.season} regular-season games so far. Playoff meetings and
            multi-season records fill in as seasons finish.{" "}
            <Link href={base({ demo: "1" })} className="font-semibold text-orange-400 underline">Preview with demo data</Link>
          </div>
        )
      )}

      {detail && detail.meetings.length > 0 && cardUrl && (
        <section className="fcf-card space-y-6 p-5 sm:p-6" aria-labelledby="pair">
          <div className="flex items-center justify-between gap-2">
            <h2 id="pair" className="fcf-h2 !mb-0">Head to head</h2>
            <Link href={base({})} className="text-base text-zinc-400 hover:text-orange-400">← All rivalries</Link>
          </div>

          {/* Face-off */}
          <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3 sm:gap-6">
            {([detail.a, detail.b] as const).map((k, i) => {
              const wins = i === 0 ? detail.aWins : detail.bWins;
              const leading = wins > (i === 0 ? detail.bWins : detail.aWins);
              return (
                <div key={k} className={`flex flex-col items-center text-center ${i === 1 ? "order-3" : ""}`}>
                  <FantasyTeamLogo src={logos[k]} name={label(k)} size={76} />
                  <div className={`mt-2 text-lg font-bold leading-tight sm:text-xl ${leading ? "text-zinc-50" : "text-zinc-300"}`}>{label(k)}</div>
                  {owner(k) && owner(k) !== label(k) && <div className="text-sm text-zinc-400">@{owner(k)}</div>}
                </div>
              );
            })}
            <div className="order-2 text-center">
              <div className="font-[family-name:var(--font-display)] text-5xl leading-none tracking-tight sm:text-7xl">
                <span className={detail.aWins >= detail.bWins ? "text-orange-400" : "text-zinc-300"}>{detail.aWins}</span>
                <span className="text-zinc-600">–</span>
                <span className={detail.bWins >= detail.aWins ? "text-orange-400" : "text-zinc-300"}>{detail.bWins}</span>
              </div>
              <div className="mt-1 text-sm uppercase tracking-widest text-zinc-400">Series{detail.ties ? ` · ${detail.ties} tie${detail.ties > 1 ? "s" : ""}` : ""}</div>
            </div>
          </div>

          <ScoreMeter score={detail.score} />

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              ["Total points", `${detail.aPoints.toFixed(0)}–${detail.bPoints.toFixed(0)}`],
              ["Avg margin", detail.avgMargin.toFixed(1)],
              ["Current streak", detail.streak.who ? `${label(detail.streak.who === "a" ? detail.a : detail.b)} · ${detail.streak.length}` : "—"],
              ["Games played", String(detail.meetings.length)],
            ].map(([k, v]) => (
              <div key={k} className="rounded-xl bg-black/30 p-3 text-center ring-1 ring-white/5">
                <div className="truncate text-xl font-bold text-zinc-50">{v}</div>
                <div className="text-sm text-zinc-400">{k}</div>
              </div>
            ))}
          </div>

          <div>
            <h3 className="fcf-h2 fcf-h2-sm">Every meeting</h3>
            <ol className="space-y-3">
              {[...detail.meetings].reverse().map((m, i) => {
                const winKey = m.winner === "a" ? detail.a : m.winner === "b" ? detail.b : null;
                return (
                  <li key={i} className="flex flex-wrap items-center gap-3 rounded-xl bg-white/[0.03] px-4 py-3 ring-1 ring-white/5">
                    {winKey ? <FantasyTeamLogo src={logos[winKey]} name={label(winKey)} size={40} /> : <span className="h-10 w-10 rounded-full bg-zinc-800" />}
                    <div className="min-w-[10rem] flex-1">
                      <div className="text-base font-semibold">
                        {winKey ? `${label(winKey)} won by ${m.margin.toFixed(1)}` : "Tie"}
                      </div>
                      <div className="text-sm text-zinc-400">
                        {m.season} · week {m.week}
                        {m.kind === "playoff" ? (m.titleGame ? " · 🏆 Championship" : " · Playoffs") : ""}
                      </div>
                    </div>
                    <div className="ml-auto font-mono text-xl">
                      <span className={m.winner === "a" ? "font-bold text-zinc-50" : "text-zinc-500"}>{m.aPts.toFixed(1)}</span>
                      <span className="mx-1 text-zinc-600">–</span>
                      <span className={m.winner === "b" ? "font-bold text-zinc-50" : "text-zinc-500"}>{m.bPts.toFixed(1)}</span>
                    </div>
                    <div className="flex gap-1.5">
                      {m.upset && <span className="rounded-md bg-amber-400 px-2 py-0.5 text-sm font-bold text-zinc-950">UPSET</span>}
                      {detail.closest === m && <span className="rounded-md bg-sky-500/20 px-2 py-0.5 text-sm font-bold text-sky-300 ring-1 ring-sky-500/40">CLOSEST</span>}
                    </div>
                  </li>
                );
              })}
            </ol>
            <p className="mt-2 text-sm text-zinc-500">Upset = the winner&apos;s record that season was at least .250 worse than the loser&apos;s going into the game.</p>
          </div>

          <div>
            <h3 className="fcf-h2 fcf-h2-sm">Share it</h3>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={cardUrl} alt={`Rivalry card: ${label(detail.a)} vs ${label(detail.b)}, ${detail.aWins}-${detail.bWins}`} className="fcf-card w-full max-w-xl" />
            <div className="mt-3 flex flex-wrap gap-2">
              <a href={cardUrl} download="rivalry.png" className="rounded-md bg-orange-500 px-4 py-2 text-base font-medium text-zinc-950 hover:bg-orange-400">Download image</a>
              <CopyLinkButton path={cardUrl} />
            </div>
          </div>
        </section>
      )}

      <section aria-labelledby="list">
        <h2 id="list" className="fcf-h2">Top rivalries</h2>
        {list.length ? (
          <ol className="grid gap-4 md:grid-cols-2">
            {list.slice(0, 20).map((r, i) => (
              <li key={`${r.a}|${r.b}`}>
                <Link href={base({ a: r.a, b: r.b })} className="fcf-card block p-5 hover:!border-orange-500/50">
                  <div className="flex items-center gap-3">
                    <span className="w-6 text-center font-mono text-lg text-zinc-500">{i + 1}</span>
                    <div className="flex -space-x-3">
                      <FantasyTeamLogo src={logos[r.a]} name={label(r.a)} size={48} />
                      <FantasyTeamLogo src={logos[r.b]} name={label(r.b)} size={48} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-base font-bold text-zinc-50">{label(r.a)}</div>
                      <div className="truncate text-base font-bold text-zinc-300"><span className="text-sm font-normal text-zinc-500">vs</span> {label(r.b)}</div>
                    </div>
                    <div className="text-right">
                      <div className="font-[family-name:var(--font-display)] text-3xl leading-none text-orange-400">{r.aWins}–{r.bWins}{r.ties ? `–${r.ties}` : ""}</div>
                      <div className="text-xs uppercase tracking-wider text-zinc-500">series</div>
                    </div>
                  </div>
                  <div className="mt-4"><ScoreMeter score={r.score} /></div>
                  <div className="mt-3 flex flex-wrap gap-2 text-sm">
                    <span className="rounded-full bg-white/5 px-3 py-1 text-zinc-300 ring-1 ring-white/10">Avg margin {r.avgMargin.toFixed(1)}</span>
                    {r.closest && <span className="rounded-full bg-white/5 px-3 py-1 text-zinc-300 ring-1 ring-white/10">Closest {r.closest.margin.toFixed(1)}</span>}
                    {r.upsets > 0 && <span className="rounded-full bg-amber-400/15 px-3 py-1 text-amber-300 ring-1 ring-amber-400/30">{r.upsets} upset{r.upsets > 1 ? "s" : ""}</span>}
                    {r.playoffMeetings > 0 && <span className="rounded-full bg-orange-500/15 px-3 py-1 text-orange-300 ring-1 ring-orange-500/30">{r.playoffMeetings} playoff game{r.playoffMeetings > 1 ? "s" : ""}</span>}
                  </div>
                </Link>
              </li>
            ))}
          </ol>
        ) : (
          <p className="fcf-card p-5 text-base text-zinc-400">No completed head-to-head games yet.</p>
        )}
        <p className="mt-3 text-sm text-zinc-500">
          Rivalry score (0–100) rewards how often teams meet (35), how close the games are (30), how even the series is (20) and playoff meetings (15).
          Tap a rivalry for every game and a shareable card.
        </p>
      </section>
    </div>
  );
}
