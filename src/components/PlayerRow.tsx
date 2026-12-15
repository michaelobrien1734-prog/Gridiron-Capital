import Link from "next/link";
import { PlayerAvatar } from "./PlayerAvatar";
import type { TeamPlayer } from "@/lib/league/queries";

const SLOT_BADGE: Record<TeamPlayer["slot"], string> = {
  STARTER: "bg-emerald-500/15 text-emerald-300 ring-emerald-500/30",
  BENCH: "bg-zinc-700/40 text-zinc-300 ring-white/10",
  IR: "bg-red-500/15 text-red-300 ring-red-500/30",
  TAXI: "bg-sky-500/15 text-sky-300 ring-sky-500/30",
};
const SLOT_LABEL: Record<TeamPlayer["slot"], string> = { STARTER: "ST", BENCH: "BN", IR: "IR", TAXI: "TX" };

/** One roster player: name on top, position / team / age / injury underneath, value on the right. */
export function PlayerRow({ p, leagueId }: { p: TeamPlayer; leagueId?: string }) {
  return (
    <li className="flex items-center gap-3 py-2.5">
      <span className={`hidden w-8 shrink-0 rounded-md py-0.5 text-center text-xs font-bold ring-1 sm:inline-block ${SLOT_BADGE[p.slot]}`}>
        {SLOT_LABEL[p.slot]}
      </span>
      <span className="shrink-0"><PlayerAvatar sleeperId={p.sleeperId} gsisId={p.gsisId} name={p.name} team={p.team} size={38} phoneSize={36} /></span>
      <div className="min-w-0 flex-1">
        <Link href={`/player/${p.sleeperId}${leagueId ? `?league=${leagueId}` : ""}`} className="block truncate font-semibold text-zinc-100 hover:text-brand-400">
          {p.name}
        </Link>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-zinc-400">
          <span className={`rounded px-1 font-bold ring-1 sm:hidden ${SLOT_BADGE[p.slot]}`}>{SLOT_LABEL[p.slot]}</span>
          <span className={`fcf-pos fcf-pos-${p.position}`}>{p.position}</span>
          <span>{p.team ?? "FA"}</span>
          <span className="text-zinc-600">·</span>
          <span>{p.age ?? "?"}<span className="hidden sm:inline"> yrs</span></span>
          {p.injuryStatus && (
            <span className="rounded bg-red-500/15 px-1 font-semibold uppercase text-red-300 ring-1 ring-red-500/30">{p.injuryStatus === "Questionable" ? "Q" : p.injuryStatus}</span>
          )}
        </div>
      </div>
      <span className="w-14 shrink-0 text-right font-mono text-sm font-bold tabular-nums text-zinc-50" title={p.rank ? `Overall #${p.rank}` : "Outside top 400"}>
        {p.value != null ? p.value.toLocaleString() : <span className="font-normal text-zinc-600">—</span>}
      </span>
    </li>
  );
}
