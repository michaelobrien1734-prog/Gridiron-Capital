"use client";

import Link from "next/link";
import { Fragment, useState } from "react";
import type { LeagueTeam } from "@/lib/league/queries";
import { OutlookBadge } from "./OutlookBadge";
import { PlayerAvatar } from "./PlayerAvatar";

const COLS = [
  { key: "overall", label: "Overall", title: "Star-weighted dynasty value of players + picks" },
  { key: "current", label: "Current", title: "Best Year-1 starting lineup (projected FP/G)" },
  { key: "future", label: "Future", title: "Star-weighted value of Years 2–5 + picks" },
  { key: "QB", label: "QB", title: "Top players at the position" },
  { key: "RB", label: "RB", title: "Top players at the position" },
  { key: "WR", label: "WR", title: "Top players at the position" },
  { key: "TE", label: "TE", title: "Top players at the position" },
  { key: "picks", label: "Picks", title: "Total value of owned draft picks" },
] as const;
const POSITIONS = ["QB", "RB", "WR", "TE"] as const;
const POS_COLOR: Record<string, string> = {
  QB: "bg-sky-500 text-sky-950",
  RB: "bg-emerald-500 text-emerald-950",
  WR: "bg-violet-400 text-violet-950",
  TE: "bg-pink-500 text-pink-950",
};
const SLOT_DOT: Record<string, { cls: string; label: string }> = {
  STARTER: { cls: "bg-emerald-400", label: "Starting" },
  BENCH: { cls: "bg-amber-400", label: "Bench" },
  IR: { cls: "bg-red-500", label: "IR" },
  TAXI: { cls: "bg-sky-400", label: "Taxi" },
};

/** Diverging green (strong) → neutral → red (weak) by rank; the rank number is always shown. */
function cellStyle(rank: number, n: number): React.CSSProperties {
  const t = n > 1 ? (rank - 1) / (n - 1) : 0;
  const d = Math.abs(t - 0.5) * 2;
  const color = t < 0.5 ? "34, 197, 94" : "239, 68, 68";
  return { backgroundColor: d < 0.1 ? "rgba(113,113,122,0.15)" : `rgba(${color}, ${0.12 + 0.5 * d})` };
}

/** Positional rank color: starter-level (≤ teams) green, rotation-level (≤ 2.5×) yellow, else red. */
function posRankStyle(rank: number | null, teams: number) {
  if (rank == null) return "bg-zinc-800/60 text-zinc-500";
  if (rank <= teams) return "bg-emerald-500/20 text-emerald-300";
  if (rank <= teams * 2.5) return "bg-amber-500/20 text-amber-300";
  return "bg-red-500/20 text-red-300";
}

function valueFor(t: LeagueTeam, key: (typeof COLS)[number]["key"]) {
  const o = t.outlook;
  if (key === "overall") return o.overall.toLocaleString();
  if (key === "current") return `${o.current.toFixed(1)} FP/G`;
  if (key === "future") return o.future.toLocaleString();
  if (key === "picks") return o.picks.toLocaleString();
  return o.positions[key].toLocaleString();
}

function RosterDropdown({ team, leagueId, teams }: { team: LeagueTeam; leagueId: string; teams: number }) {
  return (
    <div className="sticky left-0 w-[calc(100vw-2.5rem)] space-y-4 p-3 sm:static sm:w-auto sm:p-4">
      <div className="flex flex-wrap items-center gap-4 text-xs text-zinc-400">
        {Object.values(SLOT_DOT).map((s) => (
          <span key={s.label} className="flex items-center gap-1.5"><span className={`h-2 w-2 rounded-full ${s.cls}`} />{s.label}</span>
        ))}
        <span className="ml-auto">Columns: overall rank · rank at position</span>
      </div>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {POSITIONS.map((pos) => {
          const players = team.players.filter((p) => p.position === pos);
          if (!players.length) return null;
          return (
            <div key={pos}>
              <span className={`mb-2 inline-block rounded-md px-2 py-0.5 text-xs font-bold ${POS_COLOR[pos]}`}>
                {pos} Rank: {team.outlook.ranks[pos]}
              </span>
              <ul className="overflow-hidden rounded-xl border border-white/10">
                {players.map((p) => (
                  <li key={p.sleeperId} className="flex items-center gap-2 border-b border-white/5 bg-zinc-900/60 last:border-b-0">
                    <span className="relative ml-2 shrink-0">
                      <PlayerAvatar sleeperId={p.sleeperId} gsisId={p.gsisId} name={p.name} size={30} />
                      <span className={`absolute -left-0.5 -top-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-zinc-900 ${SLOT_DOT[p.slot]?.cls}`} title={SLOT_DOT[p.slot]?.label} />
                    </span>
                    <Link href={`/player/${p.sleeperId}?league=${leagueId}`} className="min-w-0 flex-1 truncate py-2 text-sm hover:text-brand-300">
                      {p.name}
                      {p.injuryStatus && <span className="ml-1 text-xs font-semibold text-red-400">{p.injuryStatus}</span>}
                    </Link>
                    <span className="w-12 border-l border-white/5 py-2 text-center font-mono text-sm text-zinc-200" title="Overall rank">{p.rank ?? "—"}</span>
                    <span className={`w-12 py-2 text-center font-mono text-sm font-semibold ${posRankStyle(p.posRank, teams)}`} title={`Rank among ${pos}s`}>
                      {p.posRank ?? "—"}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
        <div>
          <span className="mb-2 inline-block rounded-md bg-brand-500 px-2 py-0.5 text-xs font-bold text-brand-950">Picks Rank: {team.outlook.ranks.picks}</span>
          <ul className="overflow-hidden rounded-xl border border-white/10">
            {team.picks.map((p) => (
              <li key={`${p.season}-${p.round}-${p.originalRosterId}`} className="flex items-center justify-between border-b border-white/5 bg-zinc-900/60 px-3 py-2 text-sm last:border-b-0">
                <span>{p.label}</span>
                <span className="font-mono text-zinc-300">{p.value.toLocaleString()}</span>
              </li>
            ))}
            {!team.picks.length && <li className="px-3 py-2 text-sm text-zinc-500">No picks</li>}
          </ul>
        </div>
      </div>
      <Link href={`/league/${leagueId}/team/${team.rosterId}`} className="inline-block text-sm font-semibold text-brand-400 hover:text-brand-300">
        Full team page →
      </Link>
    </div>
  );
}

export function PowerRankings({ leagueId, teams }: { leagueId: string; teams: LeagueTeam[] }) {
  const n = teams.length;
  const [open, setOpen] = useState<number | null>(null);
  return (
    <div className="overflow-x-auto fcf-card">
      <table className="w-full text-sm">
        <thead className="bg-zinc-900 text-xs uppercase tracking-wide text-zinc-400">
          <tr>
            <th className="sticky left-0 z-10 bg-zinc-900 px-3 py-2 text-left sm:static sm:bg-transparent">Team</th>
            <th className="px-3 py-2 text-left">Outlook</th>
            {COLS.map((c) => (
              <th key={c.key} className="px-2 py-2 text-center" title={c.title}>{c.label}</th>
            ))}
            <th className="px-3 py-2 text-right" title="Raw sum of player values + pick values">Total value</th>
          </tr>
        </thead>
        <tbody>
          {teams.map((t) => {
            const isOpen = open === t.rosterId;
            return (
              <Fragment key={t.rosterId}>
                <tr
                  className={`cursor-pointer border-t border-zinc-800 transition hover:bg-white/[0.03] ${isOpen ? "bg-white/[0.04]" : ""}`}
                  onClick={() => setOpen(isOpen ? null : t.rosterId)}
                >
                  <td className="sticky left-0 z-10 bg-zinc-950 px-3 py-2 sm:static sm:bg-transparent">
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      aria-controls={`roster-${t.rosterId}`}
                      onClick={(e) => { e.stopPropagation(); setOpen(isOpen ? null : t.rosterId); }}
                      className="group flex w-full min-w-[170px] sm:min-w-[240px] items-center gap-2.5 text-left"
                    >
                      <span className="w-4 text-center font-mono text-xs text-zinc-500">{t.outlook.ranks.overall}</span>
                      {t.avatar ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={t.avatar} alt="" className="h-9 w-9 shrink-0 rounded-full object-cover ring-1 ring-white/10" />
                      ) : (
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-zinc-800 text-sm font-bold text-zinc-400">
                          {t.teamName.charAt(0).toUpperCase()}
                        </span>
                      )}
                      <span className="min-w-0">
                        <span className="block max-w-[110px] truncate text-[15px] sm:max-w-[180px] font-semibold leading-tight text-zinc-100 group-hover:text-brand-400">
                          {t.teamName}
                        </span>
                        <span className="block max-w-[110px] truncate text-xs text-zinc-500 sm:max-w-[180px]">
                          {t.record} · @{t.ownerName}
                        </span>
                      </span>
                      <svg aria-hidden viewBox="0 0 20 20" className={`ml-auto h-4 w-4 shrink-0 text-zinc-500 transition group-hover:text-brand-400 ${isOpen ? "rotate-180 text-brand-400" : ""}`} fill="currentColor">
                        <path d="M5.3 7.3a1 1 0 0 1 1.4 0L10 10.6l3.3-3.3a1 1 0 1 1 1.4 1.4l-4 4a1 1 0 0 1-1.4 0l-4-4a1 1 0 0 1 0-1.4Z" />
                      </svg>
                    </button>
                  </td>
                  <td className="whitespace-nowrap px-3 py-1.5"><OutlookBadge label={t.outlook.label} /></td>
                  {COLS.map((c) => {
                    const rank = t.outlook.ranks[c.key];
                    return (
                      <td key={c.key} className="px-1 py-1 text-center" title={`${c.label}: ${valueFor(t, c.key)} (#${rank} of ${n})`}>
                        <div className="rounded py-1 font-mono text-sm font-semibold tabular-nums text-zinc-50" style={cellStyle(rank, n)}>{rank}</div>
                      </td>
                    );
                  })}
                  <td className="whitespace-nowrap px-3 py-1.5 text-right font-mono tabular-nums">
                    {t.totalValue.toLocaleString()}
                    <div className="text-xs text-zinc-500">{t.playerValue.toLocaleString()} + {t.pickValue.toLocaleString()} picks</div>
                  </td>
                </tr>
                {isOpen && (
                  <tr id={`roster-${t.rosterId}`} className="border-t border-zinc-800 bg-zinc-950">
                    <td colSpan={COLS.length + 3}>
                      <RosterDropdown team={t} leagueId={leagueId} teams={n} />
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
      <p className="border-t border-zinc-800 px-3 py-2 text-xs text-zinc-500">
        Tap a team to see its roster by position. On a phone, swipe the table sideways for every category. Numbers are ranks (1 = best of {n}); green = strong, red = weak. Hover a cell for the value.
      </p>
    </div>
  );
}
