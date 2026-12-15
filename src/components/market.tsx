"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { PlayerAvatar } from "./PlayerAvatar";

const KEY = "fcf-watchlist";

function readList(): string[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "[]");
  } catch {
    return [];
  }
}

/** Star toggle; the watchlist lives in this browser only (no account needed). */
export function WatchButton({ id, name }: { id: string; name: string }) {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const sync = () => setOn(readList().includes(id));
    sync();
    window.addEventListener("fcf-watchlist", sync);
    return () => window.removeEventListener("fcf-watchlist", sync);
  }, [id]);
  const toggle = () => {
    const list = readList();
    const next = list.includes(id) ? list.filter((x) => x !== id) : [...list, id];
    localStorage.setItem(KEY, JSON.stringify(next));
    window.dispatchEvent(new Event("fcf-watchlist"));
  };
  return (
    <button onClick={toggle} aria-pressed={on} aria-label={`${on ? "Remove" : "Add"} ${name} ${on ? "from" : "to"} watchlist`}
      className={`text-lg leading-none ${on ? "text-amber-400" : "text-zinc-600 hover:text-amber-300"}`}>
      {on ? "★" : "☆"}
    </button>
  );
}

export interface StockRow {
  sleeperId: string;
  gsisId: string | null;
  name: string;
  team: string | null;
  position: string | null;
  price: number;
  change7: { abs: number } | null;
  change30: { abs: number } | null;
  spark: number[];
}

/** Sparkline with an accessible summary; single series in the validated blue. */
export function Sparkline({ data, width = 90, height = 24, tone }: { data: number[]; width?: number; height?: number; tone?: "up" | "down" }) {
  if (data.length < 2) return <span className="text-xs text-zinc-600">—</span>;
  const min = Math.min(...data);
  const max = Math.max(...data);
  const span = max - min || 1;
  const pts = data.map((v, i) => `${(i / (data.length - 1)) * width},${height - 2 - ((v - min) / span) * (height - 4)}`).join(" ");
  const up = tone ? tone === "up" : data[data.length - 1] >= data[0];
  return (
    <svg width={width} height={height} role="img" aria-label={`Value ${data[0].toFixed(1)} → ${data[data.length - 1].toFixed(1)}`}>
      <polyline points={pts} fill="none" stroke={up ? "#22c55e" : "#ef4444"} strokeWidth={1.5} strokeLinejoin="round" />
    </svg>
  );
}

export function ChangeText({ abs }: { abs: number | null | undefined }) {
  if (abs == null) return <span className="text-zinc-600">—</span>;
  if (Math.abs(abs) < 0.05) return <span className="text-zinc-500">0.0</span>;
  return <span className={abs > 0 ? "text-emerald-400" : "text-red-400"}>{abs > 0 ? "▲" : "▼"}{Math.abs(abs).toFixed(1)}</span>;
}

/** Watchlist view: filters the full board by the ids saved in this browser. */
export function WatchlistView({ stocks, leagueQuery }: { stocks: StockRow[]; leagueQuery: string }) {
  const [ids, setIds] = useState<string[] | null>(null);
  useEffect(() => {
    const sync = () => setIds(readList());
    sync();
    window.addEventListener("fcf-watchlist", sync);
    return () => window.removeEventListener("fcf-watchlist", sync);
  }, []);
  if (ids == null) return <p className="text-sm text-zinc-500" role="status">Loading watchlist…</p>;
  const rows = stocks.filter((s) => ids.includes(s.sleeperId));
  if (!rows.length) {
    return <p className="text-sm text-zinc-400">Your watchlist is empty. Tap ☆ next to any player to add him (saved in this browser).</p>;
  }
  return (
    <ul className="divide-y divide-zinc-800 fcf-card">
      {rows.map((s) => (
        <li key={s.sleeperId} className="flex items-center gap-3 px-3 py-2 text-sm">
          <WatchButton id={s.sleeperId} name={s.name} />
          <PlayerAvatar sleeperId={s.sleeperId} gsisId={s.gsisId} name={s.name} team={s.team} size={28} />
          <Link href={`/player/${s.sleeperId}${leagueQuery}`} className="min-w-0 flex-1 truncate font-medium hover:text-brand-400">{s.name}</Link>
          <Sparkline data={s.spark} />
          <span className="w-12 text-right font-mono font-semibold">{s.price.toFixed(1)}</span>
          <span className="w-14 text-right font-mono text-xs"><ChangeText abs={s.change7?.abs} /></span>
          <span className="w-14 text-right font-mono text-xs"><ChangeText abs={s.change30?.abs} /></span>
        </li>
      ))}
    </ul>
  );
}
