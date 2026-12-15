import { isPublicSite } from "@/lib/public-site";
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { ImportForm } from "@/components/ImportForm";
import { PlayerAvatar } from "@/components/PlayerAvatar";
import { prisma } from "@/lib/db";
import { timeAgo } from "@/lib/format";
import { getRankings, latestSnapshotDate } from "@/lib/values/queries";

const TOOLS: { href: string; title: string; blurb: string; icon: React.ReactNode }[] = [
  { href: "/rankings", title: "Rankings", blurb: "Top 400 dynasty & redraft values, by position and tier.", icon: <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" /> },
  { href: "/trade", title: "Trade Calculator", blurb: "Stud-adjusted verdicts and before/after league ranks.", icon: <path d="M7 4 3 8l4 4M3 8h14M17 20l4-4-4-4M21 16H7" /> },
  { href: "/simulator", title: "Title Odds", blurb: "10,000 simulated seasons. Playoffs, byes, rings.", icon: <path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4ZM7 6H4a3 3 0 0 0 3 4M17 6h3a3 3 0 0 1-3 4" /> },
  { href: "/market", title: "Stock Market", blurb: "Risers, fallers, buy-low and sell-high signals.", icon: <path d="M3 17l6-6 4 4 8-8M15 7h6v6" /> },
  { href: "/picks", title: "Draft Picks", blurb: "Where every pick lands and what it's worth.", icon: <path d="M12 3l2.5 5 5.5.8-4 3.9.9 5.5L12 15.6 7.1 18.2l.9-5.5-4-3.9 5.5-.8L12 3Z" /> },
  { href: "/schedule", title: "Schedule", blurb: "Usable starts, off-nights and waiver streamers.", icon: <path d="M4 5h16v15H4zM4 10h16M9 3v4M15 3v4" /> },
  { href: "/breakouts", title: "Breakouts", blurb: "Snap-share and target spikes, scored 0–100.", icon: <path d="M13 2 4 14h7l-1 8 9-12h-7l1-8Z" /> },
  { href: "/injuries", title: "Injury Impact", blurb: "Who gains when a starter goes down.", icon: <path d="M12 5v14M5 12h14" /> },
  { href: "/rivalries", title: "Rivalries", blurb: "Head-to-head history and shareable cards.", icon: <path d="M14.5 17.5 3 6V3h3l11.5 11.5M13 19l6-6M16 16l4 4M19 21l2-2" /> },
  { href: "/halloffame", title: "Hall of Fame", blurb: "Banners, records and all-time legends.", icon: <path d="M6 9a6 6 0 1 0 12 0A6 6 0 0 0 6 9ZM8.5 14 7 22l5-3 5 3-1.5-8" /> },
];

// Point search engines at the main site address (NEXT_PUBLIC_SITE_URL) rather than the vercel.app copies.
export const metadata: Metadata = { alternates: { canonical: "/" } };

export default function Home() {
  return (
    <div className="space-y-16 pb-8">
      {/* ---------- HERO ---------- */}
      <section className="relative isolate -mx-4 overflow-hidden rounded-none px-4 pb-14 pt-10 sm:mx-0 sm:rounded-3xl sm:px-10 sm:pt-14">
        {/* background: glows, grid, field lines */}
        <div aria-hidden className="absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_top,_#1c1917_0%,_#09090b_70%)]" />
        <div aria-hidden className="fcf-glow absolute -right-32 -top-40 -z-10 h-[34rem] w-[34rem] rounded-full bg-brand-500/30 blur-[120px]" />
        <div aria-hidden className="fcf-glow absolute -bottom-48 -left-32 -z-10 h-[28rem] w-[28rem] rounded-full bg-brand-600/15 blur-[120px] [animation-delay:-7s]" />
        <div aria-hidden className="fcf-grid absolute inset-0 -z-10" />
        <svg aria-hidden viewBox="0 0 600 400" className="absolute -right-24 top-1/2 -z-10 hidden h-[130%] -translate-y-1/2 text-brand-500/15 lg:block" fill="none" stroke="currentColor" strokeWidth="2">
          {/* football field: end zones, yard lines, hash marks */}
          <rect x="20" y="20" width="560" height="360" rx="6" />
          <line x1="70" y1="20" x2="70" y2="380" />
          <line x1="530" y1="20" x2="530" y2="380" />
          {[116, 162, 208, 254, 300, 346, 392, 438, 484].map((x) => <line key={x} x1={x} y1="20" x2={x} y2="380" opacity={x === 300 ? 1 : 0.7} />)}
          {Array.from({ length: 46 }, (_, i) => 70 + i * 10).map((x) => (
            <g key={x} opacity="0.5"><line x1={x} y1="150" x2={x} y2="158" /><line x1={x} y1="242" x2={x} y2="250" /></g>
          ))}
        </svg>

        <div className="grid items-center gap-12 lg:grid-cols-[1.15fr_0.85fr]">
          <div>
            <span className="inline-flex items-center gap-2 rounded-full border border-brand-500/30 bg-brand-500/10 px-3 py-1 text-xs font-semibold uppercase tracking-[0.2em] text-brand-300">
              <span className="h-1.5 w-1.5 rounded-full bg-brand-400 shadow-[0_0_10px_2px_rgba(134,204,69,0.8)]" />
              Dynasty · Redraft · Sleeper, ESPN{isPublicSite() ? "" : ", Yahoo"} &amp; Fantrax
            </span>
            <h1 className="mt-6 font-[family-name:var(--font-display)] uppercase leading-[0.86] tracking-tight">
              <span className="block text-[17vw] text-white sm:text-8xl lg:text-[8.5rem]">Winning</span>
              <span className="fcf-outline block text-[17vw] sm:text-8xl lg:text-[8.5rem]">starts</span>
              <span className="fcf-sheen block text-[17vw] sm:text-8xl lg:text-[8.5rem]">here.</span>
            </h1>
            <p className="mt-6 max-w-xl text-lg text-zinc-300">
              Player values built from over a decade of NFL box scores and snap counts, live league power rankings, title odds and trade
              verdicts for your Sleeper, ESPN{isPublicSite() ? "" : ", Yahoo"} or Fantrax league. <span className="text-white">Stop guessing. Start winning.</span>
            </p>

            <div className="mt-8 max-w-xl rounded-2xl border border-white/10 bg-white/[0.04] p-4 shadow-2xl shadow-brand-950/30 backdrop-blur-md sm:p-5">
              <div className="mb-3 text-sm font-semibold text-zinc-200">Import your league</div>
              <ImportForm yahoo={!isPublicSite()} />
              <p className="mt-2 text-xs text-zinc-500">Pick your site, then paste a league ID or link. Read-only: nothing is ever changed in your league.</p>
            </div>

            <div className="mt-6 flex flex-wrap gap-3 text-sm">
              <Link href="/rankings" className="group inline-flex items-center gap-2 rounded-full bg-brand-500 px-5 py-2.5 font-semibold text-zinc-950 shadow-[0_0_30px_-6px_rgba(105,190,40,0.9)] transition hover:bg-brand-400">
                See the rankings <span className="transition group-hover:translate-x-0.5">→</span>
              </Link>
              <Link href="/trade" className="inline-flex items-center gap-2 rounded-full border border-white/15 px-5 py-2.5 font-semibold text-zinc-100 transition hover:border-brand-400 hover:text-brand-300">
                Check a trade
              </Link>
            </div>
          </div>

          <Suspense fallback={<div className="h-96 animate-pulse rounded-3xl bg-white/[0.03]" />}>
            <TopFive />
          </Suspense>
        </div>
      </section>

      <Suspense fallback={null}>
        <Ticker />
      </Suspense>

      <Suspense fallback={null}>
        <Stats />
      </Suspense>

      {/* ---------- TOOLS ---------- */}
      <section aria-labelledby="tools" className="space-y-6">
        <div className="flex items-end justify-between gap-4">
          <h2 id="tools" className="font-[family-name:var(--font-display)] text-4xl uppercase tracking-tight sm:text-5xl">
            Your <span className="text-brand-400">edge</span>
          </h2>
          <p className="hidden max-w-sm text-right text-sm text-zinc-400 sm:block">Every tool runs on your league&apos;s scoring, rosters and settings.</p>
        </div>
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {TOOLS.map((t) => (
            <li key={t.href}>
              <Link
                href={t.href}
                className="group relative flex h-full flex-col gap-3 overflow-hidden rounded-2xl border border-white/10 bg-gradient-to-b from-white/[0.05] to-transparent p-4 transition duration-300 hover:-translate-y-1 hover:border-brand-500/50 hover:shadow-[0_10px_40px_-12px_rgba(105,190,40,0.55)]"
              >
                <span aria-hidden className="absolute -right-10 -top-10 h-24 w-24 rounded-full bg-brand-500/0 blur-2xl transition duration-300 group-hover:bg-brand-500/30" />
                <svg aria-hidden viewBox="0 0 24 24" className="h-7 w-7 text-brand-400" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  {t.icon}
                </svg>
                <span className="font-semibold text-white">{t.title}</span>
                <span className="text-sm text-zinc-400">{t.blurb}</span>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      {/* ---------- ABOUT (also what search engines read) ---------- */}
      <section aria-labelledby="about" className="relative overflow-hidden rounded-3xl border border-white/10 bg-gradient-to-br from-brand-500/[0.08] via-white/[0.02] to-transparent p-6 sm:p-10">
        <span className="text-xs font-semibold uppercase tracking-[0.2em] text-brand-300">About The Gridiron Capital</span>
        <h2 id="about" className="mt-3 font-[family-name:var(--font-display)] text-4xl uppercase leading-none tracking-tight sm:text-5xl">
          Built for <span className="text-brand-400">dynasty</span> fantasy football
        </h2>
        <div className="mt-6 grid gap-6 text-zinc-300 md:grid-cols-2">
          <p>
            The Gridiron Capital is built for dynasty fantasy football managers who want an edge. Our{" "}
            <Link href="/rankings" className="font-semibold text-white underline decoration-brand-500/60 underline-offset-4 hover:text-brand-300">dynasty football rankings</Link>{" "}
            value every QB, RB, WR and TE with a five-year projection built from every NFL season since 2013: production per snap,
            snap share, depth chart, age curves by position, injuries and how similar players developed. 1QB and superflex values are both built in. They update every
            morning with the latest stats, so you&apos;re never working from stale numbers.
          </p>
          <p>
            Our{" "}
            <Link href="/trade" className="font-semibold text-white underline decoration-brand-500/60 underline-offset-4 hover:text-brand-300">dynasty trade calculator</Link>{" "}
            runs on those same values, so you know who wins a deal before you send it: stud-adjusted verdicts, draft pick values and how the
            trade moves your team in your league&apos;s power rankings. Import your Sleeper, ESPN, Yahoo or Fantrax league and every tool uses your
            scoring, rosters and settings.
          </p>
        </div>
      </section>

      {/* ---------- LEAGUES ---------- */}
      <section aria-labelledby="leagues" className="space-y-4">
        <h2 id="leagues" className="font-[family-name:var(--font-display)] text-3xl uppercase tracking-tight sm:text-4xl">
          Your <span className="text-brand-400">leagues</span>
        </h2>
        <Suspense fallback={<p className="text-sm text-zinc-500">Loading…</p>}>
          <SavedLeagues />
        </Suspense>
      </section>
    </div>
  );
}

/** Today's top five dynasty assets (real model values). */
async function TopFive() {
  await connection();
  const { players } = await getRankings("default", "dynasty");
  const top = players.slice(0, 5);
  if (!top.length) return null;
  return (
    <div className="relative">
      <div aria-hidden className="absolute -inset-4 -z-10 rounded-[2rem] bg-gradient-to-br from-brand-500/25 via-transparent to-transparent blur-2xl" />
      <div className="rounded-3xl border border-white/10 bg-zinc-950/70 p-5 backdrop-blur-xl">
        <div className="mb-4 flex items-center justify-between">
          <span className="font-[family-name:var(--font-display)] text-2xl uppercase tracking-wide">Top 5 dynasty</span>
          <Link href="/rankings" className="text-xs font-semibold uppercase tracking-wider text-brand-400 hover:text-brand-300">Full board →</Link>
        </div>
        <ol className="space-y-2">
          {top.map((p, i) => (
            <li key={p.sleeperId}>
              <Link
                href={`/player/${p.sleeperId}`}
                className="group flex items-center gap-3 rounded-2xl border border-transparent p-2 transition hover:border-brand-500/30 hover:bg-white/[0.04]"
              >
                <span className={`w-7 text-center font-[family-name:var(--font-display)] text-3xl ${i === 0 ? "text-brand-400" : "text-zinc-600"}`}>{i + 1}</span>
                <PlayerAvatar sleeperId={p.sleeperId} gsisId={p.gsisId} name={p.name} size={46} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold text-white group-hover:text-brand-300">{p.name}</span>
                  <span className="text-xs text-zinc-400">{p.position} · {p.team ?? "FA"} · age {p.age ?? "—"}</span>
                </span>
                <span className="text-right">
                  <span className="block font-mono text-lg font-bold text-white">{(p.dynastyValue / 100).toFixed(1)}</span>
                  <span className="text-xs uppercase tracking-wider text-zinc-500">value</span>
                </span>
              </Link>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}

/** Scrolling ticker of the top 20 with 7-day moves (real model values). */
async function Ticker() {
  await connection();
  const { players } = await getRankings("default", "dynasty");
  const list = players.slice(0, 20);
  if (!list.length) return null;
  const item = (p: (typeof list)[number], k: string) => (
    <Link key={k} href={`/player/${p.sleeperId}`} className="flex shrink-0 items-center gap-2 px-5 text-sm hover:text-brand-300">
      <span className="font-semibold text-zinc-200">{p.name}</span>
      <span className="font-mono text-zinc-400">{(p.dynastyValue / 100).toFixed(1)}</span>
      {p.change7 != null && Math.abs(p.change7) >= 5 && (
        <span className={`font-mono text-xs ${p.change7 > 0 ? "text-emerald-400" : "text-red-400"}`}>
          {p.change7 > 0 ? "▲" : "▼"}{(Math.abs(p.change7) / 100).toFixed(1)}
        </span>
      )}
      <span aria-hidden className="text-brand-500/50">◆</span>
    </Link>
  );
  return (
    <div className="relative -mx-4 overflow-hidden border-y border-white/10 bg-white/[0.02] py-3 sm:mx-0 sm:rounded-full sm:border" aria-label="Top 20 dynasty values, 7-day change">
      <div aria-hidden className="pointer-events-none absolute inset-y-0 left-0 z-10 w-16 bg-gradient-to-r from-zinc-950 to-transparent" />
      <div aria-hidden className="pointer-events-none absolute inset-y-0 right-0 z-10 w-16 bg-gradient-to-l from-zinc-950 to-transparent" />
      <div className="fcf-marquee flex w-max">
        {list.map((p) => item(p, `a${p.sleeperId}`))}
        <div aria-hidden className="flex">{list.map((p) => item(p, `b${p.sleeperId}`))}</div>
      </div>
    </div>
  );
}

/** Real counts from our database. */
async function Stats() {
  await connection();
  const [games, seasons, leagues, latest] = await Promise.all([
    prisma.playerGameLog.count(),
    prisma.playerSeasonStats.groupBy({ by: ["season"] }).then((r) => r.length),
    prisma.league.count(),
    latestSnapshotDate("default"),
  ]);
  const stats = [
    { n: "400", label: "players valued daily" },
    { n: games.toLocaleString(), label: "NFL box scores analyzed" },
    { n: String(seasons), label: "seasons of history in the model" },
    { n: "10,000", label: "simulated seasons per league" },
  ];
  return (
    <section aria-label="By the numbers" className="grid grid-cols-2 gap-px overflow-hidden rounded-3xl border border-white/10 bg-white/10 lg:grid-cols-4">
      {stats.map((s) => (
        <div key={s.label} className="bg-zinc-950 p-6">
          <div className="font-[family-name:var(--font-display)] text-4xl tracking-tight text-white sm:text-5xl">{s.n}</div>
          <div className="mt-1 text-sm text-zinc-400">{s.label}</div>
        </div>
      ))}
      <p className="col-span-2 bg-zinc-950 px-6 pb-4 text-xs text-zinc-500 lg:col-span-4">
        {leagues} league{leagues === 1 ? "" : "s"} imported{latest ? ` · values updated ${latest.toISOString().slice(0, 10)}` : ""}
      </p>
    </section>
  );
}

async function SavedLeagues() {
  await connection();
  const leagues = await prisma.league.findMany({
    orderBy: { lastSyncedAt: "desc" },
    select: { id: true, name: true, season: true, totalRosters: true, lastSyncedAt: true },
  });
  if (leagues.length === 0) return <p className="text-sm text-zinc-500">None yet. Import one above to get started.</p>;
  return (
    <ul className="grid gap-3 sm:grid-cols-2">
      {leagues.map((l) => (
        <li key={l.id}>
          <Link
            href={`/league/${l.id}`}
            className="group flex items-center justify-between rounded-2xl border border-white/10 bg-gradient-to-r from-brand-500/10 via-transparent to-transparent px-5 py-4 transition hover:border-brand-500/50"
          >
            <span>
              <span className="block font-semibold text-white group-hover:text-brand-300">{l.name}</span>
              <span className="text-sm text-zinc-400">
                {l.season} · {l.totalRosters} teams · synced {timeAgo(l.lastSyncedAt)}
              </span>
            </span>
            <span className="text-xl text-brand-400 transition group-hover:translate-x-1" aria-hidden>→</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
