import { GLYPHS, PageHero } from "@/components/PageHero";
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { PlayerAvatar } from "@/components/PlayerAvatar";
import { BREAKOUT_WEIGHTS } from "@/lib/breakouts/score";
import { breakouts, type Window } from "@/lib/breakouts/service";
import { prisma } from "@/lib/db";

export const metadata: Metadata = { title: "Breakout Detector" };

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const signed = (x: number | null, d = 1) => (x == null ? "—" : `${x > 0 ? "+" : ""}${x.toFixed(d)}`);
const COMPONENT_COLORS: Record<string, string> = {
  // validated dark-mode categorical slots 1-5, in fixed order
  minutes: "#3987e5",
  production: "#d95926",
  usage: "#199e70",
  efficiency: "#c98500",
  opportunity: "#d55181",
};

export default async function BreakoutsPage({ searchParams }: PageProps<"/breakouts">) {
  await connection(); // uses today's date: always render fresh
  const sp = await searchParams;
  const window = ([7, 14, 30].includes(Number(one(sp.window))) ? Number(one(sp.window)) : 14) as Window;
  const mode = one(sp.mode) === "redraft" ? "redraft" : "dynasty";
  const availableOnly = one(sp.available) === "1";
  const leagues = await prisma.league.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } });
  const leagueParam = one(sp.league);
  const leagueId = leagueParam === "none" ? null : leagueParam && /^\d{6,25}$/.test(leagueParam) ? leagueParam : leagues[0]?.id ?? null;
  const data = await breakouts({ leagueId, window, mode });
  let rows = data.rows.filter((r) => r.score >= 15);
  if (availableOnly && leagueId) rows = rows.filter((r) => !r.rosteredBy);
  rows = rows.slice(0, 60);
  const href = (patch: Record<string, string>) => {
    const p = new URLSearchParams({ window: String(window), mode, league: leagueId ?? "none", ...(availableOnly ? { available: "1" } : {}), ...patch });
    return `/breakouts?${p}`;
  };
  const pill = (active: boolean) => `rounded-md px-3 py-1 text-sm ${active ? "bg-orange-500 font-medium text-zinc-950" : "text-zinc-300 hover:bg-zinc-800"}`;
  const dateStr = (d: Date) => d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

  return (
    <div className="space-y-5">
      <PageHero eyebrow="Breakout Detector" title="Catch them" accent="early." glyph={GLYPHS.breakouts}>
        
        <p className="text-sm text-zinc-400">
          Players whose minutes, usage, production and opportunity are rising. Last {window} days ({dateStr(data.windowStart)}–{dateStr(data.latestGame)})
          vs. their baseline (last season at half weight + this season before the window). Scored 0–100:{" "}
          {Object.entries(BREAKOUT_WEIGHTS).map(([k, w]) => `${k} ${w}`).join(" · ")}.
          {mode === "dynasty" ? " Dynasty mode scales by age (young breakouts stick more often)." : " Redraft mode ignores age."}
        </p>
      </PageHero>

      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 fcf-card p-2">
        <div className="flex gap-1" role="group" aria-label="Window">
          {[7, 14, 30].map((w) => <Link key={w} href={href({ window: String(w) })} className={pill(window === w)}>{w} days</Link>)}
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

      <div className="flex flex-wrap gap-3 text-xs text-zinc-400" aria-label="Score legend">
        {Object.keys(BREAKOUT_WEIGHTS).map((k) => (
          <span key={k} className="flex items-center gap-1"><span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: COMPONENT_COLORS[k] }} />{k}</span>
        ))}
      </div>

      <div className="overflow-x-auto fcf-card">
        <table className="w-full text-sm">
          <thead className="bg-zinc-900 text-xs uppercase tracking-wide text-zinc-400">
            <tr>
              <th className="px-3 py-2 text-left">Player</th>
              <th className="px-3 py-2 text-left" style={{ minWidth: 150 }}>Breakout score</th>
              <th className="px-2 py-2 text-right" title="Change in minutes per game vs baseline">Min Δ 7/14/30d</th>
              <th className="px-2 py-2 text-right">FP/G</th>
              <th className="px-3 py-2 text-left">Why</th>
              <th className="px-2 py-2 text-right">{mode === "dynasty" ? "Dynasty" : "Redraft"} value</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.sleeperId} className="border-t border-zinc-800/70 align-top">
                <td className="px-3 py-2">
                  <span className="flex items-center gap-2">
                    <PlayerAvatar sleeperId={r.sleeperId} nbaId={r.nbaId} name={r.name} team={r.team} size={30} />
                    <span className="min-w-0">
                      <Link href={`/player/${r.sleeperId}${leagueId ? `?league=${leagueId}` : ""}`} className="block truncate font-medium hover:text-orange-400">{r.name}</Link>
                      <span className="text-xs text-zinc-500">{r.position} · {r.team} · {r.age ?? "?"}</span>
                      {r.rosteredBy !== undefined && (
                        r.rosteredBy
                          ? <span className="block text-[11px] text-zinc-500">on {r.rosteredBy}</span>
                          : <span className="mt-0.5 inline-block rounded bg-emerald-500/15 px-1 text-[11px] font-semibold text-emerald-300">waiver</span>
                      )}
                    </span>
                  </span>
                </td>
                <td className="px-3 py-2">
                  <div className="flex items-center gap-2">
                    <span className="w-7 font-mono text-base font-semibold tabular-nums">{r.score}</span>
                    <div className="flex h-2.5 flex-1 overflow-hidden rounded bg-zinc-800" role="img"
                      aria-label={Object.entries(r.components).map(([k, v]) => `${k} ${v.toFixed(0)}`).join(", ")}>
                      {Object.entries(r.components).map(([k, v]) => (
                        <div key={k} title={`${k}: ${v.toFixed(1)} pts`} style={{ width: `${v}%`, backgroundColor: COMPONENT_COLORS[k] }} />
                      ))}
                    </div>
                  </div>
                </td>
                <td className="whitespace-nowrap px-2 py-2 text-right font-mono text-xs">
                  {r.trend.map((t) => (
                    <span key={t.window} className={`ml-1 ${t.mpgDelta != null && t.mpgDelta > 0 ? "text-emerald-400" : "text-zinc-400"}`}>{signed(t.mpgDelta)}</span>
                  ))}
                </td>
                <td className="whitespace-nowrap px-2 py-2 text-right font-mono text-xs">
                  {r.baseline.fpg.toFixed(1)} → <span className="font-semibold text-zinc-100">{r.recent.fpg.toFixed(1)}</span>
                </td>
                <td className="px-3 py-2 text-xs text-zinc-300">
                  <ul className="space-y-0.5">{r.reasons.slice(0, 3).map((x) => <li key={x}>{x}</li>)}</ul>
                </td>
                <td className="px-2 py-2 text-right font-mono text-xs">{(mode === "dynasty" ? r.dynastyValue : r.redraftValue).toLocaleString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length && <p className="p-4 text-sm text-zinc-500">No breakouts match these filters.</p>}
      </div>
      <p className="text-xs text-zinc-500">
        Usage proxy = (FGA + 0.44·FTA + TOV) per 36 minutes, from box scores; true usage needs team-level data. Fantasy points use{" "}
        {data.league?.scoringType === "POINTS" ? "your league's scoring" : "default points scoring"}. Players under 10 min/game in the window are excluded.
      </p>
    </div>
  );
}
