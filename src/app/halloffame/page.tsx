import { isLeagueId } from "@/lib/league/ids";
import { GLYPHS, PageHero } from "@/components/PageHero";
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { FantasyTeamLogo } from "@/components/FantasyTeamLogo";
import { prisma } from "@/lib/db";
import { DEFAULT_CRITERIA, managerSummaries, recordBook, type HofCriteria } from "@/lib/history/hof";
import { historyGames, historyLogos, loadHistory, managerNames } from "@/lib/history/service";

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
  const [h, logos] = await Promise.all([loadHistory(leagueId, demo), historyLogos(leagueId, demo)]);
  if (!h) {
    return (
      <div className="space-y-6">
        <PageHero eyebrow="Hall of Fame" title="Legends" accent="only." glyph={GLYPHS.halloffame}>
          <p className="text-base text-zinc-300">No league history yet. The Hall of Fame uses Sleeper league history: import or refresh one first.</p>
        </PageHero>
      </div>
    );
  }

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
  const rosterOf = (seasonId: string, rid: number | null) => h.rosters.find((x) => x.seasonId === seasonId && x.rosterId === rid);
  const rosterName = (seasonId: string, rid: number | null) => {
    const r = rosterOf(seasonId, rid);
    return r ? r.teamName ?? r.ownerName ?? `Team ${rid}` : "—";
  };
  /** Display name: the manager's name, or the franchise's latest team name (m.name is already the right one for each mode). */
  const subtitle = (key: string) => (by === "manager" ? names.get(key)?.team : null);

  return (
    <div className="space-y-6">
      <PageHero eyebrow="Hall of Fame" title="Legends" accent="only." glyph={GLYPHS.halloffame}>
        <p className="text-base text-zinc-300">
          {h.leagueName}&apos;s all-time greats: titles, finals runs, records and the managers who&apos;ve earned a spot in the Hall
          ({h.seasons.map((s) => s.season).join(", ")}). Titles and playoff records count completed seasons only.
        </p>
      </PageHero>

      {demo ? (
        <div role="note" className="fcf-card flex flex-wrap items-center gap-3 border-fuchsia-500/40 p-4 text-base text-fuchsia-200">
          <span className="rounded-md bg-fuchsia-500 px-2 py-0.5 text-sm font-bold text-fuchsia-950">DEMO DATA</span>
          A made-up 8-team league with 3 completed seasons, to preview the Hall of Fame. Not your league.
          <Link href={keep({ demo: "0" })} className="font-semibold underline">Back to your league</Link>
        </div>
      ) : (
        complete.length === 0 && (
          <div role="note" className="fcf-card p-4 text-base text-zinc-300">
            No completed seasons yet: your league&apos;s history starts in {h.seasons[0]?.season}. Records below are this season so far; titles, finals and
            inductions fill in when the season ends.{" "}
            <Link href={keep({ demo: "1" })} className="font-semibold text-orange-400 underline">Preview with demo data</Link>
          </div>
        )
      )}

      {complete.length > 0 && (
        <section aria-labelledby="banners">
          <h2 id="banners" className="fcf-h2">Championship banners</h2>
          <ul className="flex flex-wrap gap-4">
            {[...complete].reverse().map((s) => {
              const champ = rosterOf(s.id, s.championRosterId);
              const champKey = champ ? (by === "manager" ? champ.ownerId ?? "" : `roster:${champ.rosterId}`) : "";
              return (
                <li key={s.id} className="flex w-44 flex-col items-center border-t-4 border-amber-400 bg-gradient-to-b from-amber-400/25 via-amber-400/5 to-zinc-900 px-3 pb-8 pt-5 text-center shadow-[0_10px_30px_-12px_rgba(251,191,36,0.5)]"
                  style={{ clipPath: "polygon(0 0, 100% 0, 100% 90%, 50% 100%, 0 90%)" }}>
                  <span className="text-sm font-bold tracking-[0.2em] text-amber-300">{s.season}</span>
                  <span className="text-xs font-semibold tracking-[0.25em] text-amber-200/80">CHAMPION</span>
                  <div className="mt-3"><FantasyTeamLogo src={logos[champKey] ?? logos[champ?.ownerId ?? ""]} name={rosterName(s.id, s.championRosterId)} size={56} /></div>
                  <span className="mt-2 text-base font-bold leading-tight">{rosterName(s.id, s.championRosterId)}</span>
                  <span className="mt-1 text-sm text-zinc-400">def. {rosterName(s.id, s.runnerUpRosterId)}</span>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <section aria-labelledby="rank">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <h2 id="rank" className="fcf-h2 !mb-0">All-time {by === "manager" ? "managers" : "franchises"}</h2>
          <div className="flex gap-1 rounded-full bg-black/30 p-1 ring-1 ring-white/5">
            <Link href={keep({ by: "manager", manager: "" })} className={`rounded-full px-4 py-1.5 text-sm font-semibold ${by === "manager" ? "bg-orange-500 text-zinc-950" : "text-zinc-300 hover:text-white"}`}>Managers</Link>
            <Link href={keep({ by: "franchise", manager: "" })} className={`rounded-full px-4 py-1.5 text-sm font-semibold ${by === "franchise" ? "bg-orange-500 text-zinc-950" : "text-zinc-300 hover:text-white"}`}>Franchises</Link>
          </div>
        </div>
        <ol className="space-y-4">
          {rows.map((m, i) => {
            const isSel = selected?.key === m.key;
            return (
              <li key={m.key} className={`fcf-card p-5 ${m.inducted ? "!border-amber-400/50 shadow-[0_0_30px_-10px_rgba(251,191,36,0.45)]" : ""} ${isSel ? "!border-orange-500/60" : ""}`}>
                <div className="flex flex-wrap items-center gap-4">
                  <span className={`w-7 text-center font-[family-name:var(--font-display)] text-2xl ${i === 0 ? "text-amber-300" : "text-zinc-500"}`}>{i + 1}</span>
                  <FantasyTeamLogo src={logos[m.key]} name={m.name} size={56} />
                  <div className="min-w-[11rem] flex-1">
                    <Link href={keep({ manager: isSel ? "" : m.key })} className="text-xl font-bold hover:text-orange-400">{m.name}</Link>
                    {subtitle(m.key) && subtitle(m.key) !== m.name && <div className="text-sm text-zinc-400">{subtitle(m.key)}</div>}
                    {m.inducted && (
                      <span className="mt-1 inline-block whitespace-nowrap rounded-md bg-gradient-to-r from-amber-300 to-amber-500 px-2 py-0.5 text-sm font-bold text-zinc-950">★ HALL OF FAMER</span>
                    )}
                  </div>
                  <div className="ml-auto text-right">
                    <div className="font-[family-name:var(--font-display)] text-4xl leading-none text-orange-400">{m.score}</div>
                    <div className="text-xs uppercase tracking-wider text-zinc-500">HoF score</div>
                  </div>
                </div>
                <div className="mt-4 grid grid-cols-3 gap-2 sm:grid-cols-6">
                  {[
                    ["🏆 Titles", String(m.titles), m.titles > 0 ? "text-amber-300" : "text-zinc-50"],
                    ["Finals", String(m.finals), "text-zinc-50"],
                    ["Playoffs", String(m.playoffApps), "text-zinc-50"],
                    ["Record", `${m.wins}-${m.losses}${m.ties ? `-${m.ties}` : ""}`, "text-zinc-50"],
                    ["Win %", pct(m.winPct), "text-zinc-50"],
                    ["Points", Math.round(m.pointsFor).toLocaleString(), "text-zinc-50"],
                  ].map(([k, v, c]) => (
                    <div key={k} className="rounded-xl bg-black/30 px-2 py-2.5 text-center ring-1 ring-white/5">
                      <div className={`text-lg font-bold ${c}`}>{v}</div>
                      <div className="text-xs text-zinc-400">{k}</div>
                    </div>
                  ))}
                </div>
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm text-zinc-400">
                  <span>{m.seasons.length} season{m.seasons.length === 1 ? "" : "s"} · playoff record {m.playoffWins}-{m.playoffLosses}</span>
                  <Link href={keep({ manager: isSel ? "" : m.key })} className="font-semibold text-orange-400 hover:text-orange-300">
                    {isSel ? "Hide seasons ▲" : "Season by season ▼"}
                  </Link>
                </div>

                {isSel && (
                  <ul className="mt-4 space-y-2" aria-label={`${m.name} season by season`}>
                    {m.seasons.map((s) => (
                      <li key={s.season} className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl bg-white/[0.03] px-4 py-3 ring-1 ring-white/5">
                        <span className="w-12 font-[family-name:var(--font-display)] text-xl text-zinc-300">{s.season}</span>
                        <span className="min-w-0 flex-1 text-base font-semibold">{s.teamName ?? "—"}</span>
                        <span className="font-mono text-base">{s.wins}-{s.losses}{s.ties ? `-${s.ties}` : ""}</span>
                        <span className="text-sm text-zinc-400">seed {s.seed ?? "—"} · {Math.round(s.pointsFor).toLocaleString()} pts</span>
                        <span className={`rounded-md px-2 py-0.5 text-sm font-semibold ${s.finish === "Champion" ? "bg-amber-400 text-zinc-950" : "bg-white/5 text-zinc-300"}`}>{s.finish}</span>
                        {s.awards.length > 0 && <span className="w-full text-sm text-orange-300">{s.awards.join(" · ")}</span>}
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            );
          })}
        </ol>
      </section>

      <section aria-labelledby="records">
        <h2 id="records" className="fcf-h2">League record book</h2>
        {records.length ? (
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {records.map((r) => (
              <li key={r.label} className="fcf-card p-5">
                <div className="text-sm font-semibold uppercase tracking-wider text-orange-300">{r.label}</div>
                <div className="mt-1 font-[family-name:var(--font-display)] text-4xl leading-none text-zinc-50">{r.value}</div>
                <div className="mt-3 flex items-center gap-2">
                  <div className="flex -space-x-2">
                    {r.keys.map((k) => <FantasyTeamLogo key={k} src={logos[k]} name={label(k)} size={32} />)}
                  </div>
                  <span className="min-w-0 text-base font-semibold">{r.who}</span>
                </div>
                <div className="mt-1 text-sm text-zinc-400">{r.when}</div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="fcf-card p-5 text-base text-zinc-400">No completed games yet.</p>
        )}
      </section>

      <section aria-labelledby="criteria">
        <h2 id="criteria" className="fcf-h2">Hall of Fame rules</h2>
        <form action="/halloffame" className="fcf-card grid gap-4 p-5 sm:grid-cols-3 lg:grid-cols-6">
          {leagueId && <input type="hidden" name="league" value={leagueId} />}
          {demo && <input type="hidden" name="demo" value="1" />}
          <input type="hidden" name="by" value={by} />
          {([
            ["title", "Points per title", criteria.title],
            ["finals", "Per finals trip", criteria.finals],
            ["playoffs", "Per playoff trip", criteria.playoffs],
            ["winPct", "× win % (0–1)", criteria.winPct],
            ["minSeasons", "Min. seasons", criteria.minSeasons],
            ["threshold", "Score to get in", criteria.threshold],
          ] as const).map(([name, text, value]) => (
            <label key={name} className="flex flex-col gap-1.5">
              <span className="text-sm text-zinc-300">{text}</span>
              <input type="number" name={name} defaultValue={value} min={0} step="any" className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 font-mono text-base" />
            </label>
          ))}
          <div className="flex items-center gap-4 sm:col-span-3 lg:col-span-6">
            <button className="rounded-md bg-orange-500 px-4 py-2 text-base font-medium text-zinc-950 hover:bg-orange-400">Apply</button>
            <Link href={`/halloffame?${new URLSearchParams({ ...(leagueId ? { league: leagueId } : {}), ...(demo ? { demo: "1" } : {}) })}`} className="text-base text-zinc-400 hover:text-orange-400">Reset to defaults</Link>
          </div>
        </form>
        <p className="mt-3 text-sm text-zinc-500">
          HoF score = titles × {criteria.title} + finals × {criteria.finals} + playoff trips × {criteria.playoffs} + win % × {criteria.winPct}.
          A manager gets in at {criteria.threshold}+ with at least {criteria.minSeasons} completed season{criteria.minSeasons === 1 ? "" : "s"}. Your settings are saved in the link, so you can share them.
        </p>
      </section>
    </div>
  );
}
