import Link from "next/link";
import { PlayerAvatar } from "./PlayerAvatar";
import type { TeamPlayer } from "@/lib/league/queries";

const SLOT_BADGE: Record<TeamPlayer["slot"], string> = {
  STARTER: "bg-emerald-500/15 text-emerald-300",
  BENCH: "bg-zinc-700/40 text-zinc-300",
  IR: "bg-red-500/15 text-red-300",
  TAXI: "bg-sky-500/15 text-sky-300",
};
const SLOT_LABEL: Record<TeamPlayer["slot"], string> = { STARTER: "ST", BENCH: "BN", IR: "IR", TAXI: "TX" };

export function PlayerRow({ p, leagueId }: { p: TeamPlayer; leagueId?: string }) {
  return (
    <li className="flex items-center gap-2 py-1 text-sm">
      <span className={`w-7 shrink-0 rounded px-1 text-center text-[10px] font-semibold ${SLOT_BADGE[p.slot]}`}>
        {SLOT_LABEL[p.slot]}
      </span>
      <PlayerAvatar sleeperId={p.sleeperId} nbaId={p.nbaId} name={p.name} team={p.team} size={24} />
      <Link href={`/player/${p.sleeperId}${leagueId ? `?league=${leagueId}` : ""}`} className="truncate hover:text-orange-400">
        {p.name}
      </Link>
      {p.injuryStatus && (
        <span className="text-[10px] font-semibold uppercase text-red-400">{p.injuryStatus}</span>
      )}
      <span className="ml-auto shrink-0 font-mono text-xs text-zinc-400">
        <span className="text-zinc-200">{p.position}</span> · {p.team ?? "FA"} · {p.age ?? "?"}
      </span>
      <span className="w-12 shrink-0 text-right font-mono text-xs font-semibold tabular-nums" title={p.rank ? `Overall #${p.rank}` : "Outside top 450"}>
        {p.value != null ? p.value.toLocaleString() : <span className="font-normal text-zinc-600">—</span>}
      </span>
    </li>
  );
}
