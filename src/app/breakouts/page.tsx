import { isLeagueId } from "@/lib/league/ids";
import { GLYPHS, PageHero } from "@/components/PageHero";
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { PlayerAvatar } from "@/components/PlayerAvatar";
import { TeamLogo } from "@/components/TeamLogo";
import { BREAKOUT_WEIGHTS } from "@/lib/breakouts/score";
import { breakouts, type Window } from "@/lib/breakouts/service";
import { prisma } from "@/lib/db";

export const metadata: Metadata = { title: "Breakout Detector" };

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const signed = (x: number | null, d = 1) => (x == null ? "—" : `${x > 0 ? "+" : ""}${x.toFixed(d)}`);

export default async function BreakoutsPage({ searchParams }: PageProps<"/breakouts">) {
  await connection(); // uses today's date: always render fresh
  const sp = await searchParams;
  const window = ([2, 4, 6].includes(Number(one(sp.window))) ? Number(one(sp.window)) : 4) as Window;
  const mode = one(sp.mode) === "redraft" ? "redraft" : "dynasty";
  const availableOnly = one(sp.available) === "1";
  const leagues = await prisma.league.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } });
  const leagueParam = one(sp.league);
  const leagueId = leagueParam === "none" ? null : leagueParam && isLeagueId(leagueParam) ? leagueParam : leagues[0]?.id ?? null;
  const data = await breakouts({ leagueId, window, mode });
  let rows = data.rows.filter((r) => r.score >= 15);
  if (availableOnly && leagueId) rows = rows.filter((r) => !r.rosteredBy);
  rows = rows.slice(0, 60);
  const href = (patch: Record<string, string>) => {
    const p = new URLSearchParams({ window: String(window), mode, league: leagueId ?? "none", ...(availableOnly ? { available: "1" } : {}), ...patch });
    return `/breakouts?${p}`;
  };
  const pill = (active: boolean) => `rounded-md px-3 py-1 text-sm ${active ? "bg-brand-500 font-medium text-zinc-950" : "text-zinc-300 hover:bg-zinc-800"}`;

  return (
    <div className="space-y-5">
      <PageHero eyebrow="Breakout Detector" title="Catch them" accent="early." glyph={GLYPHS.breakouts}>
        
        <p className="text-base text-zinc-300">
          Players whose role is growing right now: more snaps, more touches and targets, more fantasy points. Comparing the last {window} weeks
          (weeks {data.firstWeek}–{data.latestWeek}) with how they played before.
          {mode === "dynasty" ? " Dynasty mode favors young players, whose breakouts tend to stick." : ""}
        </p>
      </PageHero>

      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 fcf-card p-2">
        <div className="flex gap-1" role="group" aria-label="Window">
          {[2, 4, 6].map((w) => <Link key={w} href={href({ window: String(w) })} className={pill(window === w)}>{w} weeks</Link>)}
        </div>
        <div className="flex gap-1" role="group" aria-label="Mode">
          <Link href={href({ mode: "dynasty" })} className={pill(mode === "dynasty")}>Dynasty</Link>
          <Link href={href({ mode: "redraft" })} className={pill(mode === "redraft")}>Redraft</Link>
        </div>
        <div className="flex flex-wrap gap-1" role="group" aria-label="League">
          <Link href={href({ league: "none" })} className={pill(!leagueId)}>No league</Link>
          {leagues.map((l) => <Link key={l.id} href={href({ league: l.id })} className={pill(leagueId === l.id)}>{l.name}</Link>)}
        </div>
        {leagueId && (
          <Link href={href(availableOnly ? { available: "0" } : { available: "1" })} className={pill(availableOnly)}>
            {availableOnly ? "✓ " : ""}Waiver-available only
          </Link>
        )}
      </div>

      <ol className="grid gap-5 lg:grid-cols-2">
        {rows.map((r, i) => {
          const snapDelta = r.trend.find((t) => t.window === window)?.snapDelta ?? null;
          const fpgDelta = r.recent.fpg - r.baseline.fpg;
          const scoreColor = r.score >= 60 ? "#22c55e" : r.score >= 35 ? "#f97316" : "#a1a1aa";
          return (
            <li key={r.sleeperId} className="fcf-card flex flex-col p-4 sm:p-5">
              <div className="flex items-center gap-3 sm:gap-4">
                <span className="w-5 shrink-0 text-center font-mono text-base text-zinc-500 sm:w-6 sm:text-lg">{i + 1}</span>
                <span className="shrink-0"><PlayerAvatar sleeperId={r.sleeperId} name={r.name} team={r.team} size={52} /></span>
                <div className="min-w-0 flex-1">
                  <Link href={`/player/${r.sleeperId}${leagueId ? `?league=${leagueId}` : ""}`} className="block truncate text-lg font-bold hover:text-brand-400 sm:text-xl">{r.name}</Link>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-zinc-300 sm:text-base">
                    <span>{r.position}</span>
                    <TeamLogo team={r.team} size={18} />
                    <span className="text-zinc-400">· age {r.age ?? "?"}</span>
                  </div>
                  {r.rosteredBy !== undefined && (
                    r.rosteredBy
                      ? <div className="mt-1 truncate text-xs text-zinc-400 sm:text-sm">On {r.rosteredBy}</div>
                      : <span className="mt-1 inline-block rounded-md bg-emerald-500/15 px-2 py-0.5 text-sm font-semibold text-emerald-300">On waivers</span>
                  )}
                </div>
                <div className="flex h-14 w-14 shrink-0 flex-col sm:h-16 sm:w-16 items-center justify-center rounded-full ring-4" style={{ ["--tw-ring-color" as string]: scoreColor, boxShadow: `0 0 18px ${scoreColor}55` }}
                  title="Breakout score, 0–100">
                  <span className="text-xl font-black leading-none sm:text-2xl" style={{ color: scoreColor }}>{r.score}</span>
                  <span className="text-[0.6rem] uppercase tracking-wider text-zinc-400 sm:text-[0.7rem]">score</span>
                </div>
              </div>

              <div className="mt-5 grid grid-cols-2 gap-3">
                <div className="rounded-xl bg-black/30 p-3 ring-1 ring-white/5">
                  <div className="text-sm text-zinc-400">Fantasy pts / game</div>
                  <div className="mt-1 text-xl font-bold">
                    <span className="text-zinc-400">{r.baseline.fpg.toFixed(1)}</span>
                    <span className="mx-1.5 text-zinc-500">→</span>
                    <span className="text-zinc-50">{r.recent.fpg.toFixed(1)}</span>
                  </div>
                  <div className={`text-sm font-semibold ${fpgDelta >= 0 ? "text-emerald-400" : "text-red-400"}`}>{signed(fpgDelta)} per game</div>
                </div>
                <div className="rounded-xl bg-black/30 p-3 ring-1 ring-white/5">
                  <div className="text-sm text-zinc-400">Snap share</div>
                  <div className="mt-1 text-xl font-bold">
                    <span className="text-zinc-400">{r.baseline.snap.toFixed(0)}%</span>
                    <span className="mx-1.5 text-zinc-500">→</span>
                    <span className="text-zinc-50">{r.recent.snap.toFixed(0)}%</span>
                  </div>
                  <div className={`text-sm font-semibold ${snapDelta != null && snapDelta > 0 ? "text-emerald-400" : "text-zinc-400"}`}>{signed(snapDelta, 0)} points</div>
                </div>
              </div>

              {r.reasons.length > 0 && (
                <ul className="mt-4 space-y-1.5 text-base text-zinc-200">
                  {r.reasons.slice(0, 3).map((x) => (
                    <li key={x} className="flex gap-2"><span className="text-brand-400">▲</span><span>{x}</span></li>
                  ))}
                </ul>
              )}

              <div className="mt-auto pt-4 text-sm text-zinc-400">
                {mode === "dynasty" ? "Dynasty" : "Redraft"} value <span className="font-semibold text-zinc-200">{(mode === "dynasty" ? r.dynastyValue : r.redraftValue).toLocaleString()}</span>
              </div>
            </li>
          );
        })}
      </ol>
      {!rows.length && <p className="fcf-card p-5 text-base text-zinc-400">No breakouts match these filters.</p>}
      <p className="text-sm text-zinc-500">
        Score is 0–100 and blends snap share, fantasy production, touch and target volume, efficiency and opportunity ({Object.entries(BREAKOUT_WEIGHTS).map(([k, w]) => `${k} ${w}`).join(", ")}).
        Fantasy points use {data.league?.scoringType === "POINTS" ? "your league's scoring" : "default scoring"}. Players under 25% of snaps in the window are left out.
      </p>
    </div>
  );
}
