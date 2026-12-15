"use client";

import { useState } from "react";
import { FantasyTeamLogo } from "./FantasyTeamLogo";
import { PlayerAvatar } from "./PlayerAvatar";

interface RosterPlayer { sleeperId: string; gsisId: string | null; team: string | null; name: string; position: string; value: number }
interface Roster { rosterId: number; name: string; avatar?: string | null; players: RosterPlayer[] }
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
    <fieldset className="fcf-card space-y-3 p-4">
      <legend className="sr-only">{label}</legend>
      <div className="flex items-center gap-3">
        <FantasyTeamLogo src={r?.avatar} name={r?.name ?? "?"} size={44} />
        <label className="fcf-field min-w-0 flex-1">
          <span className="fcf-label">{label}</span>
          <select value={team} onChange={(e) => { setTeam(Number(e.target.value)); setPicked([]); setRows(null); }}
            className="fcf-select w-full">
            {rosters.map((x) => <option key={x.rosterId} value={x.rosterId} disabled={x.rosterId === other}>{x.name}</option>)}
          </select>
        </label>
      </div>
      <ul className="max-h-72 space-y-1 overflow-auto pr-1 text-sm">
        {r?.players.map((p) => {
          const on = picked.includes(p.sleeperId);
          return (
            <li key={p.sleeperId}>
              <label className={`flex cursor-pointer items-center gap-3 rounded-xl px-2.5 py-1.5 ring-1 transition ${on ? "bg-brand-500/10 ring-brand-500/40" : "ring-transparent hover:bg-white/[0.04]"}`}>
                <input type="checkbox" className="fcf-check" checked={on} onChange={() => toggle(picked, setPicked, p.sleeperId)} />
                <PlayerAvatar sleeperId={p.sleeperId} gsisId={p.gsisId} name={p.name} team={p.team} size={30} />
                <span className="min-w-0 flex-1 truncate font-medium text-zinc-100">{p.name}</span>
                <span className={`fcf-pos fcf-pos-${p.position}`}>{p.position}</span>
              </label>
            </li>
          );
        })}
      </ul>
    </fieldset>
  );

  return (
    <div className="space-y-3">
      <div className="grid gap-4 md:grid-cols-2">
        {side("Team A sends", ra, a, setA, sendA, setSendA, b)}
        {side("Team B sends", rb, b, setB, sendB, setSendB, a)}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button onClick={run} disabled={busy} className="fcf-btn">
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
                <tr key={r.rosterId} className={`border-t border-zinc-800/70 ${r.rosterId === a || r.rosterId === b ? "bg-brand-500/[0.06] font-medium" : ""}`}>
                  <td className="px-3 py-2">
                    <span className="flex items-center gap-2.5">
                      <FantasyTeamLogo src={rosters.find((x) => x.rosterId === r.rosterId)?.avatar} name={r.name} size={28} />
                      {r.name}
                    </span>
                  </td>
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
