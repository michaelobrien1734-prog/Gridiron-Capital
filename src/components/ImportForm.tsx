"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { parseLeagueInput, type Provider } from "@/lib/league/ids";
import { YahooConnect } from "./YahooConnect";

interface LeagueOption {
  leagueId: string;
  name: string;
  totalRosters: number;
  status: string;
  dynasty: boolean;
}

const SLEEPER_LEAGUE_ID = /^\d{6,25}$/;

const PROVIDERS: { key: Provider; label: string; placeholder: string; help: string }[] = [
  { key: "sleeper", label: "Sleeper", placeholder: "Sleeper league ID or username", help: "Dynasty or redraft, points or categories." },
  {
    key: "espn",
    label: "ESPN",
    placeholder: "ESPN league ID or league link",
    help: "Imported as a redraft league. The league must be viewable to the public (an ESPN league setting).",
  },
  {
    key: "yahoo",
    label: "Yahoo",
    placeholder: "Yahoo league ID or league link",
    help: "Imported as a redraft league. Yahoo needs a one-time sign-in (read-only).",
  },
  {
    key: "fantrax",
    label: "Fantrax",
    placeholder: "Fantrax league ID or league link",
    help: "Rosters, standings and traded picks. Uses default points scoring, since Fantrax doesn't share scoring settings.",
  },
];

export function ImportForm({ yahoo = true }: { yahoo?: boolean }) {
  const router = useRouter();
  const [provider, setProvider] = useState<Provider>("sleeper");
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [leagues, setLeagues] = useState<LeagueOption[] | null>(null);
  const current = PROVIDERS.find((p) => p.key === provider)!;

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
      const unmatched: string[] = data.unmatched ?? [];
      if (unmatched.length) {
        // Say who was left out before moving on, rather than silently dropping them.
        setNote(
          `Imported. ${unmatched.length} player${unmatched.length === 1 ? "" : "s"} couldn't be matched and ${unmatched.length === 1 ? "was" : "were"} left out: ` +
            `${unmatched.slice(0, 8).join(", ")}${unmatched.length > 8 ? "…" : ""}. Opening your league…`,
        );
        setTimeout(() => router.push(`/league/${leagueId}`), 5000);
        return;
      }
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
    setNote(null);
    if (provider !== "sleeper") {
      const id = parseLeagueInput(provider, value);
      if (!id) {
        setError(`That doesn't look like ${provider === "espn" ? "an ESPN" : "a Fantrax"} league ID. Paste the ID or the league's web address.`);
        return;
      }
      return importLeague(id);
    }
    if (SLEEPER_LEAGUE_ID.test(value)) return importLeague(value);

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
      <div role="tablist" aria-label="League site" className="inline-flex rounded-full bg-black/40 p-1 ring-1 ring-white/10">
        {PROVIDERS.filter((p) => yahoo || p.key !== "yahoo").map((p) => (
          <button
            key={p.key}
            type="button"
            role="tab"
            aria-selected={provider === p.key}
            onClick={() => {
              setProvider(p.key);
              setError(null);
              setNote(null);
              setLeagues(null);
            }}
            className={`rounded-full px-3 py-1.5 text-sm font-semibold transition sm:px-4 ${provider === p.key ? "bg-orange-500 text-zinc-950" : "text-zinc-300 hover:text-white"}`}
          >
            {p.label}
          </button>
        ))}
      </div>
      <p className="text-sm text-zinc-400">{current.help}</p>
      {provider === "yahoo" ? (
        <YahooConnect onImport={importLeague} busy={busy} />
      ) : (
      <form onSubmit={onSubmit} className="flex flex-col gap-2 sm:flex-row">
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={current.placeholder}
          className="flex-1 rounded-md border border-zinc-700 bg-zinc-900 px-3 py-2 outline-none focus:border-orange-400"
          aria-label={current.placeholder}
        />
        <button
          type="submit"
          disabled={busy !== null}
          className="rounded-md bg-orange-500 px-4 py-2 font-medium text-zinc-950 hover:bg-orange-400 disabled:opacity-50"
        >
          {busy === "lookup" ? "Looking up…" : busy ? "Importing…" : "Import"}
        </button>
      </form>
      )}
      {error && <p className="text-sm text-red-400" role="alert">{error}</p>}
      {note && <p className="text-sm text-amber-300" role="status">{note}</p>}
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
