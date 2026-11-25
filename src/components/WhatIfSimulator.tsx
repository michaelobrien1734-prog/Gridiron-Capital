"use client";

import { useState } from "react";
import { PlayerAvatar } from "./PlayerAvatar";

interface RosterPlayer { sleeperId: string; nbaId: number | null; team: string | null; name: string; position: string; value: number }
interface Roster { rosterId: number; name: string; players: RosterPlayer[] }
interface Odds { playoff: number; champ: number; wins: number }
interface Row { rosterId: number; name: string; before: Odds; after: Odds }

const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
const delta = (a: number, b: number, scale = 100, digits = 1) => {
  const d = (b - a) * scale;
  if (Math.abs(d) < 0.05) return <span className="text-zinc-500">±0</span>;
  return <span className={d > 0 ? "text-emerald-400" : "text-red-400"}>{d > 0 ? "+" : ""}{d.toFixed(digits)}</span>;
};

/** What-if trade: move players between two teams and re-simulate the season. */
export function WhatIfSimulator({ leagueId, rosters }: { leagueId: string; rosters: Roster[] }) {
  const [a, setA] = useState(rosters[0]?.rosterId);
  const [b, setB] = useState(rosters[1]?.rosterId);
  const [sendA, setSendA] = useState<string[]>([]);
  const [sendB, setSendB] = useState<string[]>([]);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ra = rosters.find((r) => r.rosterId === a);
  const rb = rosters.find((r) => r.rosterId === b);

  const toggle = (list: string[], set: (x: string[]) => void, id: string) =>
    set(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);

  async function run() {
    if (!a || !b || a === b || (!sendA.length && !sendB.length)) {
      setError("Pick two different teams and at least one player to move.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/simulator/whatif", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          leagueId,
          moves: [...sendA.map((playerId) => ({ playerId, toRosterId: b })), ...sendB.map((playerId) => ({ playerId, toRosterId: a }))],
        }),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error ?? "Simulation failed");
      setRows(d.teams);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Simulation failed");
    } finally {
      setBusy(false);
    }
  }

  const side = (label: string, r: Roster | undefined, team: number | undefined, setTeam: (n: number) => void, picked: string[], setPicked: (x: string[]) => void, other: number | undefined) => (
    <fieldset className="fcf-card p-3">
      <legend className="px-1 text-sm text-zinc-400">{label}</legend>
      <select value={team} onChange={(e) => { setTeam(Number(e.target.value)); setPicked([]); setRows(null); }}
        aria-label={`${label}: team`} className="mb-2 w-full rounded-md border border-zinc-700 bg-zinc-900 px-2 py-1 text-sm">
        {rosters.map((x) => <option key={x.rosterId} value={x.rosterId} disabled={x.rosterId === other}>{x.name}</option>)}
      </select>
      <ul className="max-h-64 space-y-0.5 overflow-auto text-sm">
        {r?.players.map((p) => (
          <li key={p.sleeperId}>
            <label className="flex cursor-pointer items-center gap-2 rounded px-1 py-0.5 hover:bg-zinc-900">
              <input type="checkbox" checked={picked.includes(p.sleeperId)} onChange={() => toggle(picked, setPicked, p.sleeperId)} />
              <PlayerAvatar sleeperId={p.sleeperId} nbaId={p.nbaId} name={p.name} team={p.team} size={20} />
              <span className="min-w-0 flex-1 truncate">{p.name}</span>
              <span className="text-xs text-zinc-500">{p.position}</span>
            </label>
          </li>
        ))}
      </ul>
    </fieldset>
  );

  return (
    <div className="space-y-3">
      <div className="grid gap-3 md:grid-cols-2">
        {side(`${ra?.name ?? "Team A"} sends`, ra, a, setA, sendA, setSendA, b)}
        {side(`${rb?.name ?? "Team B"} sends`, rb, b, setB, sendB, setSendB, a)}
      </div>
      <div className="flex items-center gap-3">
        <button onClick={run} disabled={busy} className="rounded-md bg-orange-500 px-4 py-1.5 text-sm font-medium text-zinc-950 hover:bg-orange-400 disabled:opacity-50">
          {busy ? "Simulating 10,000 seasons…" : "Simulate this trade"}
        </button>
        {error && <span className="text-sm text-red-400" role="alert">{error}</span>}
      </div>
      {rows && (
        <div className="overflow-x-auto fcf-card" aria-live="polite">
          <table className="w-full text-sm">
            <thead className="bg-zinc-900 text-xs uppercase text-zinc-400">
              <tr>
                <th className="px-3 py-2 text-left">Team</th>
                <th className="px-2 py-2 text-right">Title odds</th>
                <th className="px-2 py-2 text-right">Δ pts</th>
                <th className="px-2 py-2 text-right">Playoff odds</th>
                <th className="px-2 py-2 text-right">Δ pts</th>
                <th className="px-2 py-2 text-right">Proj. wins</th>
              </tr>
            </thead>
            <tbody>
              {rows.sort((x, y) => Math.abs(y.after.champ - y.before.champ) - Math.abs(x.after.champ - x.before.champ)).map((r) => (
                <tr key={r.rosterId} className={`border-t border-zinc-800/70 ${r.rosterId === a || r.rosterId === b ? "bg-zinc-900/60 font-medium" : ""}`}>
                  <td className="px-3 py-1.5">{r.name}</td>
                  <td className="px-2 py-1.5 text-right font-mono">{pct(r.before.champ)} → {pct(r.after.champ)}</td>
                  <td className="px-2 py-1.5 text-right font-mono">{delta(r.before.champ, r.after.champ)}</td>
                  <td className="px-2 py-1.5 text-right font-mono">{pct(r.before.playoff)} → {pct(r.after.playoff)}</td>
                  <td className="px-2 py-1.5 text-right font-mono">{delta(r.before.playoff, r.after.playoff)}</td>
                  <td className="px-2 py-1.5 text-right font-mono">{r.before.wins.toFixed(1)} → {r.after.wins.toFixed(1)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="border-t border-zinc-800 px-3 py-2 text-xs text-zinc-500">
            Same 10,000 seeded seasons before and after, so differences come from the trade, not random noise. Moved players start on the bench and the optimizer decides who plays.
          </p>
        </div>
      )}
    </div>
  );
}
