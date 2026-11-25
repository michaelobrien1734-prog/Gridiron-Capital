"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

interface LeagueOption {
  leagueId: string;
  name: string;
  totalRosters: number;
  status: string;
  dynasty: boolean;
}

const LEAGUE_ID = /^\d{6,25}$/;

export function ImportForm() {
  const router = useRouter();
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [leagues, setLeagues] = useState<LeagueOption[] | null>(null);

  async function importLeague(leagueId: string) {
    setBusy(leagueId);
    setError(null);
    try {
      const res = await fetch("/api/league/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ leagueId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Import failed");
      router.push(`/league/${leagueId}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Import failed");
      setBusy(null);
    }
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const value = input.trim();
    if (!value) return;
    setLeagues(null);
    if (LEAGUE_ID.test(value)) return importLeague(value);

    setBusy("lookup");
    setError(null);
    try {
      const res = await fetch(`/api/sleeper/user-leagues?username=${encodeURIComponent(value)}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Lookup failed");
      setLeagues(data.leagues);
      if (data.leagues.length === 0) setError(`${data.user.displayName} has no ${data.season} NBA leagues.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Lookup failed");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-4">
      <form onSubmit={onSubmit} className="flex flex-col gap-2 sm:flex-row">
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Sleeper league ID or username"
          className="flex-1 rounded-md border border-zinc-700 bg-zinc-900 px-3 py-2 outline-none focus:border-orange-400"
          aria-label="Sleeper league ID or username"
        />
        <button
          type="submit"
          disabled={busy !== null}
          className="rounded-md bg-orange-500 px-4 py-2 font-medium text-zinc-950 hover:bg-orange-400 disabled:opacity-50"
        >
          {busy === "lookup" ? "Looking up…" : busy ? "Importing…" : "Import"}
        </button>
      </form>
      {error && <p className="text-sm text-red-400">{error}</p>}
      {leagues && leagues.length > 0 && (
        <ul className="divide-y divide-zinc-800 rounded-md border border-zinc-800">
          {leagues.map((l) => (
            <li key={l.leagueId} className="flex items-center justify-between px-4 py-3">
              <div>
                <div className="font-medium">{l.name}</div>
                <div className="text-xs text-zinc-400">
                  {l.totalRosters} teams · {l.dynasty ? "Dynasty" : "Redraft/Keeper"} · {l.status.replace("_", " ")}
                </div>
              </div>
              <button
                onClick={() => importLeague(l.leagueId)}
                disabled={busy !== null}
                className="rounded-md border border-orange-500 px-3 py-1 text-sm text-orange-400 hover:bg-orange-500/10 disabled:opacity-50"
              >
                {busy === l.leagueId ? "Importing…" : "Import"}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
