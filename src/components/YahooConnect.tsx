"use client";

import { useCallback, useEffect, useState } from "react";
import { parseLeagueInput } from "@/lib/league/ids";

interface Status {
  configured: boolean;
  connected: boolean;
  authorizeUrl: string | null;
}

/** Yahoo tab of the import form: setup help → connect account → pick a league. */
export function YahooConnect({ onImport, busy }: { onImport: (leagueId: string) => void; busy: string | null }) {
  const [status, setStatus] = useState<Status | null>(null);
  const [code, setCode] = useState("");
  const [input, setInput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [working, setWorking] = useState(false);
  const [leagues, setLeagues] = useState<{ leagueId: string; name: string; teams: number }[] | null>(null);

  const load = useCallback(async () => {
    const s = (await fetch("/api/yahoo/status").then((r) => r.json())) as Status;
    setStatus(s);
    if (s.connected) {
      const r = await fetch("/api/yahoo/leagues");
      const j = await r.json();
      if (r.ok) setLeagues(j.leagues);
      else setError(j.error);
    }
  }, []);

  useEffect(() => {
    // Initial load of Yahoo status from the server.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load().catch(() => setError("Couldn't check Yahoo status."));
  }, [load]);

  async function connect(e: React.FormEvent) {
    e.preventDefault();
    setWorking(true);
    setError(null);
    try {
      const r = await fetch("/api/yahoo/connect", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? "Couldn't connect Yahoo");
      setCode("");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't connect Yahoo");
    } finally {
      setWorking(false);
    }
  }

  function submitId(e: React.FormEvent) {
    e.preventDefault();
    const id = parseLeagueInput("yahoo", input);
    if (!id) return setError("That doesn't look like a Yahoo league ID. Paste the ID or the league's web address.");
    setError(null);
    onImport(id);
  }

  if (!status) return <p className="text-sm text-zinc-400" role="status">Checking Yahoo…</p>;

  if (!status.configured) {
    return (
      <div className="space-y-2 rounded-xl bg-black/30 p-4 text-sm text-zinc-300 ring-1 ring-white/10">
        <p className="font-semibold text-zinc-100">Yahoo needs a one-time setup (free).</p>
        <p>Yahoo only shares fantasy leagues with a signed-in account, so this site needs its own Yahoo app key:</p>
        <ol className="list-decimal space-y-1 pl-5">
          <li>
            Go to{" "}
            <a href="https://developer.yahoo.com/apps/create" target="_blank" rel="noreferrer" className="text-orange-300 underline">developer.yahoo.com/apps/create</a>{" "}
            and sign in.
          </li>
          <li>Pick <b>Installed Application</b>, set the redirect URI to <code className="text-orange-200">oob</code>, and check <b>Fantasy Sports → Read</b>.</li>
          <li>Copy the Client ID and Client Secret into your <code>.env</code> file as <code>YAHOO_CLIENT_ID</code> and <code>YAHOO_CLIENT_SECRET</code>, then restart the site.</li>
        </ol>
      </div>
    );
  }

  if (!status.connected) {
    return (
      <div className="space-y-3 rounded-xl bg-black/30 p-4 text-sm text-zinc-300 ring-1 ring-white/10">
        <p>
          <span className="font-semibold text-zinc-100">Step 1.</span>{" "}
          <a href={status.authorizeUrl!} target="_blank" rel="noreferrer" className="font-semibold text-orange-300 underline">Sign in with Yahoo</a>{" "}
          and click <b>Allow</b>. Yahoo will show you a short code.
        </p>
        <form onSubmit={connect} className="flex flex-col gap-2 sm:flex-row">
          <label htmlFor="yahoo-code" className="self-center font-semibold text-zinc-100">Step 2.</label>
          <input id="yahoo-code" value={code} onChange={(e) => setCode(e.target.value)} placeholder="Paste the Yahoo code" autoComplete="off"
            className="flex-1 rounded-md border border-zinc-700 bg-zinc-900 px-3 py-2 outline-none focus:border-orange-400" />
          <button disabled={working || !code.trim()} className="rounded-md bg-orange-500 px-4 py-2 font-medium text-zinc-950 disabled:opacity-50">
            {working ? "Connecting…" : "Connect"}
          </button>
        </form>
        <p className="text-xs text-zinc-500">Read-only access. Your Yahoo login is saved only on this computer.</p>
        {error && <p className="text-sm text-red-400" role="alert">{error}</p>}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <p className="text-sm text-emerald-300">✓ Yahoo connected. Imported as a redraft league.</p>
      {leagues && leagues.length > 0 && (
        <ul className="divide-y divide-zinc-800 rounded-md border border-zinc-800">
          {leagues.map((l) => (
            <li key={l.leagueId} className="flex items-center justify-between px-4 py-3">
              <div>
                <div className="font-medium">{l.name}</div>
                <div className="text-xs text-zinc-400">{l.teams} teams</div>
              </div>
              <button onClick={() => onImport(l.leagueId)} disabled={busy !== null}
                className="rounded-md border border-orange-500 px-3 py-1 text-sm text-orange-400 hover:bg-orange-500/10 disabled:opacity-50">
                {busy === l.leagueId ? "Importing…" : "Import"}
              </button>
            </li>
          ))}
        </ul>
      )}
      {leagues && leagues.length === 0 && <p className="text-sm text-zinc-400">No Yahoo NBA leagues found for this season. You can still paste a league ID below.</p>}
      <form onSubmit={submitId} className="flex flex-col gap-2 sm:flex-row">
        <input value={input} onChange={(e) => setInput(e.target.value)} placeholder="Yahoo league ID or league link" aria-label="Yahoo league ID or league link"
          className="flex-1 rounded-md border border-zinc-700 bg-zinc-900 px-3 py-2 outline-none focus:border-orange-400" />
        <button disabled={busy !== null} className="rounded-md bg-orange-500 px-4 py-2 font-medium text-zinc-950 hover:bg-orange-400 disabled:opacity-50">
          {busy ? "Importing…" : "Import"}
        </button>
      </form>
      {error && <p className="text-sm text-red-400" role="alert">{error}</p>}
    </div>
  );
}
