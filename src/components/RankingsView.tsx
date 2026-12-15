import Link from "next/link";
import { prisma } from "@/lib/db";
import { leagueFormatOf } from "@/lib/model/run";
import { PlayerAvatar } from "./PlayerAvatar";
import { teamInfo } from "@/lib/teams";
import { POSITIONS } from "@/lib/model/rankings";
import { getRankings, resolveProfile, type Mode, type RankedPlayer } from "@/lib/values/queries";

type View = "all" | "tiers" | "rookies";

export interface RankingsParams {
  position?: string;
  mode?: string;
  view?: string;
  league?: string;
  format?: string;
}

function hrefFor(base: RankingsParams, patch: Partial<RankingsParams>) {
  const p = { ...base, ...patch };
  const path = p.position ? `/rankings/${p.position.toLowerCase()}` : "/rankings";
  const q = new URLSearchParams();
  if (p.mode && (p.mode !== "dynasty" || p.league)) q.set("mode", p.mode);
  if (p.view && p.view !== "all") q.set("view", p.view);
  if (p.league) q.set("league", p.league);
  if (!p.league && p.format === "sf") q.set("format", "sf");
  const s = q.toString();
  return s ? `${path}?${s}` : path;
}

function Pill({ href, active, children }: { href: string; active: boolean; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      className={`rounded-full px-3 py-1 text-sm font-medium transition ${active ? "bg-brand-500 text-zinc-950" : "text-zinc-300 hover:bg-white/10 hover:text-white"}`}
    >
      {children}
    </Link>
  );
}

function Change({ v }: { v: number | null }) {
  if (v == null) return <span className="text-zinc-600">—</span>;
  if (v === 0) return <span className="text-zinc-500">0</span>;
  return (
    <span className={`rounded-full px-1.5 py-0.5 ${v > 0 ? "bg-emerald-500/10 text-emerald-300" : "bg-red-500/10 text-red-300"}`}>
      {v > 0 ? `▲${v}` : `▼${-v}`}
    </span>
  );
}

export async function RankingsView({ params }: { params: RankingsParams }) {
  const position = params.position?.toUpperCase();
  // Redraft leagues (e.g. every ESPN league) open in Redraft mode unless Dynasty is picked.
  const leagueIsRedraft = params.league
    ? ((await prisma.league.findUnique({ where: { id: params.league }, select: { settings: true } }))?.settings as { type?: number } | undefined)?.type !== 2
    : false;
  const mode: Mode = params.mode === "redraft" || (!params.mode && leagueIsRedraft) ? "redraft" : "dynasty";
  const view: View = params.view === "tiers" || params.view === "rookies" ? params.view : "all";
  const profile = await resolveProfile(params.league, params.format);
  const leagues = await prisma.league.findMany({ select: { id: true, name: true, slotCounts: true }, orderBy: { name: "asc" } });
  const thisLeague = leagues.find((l) => l.id === profile);
  const isSuperflex = profile === "default-sf" || (!!thisLeague && leagueFormatOf(thisLeague) === "superflex");
  const formatQ = profile === "default-sf" ? "sf" : undefined;

  const { date, players } = await getRankings(profile, mode);
  let rows = players;
  // Each player is listed only at his position.
  if (position) rows = rows.filter((p) => p.position === position);
  if (view === "rookies") rows = rows.filter((p) => p.isRookie);

  const value = (p: RankedPlayer) => (mode === "dynasty" ? p.dynastyValue : p.redraftValue);
  const rank = (p: RankedPlayer) => (mode === "dynasty" ? p.overallRank : p.redraftRank);
  const posRank = (p: RankedPlayer) => (mode === "dynasty" ? p.posRank : p.redraftPosRank);
  const tier = (p: RankedPlayer) => (mode === "dynasty" ? p.tier : p.redraftTier);
  const base = { ...params, position: params.position, format: params.league ? undefined : formatQ };

  return (
    <div className="space-y-5">
      <section className="relative isolate overflow-hidden rounded-3xl border border-white/10 px-5 py-6 sm:px-7">
        <div aria-hidden className="absolute inset-0 -z-10 bg-[linear-gradient(120deg,#1c1917_0%,#09090b_55%,#0c1220_100%)]" />
        <div aria-hidden className="fcf-glow absolute -left-20 -top-24 -z-10 h-64 w-64 rounded-full bg-brand-500/20 blur-[90px]" />
        <div aria-hidden className="fcf-grid absolute inset-0 -z-10" />
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.25em] text-brand-300">
              {mode === "dynasty" ? "Dynasty" : "Redraft"} rankings{view === "rookies" ? " · rookies" : ""}
            </p>
            <h1 className="mt-1 font-[family-name:var(--font-display)] text-5xl uppercase leading-none tracking-tight sm:text-6xl">
              {position ?? "Overall"} <span className="fcf-sheen">{view === "rookies" ? "Rookies" : "Top " + Math.min(rows.length, 400)}</span>
            </h1>
          </div>
          <div className="flex flex-wrap gap-2 text-xs">
            <span className="rounded-full border border-white/10 bg-white/5 px-3 py-1 text-zinc-300">
              {profile.startsWith("default") ? "Default scoring (full PPR, 12 teams)" : thisLeague?.name}
            </span>
            <span className={`rounded-full px-3 py-1 font-semibold ${isSuperflex ? "bg-brand-500/15 text-brand-300 ring-1 ring-brand-500/40" : "border border-white/10 bg-white/5 text-zinc-300"}`}>
              {isSuperflex ? "Superflex" : "1QB"}
            </span>
            {date && <span className="rounded-full border border-white/10 bg-white/5 px-3 py-1 text-zinc-400">Updated {date.toISOString().slice(0, 10)}</span>}
          </div>
        </div>
        <p className="mt-3 max-w-3xl text-sm text-zinc-400">
          {mode === "dynasty"
            ? "5-year value: points over a replacement-level starter at each position, projected Y1–Y5 (Y1 = the rest of this season) and weighted 1.00 / 0.85 / 0.70 / 0.55 / 0.45, scaled 0–10,000."
            : "Redraft: the rest of this season only, scaled 0–10,000."}
          {isSuperflex
            ? " Superflex: teams start two quarterbacks, so QBs are scarce and worth more."
            : " 1QB: one quarterback per lineup, so QBs are plentiful and worth less."}
        </p>
      </section>

      <div className="fcf-card grid gap-3 p-3 sm:grid-cols-2 lg:flex lg:flex-wrap lg:items-center lg:gap-x-6">
        <Group label="Format">
          <Pill href={hrefFor(base, { mode: "dynasty" })} active={mode === "dynasty"}>Dynasty</Pill>
          <Pill href={hrefFor(base, { mode: "redraft" })} active={mode === "redraft"}>Redraft</Pill>
        </Group>
        <Group label="Position">
          <Pill href={hrefFor(base, { position: undefined })} active={!position}>All</Pill>
          {POSITIONS.map((p) => (
            <Pill key={p} href={hrefFor(base, { position: p })} active={position === p}>{p}</Pill>
          ))}
        </Group>
        <Group label="View">
          <Pill href={hrefFor(base, { view: "all" })} active={view === "all"}>List</Pill>
          <Pill href={hrefFor(base, { view: "tiers" })} active={view === "tiers"}>Tiers</Pill>
          <Pill href={hrefFor(base, { view: "rookies" })} active={view === "rookies"}>Rookies</Pill>
        </Group>
        <Group label="League">
          <Pill href={hrefFor(base, { league: undefined, format: undefined })} active={profile === "default"}>1QB</Pill>
          <Pill href={hrefFor(base, { league: undefined, format: "sf" })} active={profile === "default-sf"}>Superflex</Pill>
          {leagues.map((l) => (
            <Pill key={l.id} href={hrefFor(base, { league: l.id })} active={profile === l.id}>{l.name}</Pill>
          ))}
        </Group>
      </div>

      {!date ? (
        <p className="text-zinc-400">No values yet. Run the stats pipeline and `npm run model:run`.</p>
      ) : (
        <div className="fcf-card overflow-x-auto">
          <table className="w-full text-base">
            <thead className="bg-zinc-900 text-left text-xs uppercase tracking-wide text-zinc-400">
              <tr>
                <th className="w-10 px-2 py-2 sm:w-12 sm:px-3">#</th>
                <th className="px-3 py-2">Player</th>
                <th className="hidden px-3 py-2 sm:table-cell">Pos</th>
                <th className="hidden sm:table-cell px-3 py-2">Team</th>
                <th className="hidden sm:table-cell px-3 py-2 text-right">Age</th>
                <th className="hidden sm:table-cell px-3 py-2 text-right" title="Projected fantasy points per game for the rest of this season">Y1 FP/G</th>
                <th className="px-3 py-2 text-right">Value</th>
                <th className="hidden sm:table-cell px-3 py-2 text-right">7d</th>
                <th className="hidden sm:table-cell px-3 py-2 text-right">30d</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((p, i) => {
                const newTier = view === "tiers" && (i === 0 || tier(rows[i - 1]) !== tier(p));
                return (
                  <Row key={p.sleeperId} p={p} idx={i} rank={position ? posRank(p) : rank(p)}
                    overall={rank(p)} value={value(p)} maxValue={rows.length ? value(rows[0]) : 1} tierHeader={newTier ? tier(p) : null} query={params.league ? `?league=${params.league}` : formatQ ? `?format=${formatQ}` : ""} />
                );
              })}
            </tbody>
          </table>
          {rows.length === 0 && <p className="p-4 text-sm text-zinc-400">No players match.</p>}
        </div>
      )}
    </div>
  );
}

function Group({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-xs font-semibold uppercase tracking-[0.2em] text-zinc-500">{label}</span>
      <div className="fcf-pills flex max-w-full flex-wrap gap-1 rounded-full bg-black/30 p-1 ring-1 ring-white/5">{children}</div>
    </div>
  );
}

const TIER_COLORS = ["#f59e0b", "#f97316", "#ef4444", "#ec4899", "#a855f7", "#6366f1", "#0ea5e9", "#14b8a6", "#22c55e", "#84cc16"];

function Row({ p, idx, rank, overall, value, maxValue, tierHeader, query }: {
  p: RankedPlayer; idx: number; rank: number; overall: number; value: number; maxValue: number; tierHeader: number | null; query: string;
}) {
  const team = teamInfo(p.team);
  const tierColor = TIER_COLORS[((tierHeader ?? 1) - 1) % TIER_COLORS.length];
  const pct = Math.max(2, Math.min(100, (value / Math.max(1, maxValue)) * 100));
  return (
    <>
      {tierHeader != null && (
        <tr>
          <td colSpan={9} className="px-3 pb-1 pt-4">
            <div className="flex items-center gap-3">
              <span className="rounded-full px-3 py-0.5 text-xs font-bold uppercase tracking-wider text-zinc-950" style={{ background: tierColor, boxShadow: `0 0 14px ${tierColor}88` }}>
                Tier {tierHeader}
              </span>
              <span className="h-px flex-1" style={{ background: `linear-gradient(90deg, ${tierColor}99, transparent)` }} />
            </div>
          </td>
        </tr>
      )}
      <tr className={`border-t border-white/5 ${idx % 2 ? "bg-white/[0.015]" : ""}`}>
        <td className="py-3 pl-2 pr-1 font-mono text-zinc-400 sm:px-3">
          {rank <= 3 ? <span className={`fcf-medal fcf-medal-${rank}`}>{rank}</span> : <span className="inline-block w-7 text-center">{rank}</span>}
          {rank !== overall && <span className="ml-1 text-xs text-zinc-600">({overall})</span>}
        </td>
        <td className="px-2 py-3 sm:px-3">
          <span className="inline-flex items-center gap-2.5 align-middle sm:gap-4">
            <PlayerAvatar sleeperId={p.sleeperId} gsisId={p.gsisId} name={p.name} team={p.team} size={52} phoneSize={40} />
            <span>
              <Link href={`/player/${p.sleeperId}${query}`} className="line-clamp-2 text-[15px] font-bold leading-tight text-zinc-50 hover:text-brand-400 sm:inline sm:text-lg">
                {p.name}
              </Link>
              {p.isRookie && <span className="ml-2 hidden rounded bg-sky-500/15 px-1 align-middle text-xs font-semibold text-sky-300 ring-1 ring-sky-500/30 sm:inline-block">ROOKIE</span>}
              {p.injuryStatus && <span className="ml-2 hidden rounded bg-red-500/15 px-1 align-middle text-xs font-semibold uppercase text-red-300 ring-1 ring-red-500/30 sm:inline-block">{p.injuryStatus}</span>}
              {/* Phones: position, team and tags sit on one line under the name instead of in their own columns. */}
              <span className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-zinc-400 sm:hidden">
                <span className={`fcf-pos fcf-pos-${p.position}`}>{p.position}</span>
                {team?.abbr ?? p.team ?? "FA"}
                <span className="text-zinc-600">·</span>{p.age ?? "?"}
                {p.isRookie && <span className="rounded bg-sky-500/15 px-1 font-semibold text-sky-300 ring-1 ring-sky-500/30">ROOKIE</span>}
                {p.injuryStatus && <span className="rounded bg-red-500/15 px-1 font-semibold uppercase text-red-300 ring-1 ring-red-500/30">{p.injuryStatus}</span>}
              </span>
            </span>
          </span>
        </td>
        <td className="hidden whitespace-nowrap px-3 py-3 sm:table-cell">
          <span className={`fcf-pos fcf-pos-${p.position}`}>{p.position}</span>
          {p.positions.filter((x) => x !== p.position).length > 0 && (
            <span className="ml-1 hidden text-xs text-zinc-500 sm:inline">/{p.positions.filter((x) => x !== p.position).join("/")}</span>
          )}
        </td>
        <td className="hidden sm:table-cell px-3 py-3">
          {team ? (
            <span className="inline-block min-w-[3rem] rounded-md px-2 py-1 text-center text-sm font-bold text-white" style={{ background: team.color, boxShadow: "inset 0 0 0 1px rgba(255,255,255,0.15)" }}>
              {team.abbr}
            </span>
          ) : (
            <span className="text-xs text-zinc-500">{p.team ?? "FA"}</span>
          )}
        </td>
        <td className="hidden sm:table-cell px-3 py-3 text-right font-mono text-zinc-300">{p.age ?? "—"}</td>
        <td className="hidden sm:table-cell px-3 py-3 text-right font-mono text-zinc-300">{p.projection.mid[0]?.toFixed(1)}</td>
        <td className="px-3 py-3 text-right">
          <div className="font-mono text-base font-bold text-zinc-50 sm:text-lg">{value.toLocaleString()}</div>
          <div className="ml-auto mt-1.5 h-1.5 w-16 sm:w-28 overflow-hidden rounded-full bg-white/5">
            <div className="h-full rounded-full bg-gradient-to-r from-brand-600 to-amber-300" style={{ width: `${pct}%` }} />
          </div>
        </td>
        <td className="hidden sm:table-cell px-3 py-3 text-right font-mono text-sm"><Change v={p.change7} /></td>
        <td className="hidden sm:table-cell px-3 py-3 text-right font-mono text-sm"><Change v={p.change30} /></td>
      </tr>
    </>
  );
}
