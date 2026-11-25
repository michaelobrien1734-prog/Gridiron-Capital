"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import type { ModelConfig } from "@/config/model";
import { evaluateTrade, evenItUp, modeValue, type TradeAsset, type TradeMode } from "@/lib/trade/evaluate";
import { OutlookBadge } from "./OutlookBadge";
import { PlayerAvatar } from "./PlayerAvatar";

/** Photo for a player asset; a small "pick" badge for draft picks. */
function AssetIcon({ a, size = 22 }: { a: TradeAsset; size?: number }) {
  if (a.kind === "player") return <PlayerAvatar sleeperId={a.id.slice(2)} nbaId={a.nbaId} name={a.name} team={a.team} size={size} />;
  return (
    <span style={{ width: size, height: size }} className="inline-flex shrink-0 items-center justify-center rounded-full bg-orange-500/20 text-xs font-bold text-orange-300">
      PK
    </span>
  );
}

interface Team { rosterId: number; name: string }
interface Give { asset: TradeAsset; to: number }
interface Side { rosterId: number | null; gives: Give[] }
type Ranks = Record<string, number | string>;
interface Impact { rosterId: number; name: string; before: Ranks; after: Ranks }

const MODES: { key: TradeMode; label: string; hint: string }[] = [
  { key: "dynasty", label: "Dynasty", hint: "5-year value" },
  { key: "redraft", label: "Redraft", hint: "this season only; picks worth 0" },
  { key: "contender", label: "Contender", hint: "front-loads Years 1–2" },
  { key: "rebuilding", label: "Rebuilding", hint: "favors Years 3–5 and picks" },
];
const RANK_COLS = ["overall", "current", "future", "PG", "SG", "SF", "PF", "C", "picks"] as const;
const SIDE_COLORS = ["#f4f4f5", "#f97316", "#a1a1aa"]; // white, orange, gray (3rd team)
const WIN_COLOR = "#22c55e"; // the side that comes out ahead
const LOSE_COLOR = "#ef4444"; // everyone else when the trade isn't fair
const sideColor = (i: number, winner: number | null | undefined) =>
  winner == null ? SIDE_COLORS[i] : winner === i ? WIN_COLOR : LOSE_COLOR;

export function TradeCalculator({ cfg, leagues, leagueId }: { cfg: ModelConfig; leagues: { id: string; name: string }[]; leagueId: string | null }) {
  const [mode, setMode] = useState<TradeMode>("dynasty");
  const [assets, setAssets] = useState<TradeAsset[]>([]);
  const [teams, setTeams] = useState<Team[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [sides, setSides] = useState<Side[]>([{ rosterId: null, gives: [] }, { rosterId: null, gives: [] }]);
  const [impact, setImpact] = useState<Impact[] | null>(null);

  useEffect(() => {
    fetch(`/api/trade/assets${leagueId ? `?league=${leagueId}` : ""}`)
      .then((r) => r.json())
      .then((d) => {
        if (d.error) throw new Error(d.error);
        setAssets(d.assets);
        setTeams(d.league?.teams ?? []);
        setSides([{ rosterId: d.league?.teams[0]?.rosterId ?? null, gives: [] }, { rosterId: d.league?.teams[1]?.rosterId ?? null, gives: [] }]);
      })
      .catch((e) => setError(e.message));
  }, [leagueId]);

  const n = sides.length;
  const receives = useMemo(
    () => sides.map((_, i) => sides.flatMap((s, j) => (j === i ? [] : s.gives.filter((g) => g.to === i).map((g) => g.asset)))),
    [sides],
  );
  const giverOf = useMemo(() => {
    const m = new Map<string, number>();
    sides.forEach((s, i) => s.gives.forEach((g) => m.set(g.asset.id, i)));
    return m;
  }, [sides]);
  const owners = (a: TradeAsset) =>
    giverOf.get(a.id) ?? (a.ownerRosterId != null ? sides.findIndex((s) => s.rosterId === a.ownerRosterId) : null);
  const useOwners = leagueId != null || n > 2;

  const result = useMemo(() => evaluateTrade(receives, mode, cfg, useOwners ? owners : undefined), [receives, mode, cfg]); // eslint-disable-line react-hooks/exhaustive-deps
  const suggestions = useMemo(
    () => (n === 2 ? evenItUp(receives, mode, cfg, assets.filter((a) => !leagueId || a.ownerRosterId != null), 5, useOwners ? owners : undefined) : []),
    [receives, mode, cfg, assets, n], // eslint-disable-line react-hooks/exhaustive-deps
  );

  // League impact: before/after power-ranking ranks.
  useEffect(() => {
    if (!leagueId) return;
    const moves = sides.flatMap((s) => s.gives.map((g) => ({ assetId: g.asset.id, toRosterId: sides[g.to].rosterId! }))).filter((m) => m.toRosterId != null);
    if (!moves.length) return;
    const ctrl = new AbortController();
    const t = setTimeout(() => {
      fetch("/api/trade/impact", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ leagueId, moves }), signal: ctrl.signal })
        .then((r) => r.json())
        .then((d) => setImpact(d.teams ?? null))
        .catch(() => {});
    }, 250);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [sides, leagueId]);

  const sideName = (i: number) => (leagueId ? teams.find((t) => t.rosterId === sides[i].rosterId)?.name ?? `Team ${i + 1}` : `Side ${String.fromCharCode(65 + i)}`);
  const update = (i: number, f: (s: Side) => Side) => setSides((prev) => prev.map((s, j) => (j === i ? f(s) : s)));
  const addGive = (i: number, asset: TradeAsset) =>
    update(i, (s) => (s.gives.some((g) => g.asset.id === asset.id) ? s : { ...s, gives: [...s.gives, { asset, to: (i + 1) % n }] }));
  const inTrade = new Set(sides.flatMap((s) => s.gives.map((g) => g.asset.id)));

  const totals = result.sides.map((s) => Math.max(0, s.adjustedIn));
  const totalAll = totals.reduce((a, b) => a + b, 0) || 1;
  const winner = result.verdict.winner;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 fcf-card p-2">
        <div className="flex flex-wrap gap-1">
          {MODES.map((m) => (
            <button key={m.key} onClick={() => setMode(m.key)} title={m.hint}
              className={`rounded-md px-3 py-1 text-sm ${mode === m.key ? "bg-orange-500 font-medium text-zinc-950" : "text-zinc-300 hover:bg-zinc-800"}`}>
              {m.label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-1 text-sm">
          <Link href="/trade" className={`rounded-md px-3 py-1 ${!leagueId ? "bg-zinc-700" : "text-zinc-300 hover:bg-zinc-800"}`}>Any players</Link>
          {leagues.map((l) => (
            <Link key={l.id} href={`/trade?league=${l.id}`} className={`rounded-md px-3 py-1 ${leagueId === l.id ? "bg-zinc-700" : "text-zinc-300 hover:bg-zinc-800"}`}>
              {l.name}
            </Link>
          ))}
        </div>
        {n === 2 ? (
          <button onClick={() => setSides((s) => [...s, { rosterId: teams[2]?.rosterId ?? null, gives: [] }])} className="ml-auto text-sm text-zinc-300 hover:text-orange-400">+ Third team</button>
        ) : (
          <button onClick={() => setSides((s) => s.slice(0, 2).map((x) => ({ ...x, gives: x.gives.filter((g) => g.to < 2) })))} className="ml-auto text-sm text-zinc-300 hover:text-orange-400">− Remove third team</button>
        )}
      </div>
      {error && <p className="text-red-400">{error}</p>}

      <div className={`grid gap-4 ${n === 3 ? "lg:grid-cols-3" : "md:grid-cols-2"}`}>
        {sides.map((s, i) => (
          <SideBox key={i} index={i} n={n} side={s} name={sideName(i)} teams={teams} leagueMode={!!leagueId}
            assets={assets.filter((a) => !inTrade.has(a.id) && (!leagueId || a.ownerRosterId === s.rosterId))}
            mode={mode} cfg={cfg} sideNames={sides.map((_, j) => sideName(j))}
            onTeam={(rid) => update(i, () => ({ rosterId: rid, gives: [] }))}
            onAdd={(a) => addGive(i, a)}
            onRemove={(id) => update(i, (x) => ({ ...x, gives: x.gives.filter((g) => g.asset.id !== id) }))}
            onTo={(id, to) => update(i, (x) => ({ ...x, gives: x.gives.map((g) => (g.asset.id === id ? { ...g, to } : g)) }))}
            received={result.sides[i]} />
        ))}
      </div>

      {/* Verdict + value bar */}
      <section className="space-y-3 fcf-card p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="fcf-h2">
            {result.verdict.text}
            {winner != null && <span className="text-zinc-300"> for {sideName(winner)}</span>}
          </h2>
          {winner != null && <span className="font-mono text-sm text-zinc-400">{Math.round(result.verdict.pctGap * 100)}% value gap</span>}
        </div>
        <div className="flex h-6 w-full overflow-hidden rounded-md bg-zinc-800" role="img" aria-label="Share of adjusted value received by each side">
          {totals.map((t, i) => (
            <div key={i} title={`${sideName(i)} receives ${Math.round(t).toLocaleString()}`} style={{ width: `${(t / totalAll) * 100}%`, backgroundColor: sideColor(i, winner) }}
              className="h-full border-r-2 border-zinc-950 last:border-r-0" />
          ))}
        </div>
        <div className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
          {result.sides.map((s, i) => (
            <span key={i} className="flex items-center gap-2">
              <span className="inline-block h-3 w-3 rounded-sm" style={{ backgroundColor: sideColor(i, winner) }} />
              {sideName(i)}{winner === i && <span className="rounded bg-emerald-500/15 px-1 text-xs font-bold uppercase text-emerald-300">Wins</span>} receives <span className="font-mono font-semibold">{s.adjustedIn.toLocaleString()}</span>
              <span className="text-xs text-zinc-500">(raw {s.rawIn.toLocaleString()})</span>
            </span>
          ))}
        </div>
        <p className="text-xs text-zinc-500">
          Adjusted value includes the stud bonus (stars are worth more than the same total in smaller pieces) and a roster-spot cost for receiving extra players.
        </p>
        {suggestions.length > 0 && winner != null && (
          <div>
            <div className="mb-1 text-sm text-zinc-300">To even it up, {sideName(winner)} could add:</div>
            <div className="flex flex-wrap gap-2">
              {suggestions.map(({ asset }) => (
                <button key={asset.id} onClick={() => addGive(winner, asset)}
                  className="inline-flex items-center gap-2 rounded-md border border-zinc-700 px-2 py-1 text-sm hover:border-orange-400">
                  <AssetIcon a={asset} size={20} />
                  {asset.name} <span className="font-mono text-xs text-zinc-400">{modeValue(asset, mode, cfg).toLocaleString()}</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </section>

      {impact && sides.some((s) => s.gives.length > 0) && (
        <section className="overflow-x-auto fcf-card">
          <table className="w-full text-sm">
            <thead className="bg-zinc-900 text-xs uppercase text-zinc-400">
              <tr>
                <th className="px-3 py-2 text-left">League ranks</th>
                {RANK_COLS.map((c) => <th key={c} className="px-2 py-2 text-center">{c}</th>)}
                <th className="px-3 py-2 text-left">Outlook</th>
              </tr>
            </thead>
            <tbody>
              {impact.filter((t) => sides.some((s) => s.rosterId === t.rosterId)).map((t) => (
                <tr key={t.rosterId} className="border-t border-zinc-800">
                  <td className="px-3 py-1.5 font-medium">{t.name}</td>
                  {RANK_COLS.map((c) => {
                    const b = Number(t.before[c]);
                    const a = Number(t.after[c]);
                    return (
                      <td key={c} className="px-2 py-1.5 text-center font-mono tabular-nums">
                        {b === a ? <span className="text-zinc-400">{a}</span> : (
                          <span className={a < b ? "text-emerald-400" : "text-red-400"}>{b}→{a}</span>
                        )}
                      </td>
                    );
                  })}
                  <td className="px-3 py-1.5 text-xs">
                    {t.before.label === t.after.label ? (
                      <OutlookBadge label={String(t.after.label)} />
                    ) : (
                      <span className="inline-flex items-center gap-1"><OutlookBadge label={String(t.before.label)} />→<OutlookBadge label={String(t.after.label)} /></span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </div>
  );
}

function SideBox(props: {
  index: number; n: number; side: Side; name: string; teams: Team[]; leagueMode: boolean; assets: TradeAsset[];
  mode: TradeMode; cfg: ModelConfig; sideNames: string[]; received: { receives: TradeAsset[] };
  onTeam: (rosterId: number) => void; onAdd: (a: TradeAsset) => void; onRemove: (id: string) => void; onTo: (id: string, to: number) => void;
}) {
  const { index, n, side, name, teams, leagueMode, assets, mode, cfg, sideNames } = props;
  const [q, setQ] = useState("");
  const matches = q.trim().length >= 1
    ? assets.filter((a) => a.name.toLowerCase().includes(q.trim().toLowerCase())).slice(0, 8)
    : leagueMode ? assets.slice(0, 8) : [];
  const total = side.gives.reduce((s, g) => s + modeValue(g.asset, mode, cfg), 0);

  return (
    <section className="space-y-3 fcf-card p-4" style={{ borderTopColor: SIDE_COLORS[index], borderTopWidth: 3 }}>
      <div className="flex items-center justify-between gap-2">
        {leagueMode ? (
          <select value={side.rosterId ?? ""} onChange={(e) => props.onTeam(Number(e.target.value))}
            className="min-w-0 flex-1 rounded-md border border-zinc-700 bg-zinc-900 px-2 py-1 text-sm">
            {teams.map((t) => <option key={t.rosterId} value={t.rosterId}>{t.name}</option>)}
          </select>
        ) : (
          <h3 className="font-semibold">{name}</h3>
        )}
        <span className="shrink-0 text-xs text-zinc-400">gives {total.toLocaleString()}</span>
      </div>
      <ul className="space-y-1">
        {side.gives.map((g) => (
          <li key={g.asset.id} className="flex items-center gap-2 rounded-md bg-zinc-900 px-2 py-1 text-sm">
            <AssetIcon a={g.asset} />
            <span className="min-w-0 flex-1 truncate">
              {g.asset.name} <span className="text-xs text-zinc-500">{g.asset.sub}</span>
            </span>
            {n > 2 && (
              <select value={g.to} onChange={(e) => props.onTo(g.asset.id, Number(e.target.value))}
                className="rounded border border-zinc-700 bg-zinc-950 px-1 text-xs">
                {sideNames.map((sn, j) => (j === index ? null : <option key={j} value={j}>to {sn}</option>))}
              </select>
            )}
            <span className="font-mono text-xs">{modeValue(g.asset, mode, cfg).toLocaleString()}</span>
            <button onClick={() => props.onRemove(g.asset.id)} className="text-zinc-500 hover:text-red-400" aria-label={`Remove ${g.asset.name}`}>✕</button>
          </li>
        ))}
        {side.gives.length === 0 && <li className="text-sm text-zinc-500">Nothing yet. Search below to add players or picks this side gives.</li>}
      </ul>
      <div className="relative">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={leagueMode ? "Search this roster & picks…" : "Search players or picks…"}
          className="w-full rounded-md border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-sm outline-none focus:border-orange-400" />
        {matches.length > 0 && (
          <ul className="mt-1 max-h-64 overflow-auto rounded-md border border-zinc-800 bg-zinc-950">
            {matches.map((a) => (
              <li key={a.id}>
                <button onClick={() => { props.onAdd(a); setQ(""); }} className="flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left text-sm hover:bg-zinc-800">
                  <AssetIcon a={a} size={20} />
                  <span className="min-w-0 flex-1 truncate">{a.name} <span className="text-xs text-zinc-500">{a.sub}</span></span>
                  <span className="font-mono text-xs text-zinc-400">{modeValue(a, mode, cfg).toLocaleString()}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {props.received.receives.length > 0 && (
        <p className="text-xs text-zinc-400">Receives: {props.received.receives.map((a) => a.name).join(", ")}</p>
      )}
    </section>
  );
}
