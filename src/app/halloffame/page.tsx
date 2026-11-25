import { isLeagueId } from "@/lib/league/ids";
import { GLYPHS, PageHero } from "@/components/PageHero";
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { prisma } from "@/lib/db";
import { DEFAULT_CRITERIA, managerSummaries, recordBook, type HofCriteria } from "@/lib/history/hof";
import { historyGames, loadHistory, managerNames } from "@/lib/history/service";

export const metadata: Metadata = { title: "Hall of Fame" };

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const num = (v: string | undefined, d: number, lo = 0, hi = 1000) => {
  const n = Number(v);
  return Number.isFinite(n) && v !== undefined && v !== "" ? Math.min(hi, Math.max(lo, n)) : d;
};
const pct = (x: number) => x.toFixed(3).replace(/^0/, "");

export default async function HallOfFamePage({ searchParams }: PageProps<"/halloffame">) {
  await connection();
  const sp = await searchParams;
  const demo = one(sp.demo) === "1";
  const by = one(sp.by) === "franchise" ? "franchise" : "manager";
  const leagues = await prisma.league.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } });
  const lp = one(sp.league);
  const leagueId = lp && isLeagueId(lp) ? lp : leagues[0]?.id ?? null;
  const h = await loadHistory(leagueId, demo);
  if (!h) return <p className="text-zinc-400">No league history imported yet. Import or refresh a league first.</p>;

  const criteria: HofCriteria = {
    title: num(one(sp.title), DEFAULT_CRITERIA.title),
    finals: num(one(sp.finals), DEFAULT_CRITERIA.finals),
    playoffs: num(one(sp.playoffs), DEFAULT_CRITERIA.playoffs),
    winPct: num(one(sp.winPct), DEFAULT_CRITERIA.winPct),
    minSeasons: num(one(sp.minSeasons), DEFAULT_CRITERIA.minSeasons, 0, 30),
    threshold: num(one(sp.threshold), DEFAULT_CRITERIA.threshold, 0, 10000),
  };
  const games = historyGames(h);
  const names = managerNames(h);
  const label = (k: string) => names.get(k)?.team ?? names.get(k)?.name ?? k;
  const rows = managerSummaries(h.seasons, h.rosters, h.brackets, games, criteria, by);
  const records = recordBook(games, label);
  const complete = h.seasons.filter((s) => s.status === "complete");
  const selected = rows.find((r) => r.key === one(sp.manager));
  const keep = (patch: Record<string, string>) => {
    const p = new URLSearchParams({
      ...(leagueId ? { league: leagueId } : {}), ...(demo ? { demo: "1" } : {}), by,
      title: String(criteria.title), finals: String(criteria.finals), playoffs: String(criteria.playoffs),
      winPct: String(criteria.winPct), minSeasons: String(criteria.minSeasons), threshold: String(criteria.threshold), ...patch,
    });
    return `/halloffame?${p}`;
  };
  const rosterName = (seasonId: string, rid: number | null) => {
    const r = h.rosters.find((x) => x.seasonId === seasonId && x.rosterId === rid);
    return r ? r.teamName ?? r.ownerName ?? `Team ${rid}` : "—";
  };

  return (
    <div className="space-y-6">
      <PageHero eyebrow="Hall of Fame" title="Legends" accent="only." glyph={GLYPHS.halloffame}>
        
        <p className="text-sm text-zinc-400">
          {h.leagueName}: all-time managers and franchises from imported Sleeper history ({h.seasons.map((s) => s.season).join(", ")}).
          Championships and playoff records count completed seasons only.
        </p>
      </PageHero>

      {demo ? (
        <div role="note" className="rounded-lg border border-fuchsia-500/50 bg-fuchsia-500/10 p-3 text-sm text-fuchsia-200">
          <span className="font-bold">DEMO DATA</span>: a made-up 8-team league with 3 completed seasons, to preview the Hall of Fame. Not your league.{" "}
          <Link href={keep({ demo: "0" })} className="underline">Back to your league</Link>
        </div>
      ) : (
        complete.length === 0 && (
          <div role="note" className="rounded-lg border border-zinc-700 bg-zinc-900/60 p-3 text-sm text-zinc-300">
            No completed seasons yet: this league&apos;s Sleeper history starts in {h.seasons[0]?.season}. Records below are this season to date; titles,
            finals and inductions fill in when the season ends.{" "}
            <Link href={keep({ demo: "1" })} className="text-orange-400 underline">Preview with demo data</Link>
          </div>
        )
      )}

      {complete.length > 0 && (
        <section aria-labelledby="banners">
          <h2 id="banners" className="fcf-h2">Championship banners</h2>
          <ul className="flex flex-wrap gap-3">
            {complete.map((s) => (
              <li key={s.id} className="flex w-36 flex-col items-center rounded-b-xl border border-t-4 border-amber-400 bg-gradient-to-b from-amber-400/20 to-zinc-900 px-3 py-4 text-center"
                style={{ clipPath: "polygon(0 0, 100% 0, 100% 88%, 50% 100%, 0 88%)" }}>
                <span className="text-xs font-semibold tracking-widest text-amber-300">{s.season} CHAMPION</span>
                <span className="mt-1 text-2xl" aria-hidden>🏆</span>
                <span className="mt-1 text-sm font-bold">{rosterName(s.id, s.championRosterId)}</span>
                <span className="text-xs text-zinc-400">def. {rosterName(s.id, s.runnerUpRosterId)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="space-y-2" aria-labelledby="rank">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="rank" className="fcf-h2">All-time {by === "manager" ? "managers" : "franchises"}</h2>
          <div className="flex gap-1 text-sm">
            <Link href={keep({ by: "manager", manager: "" })} className={`rounded-md px-3 py-1 ${by === "manager" ? "bg-orange-500 font-medium text-zinc-950" : "text-zinc-300 hover:bg-zinc-800"}`}>Managers</Link>
            <Link href={keep({ by: "franchise", manager: "" })} className={`rounded-md px-3 py-1 ${by === "franchise" ? "bg-orange-500 font-medium text-zinc-950" : "text-zinc-300 hover:bg-zinc-800"}`}>Franchises</Link>
          </div>
        </div>
        <div className="overflow-x-auto fcf-card">
          <table className="w-full text-sm">
            <thead className="bg-zinc-900 text-xs uppercase tracking-wide text-zinc-400">
              <tr>
                <th className="px-3 py-2 text-left">{by === "manager" ? "Manager" : "Franchise"}</th>
                <th className="px-2 py-2 text-center">Seasons</th>
                <th className="px-2 py-2 text-center">🏆</th>
                <th className="px-2 py-2 text-center">Finals</th>
                <th className="px-2 py-2 text-center">Playoffs</th>
                <th className="px-2 py-2 text-center">Playoff W-L</th>
                <th className="px-2 py-2 text-center">Record</th>
                <th className="px-2 py-2 text-right">Win %</th>
                <th className="px-2 py-2 text-right">Points</th>
                <th className="px-2 py-2 text-right">HoF score</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((m) => (
                <tr key={m.key} className={`border-t border-zinc-800/70 ${selected?.key === m.key ? "bg-zinc-900" : ""}`}>
                  <td className="px-3 py-1.5">
                    <Link href={keep({ manager: m.key })} className="font-medium hover:text-orange-400">{by === "manager" ? m.name : label(m.key)}</Link>
                    {by === "manager" && names.get(m.key)?.team && <span className="ml-1 text-xs text-zinc-500">{names.get(m.key)?.team}</span>}
                    {m.inducted && <span className="ml-2 rounded bg-amber-400 px-1 text-xs font-bold text-zinc-950">INDUCTED</span>}
                  </td>
                  <td className="px-2 py-1.5 text-center font-mono">{m.seasons.length}</td>
                  <td className="px-2 py-1.5 text-center font-mono">{m.titles}</td>
                  <td className="px-2 py-1.5 text-center font-mono">{m.finals}</td>
                  <td className="px-2 py-1.5 text-center font-mono">{m.playoffApps}</td>
                  <td className="px-2 py-1.5 text-center font-mono">{m.playoffWins}-{m.playoffLosses}</td>
                  <td className="px-2 py-1.5 text-center font-mono">{m.wins}-{m.losses}{m.ties ? `-${m.ties}` : ""}</td>
                  <td className="px-2 py-1.5 text-right font-mono">{pct(m.winPct)}</td>
                  <td className="px-2 py-1.5 text-right font-mono">{Math.round(m.pointsFor).toLocaleString()}</td>
                  <td className="px-2 py-1.5 text-right font-mono font-semibold">{m.score}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {selected && (
        <section className="space-y-2 fcf-card p-4" aria-labelledby="profile">
          <h2 id="profile" className="fcf-h2">{by === "manager" ? selected.name : label(selected.key)}: profile</h2>
          <p className="text-sm text-zinc-400">
            {selected.titles} title{selected.titles === 1 ? "" : "s"} · {selected.finals} finals · {selected.playoffApps} playoff trips · {selected.wins}-{selected.losses} ({pct(selected.winPct)}) · HoF score {selected.score}
            {selected.inducted ? " · Hall of Famer" : ""}
          </p>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-xs uppercase text-zinc-400">
                <tr><th className="py-1 text-left">Season</th><th className="text-left">Team</th><th className="text-center">Record</th><th className="text-center">Seed</th><th className="text-right">Points</th><th className="text-left pl-3">Finish</th><th className="text-left">Awards</th></tr>
              </thead>
              <tbody>
                {selected.seasons.map((s) => (
                  <tr key={s.season} className="border-t border-zinc-800/70">
                    <td className="py-1">{s.season}</td>
                    <td className="text-zinc-300">{s.teamName ?? "—"}</td>
                    <td className="text-center font-mono">{s.wins}-{s.losses}{s.ties ? `-${s.ties}` : ""}</td>
                    <td className="text-center font-mono">{s.seed ?? "—"}</td>
                    <td className="text-right font-mono">{Math.round(s.pointsFor).toLocaleString()}</td>
                    <td className={`pl-3 ${s.finish === "Champion" ? "font-semibold text-amber-300" : ""}`}>{s.finish}</td>
                    <td className="text-xs text-zinc-400">{s.awards.join(" · ") || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <section className="space-y-2" aria-labelledby="records">
        <h2 id="records" className="fcf-h2">League record book</h2>
        {records.length ? (
          <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {records.map((r) => (
              <li key={r.label} className="fcf-card p-3">
                <div className="text-xs uppercase tracking-wide text-zinc-400">{r.label}</div>
                <div className="font-mono text-xl font-semibold">{r.value}</div>
                <div className="text-sm">{r.who}</div>
                <div className="text-xs text-zinc-500">{r.when}</div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-zinc-500">No completed games yet.</p>
        )}
      </section>

      <section className="space-y-2" aria-labelledby="criteria">
        <h2 id="criteria" className="fcf-h2">Hall of Fame criteria</h2>
        <form action="/halloffame" className="grid gap-3 fcf-card p-3 text-sm sm:grid-cols-3 lg:grid-cols-6">
          {leagueId && <input type="hidden" name="league" value={leagueId} />}
          {demo && <input type="hidden" name="demo" value="1" />}
          <input type="hidden" name="by" value={by} />
          {([
            ["title", "Points per title", criteria.title],
            ["finals", "Per finals trip", criteria.finals],
            ["playoffs", "Per playoff trip", criteria.playoffs],
            ["winPct", "× win % (0–1)", criteria.winPct],
            ["minSeasons", "Min. seasons", criteria.minSeasons],
            ["threshold", "Score to induct", criteria.threshold],
          ] as const).map(([name, text, value]) => (
            <label key={name} className="flex flex-col gap-1">
              <span className="text-xs text-zinc-400">{text}</span>
              <input type="number" name={name} defaultValue={value} min={0} step="any" className="rounded-md border border-zinc-700 bg-zinc-900 px-2 py-1 font-mono" />
            </label>
          ))}
          <div className="flex items-end gap-2 sm:col-span-3 lg:col-span-6">
            <button className="rounded-md bg-orange-500 px-3 py-1.5 font-medium text-zinc-950 hover:bg-orange-400">Apply</button>
            <Link href={`/halloffame?${new URLSearchParams({ ...(leagueId ? { league: leagueId } : {}), ...(demo ? { demo: "1" } : {}) })}`} className="text-zinc-400 hover:text-orange-400">Reset to defaults</Link>
          </div>
        </form>
        <p className="text-xs text-zinc-500">
          HoF score = titles × {criteria.title} + finals × {criteria.finals} + playoff trips × {criteria.playoffs} + win% × {criteria.winPct}.
          Inducted when score ≥ {criteria.threshold} with at least {criteria.minSeasons} completed season{criteria.minSeasons === 1 ? "" : "s"}. Settings live in the link, so you can share them.
        </p>
      </section>
    </div>
  );
}
