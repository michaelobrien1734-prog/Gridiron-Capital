"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { PROVIDER_LABEL, providerOf } from "@/lib/league/ids";

export function RefreshButton({ leagueId }: { leagueId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function refresh() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/league/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ leagueId }),
      });
      if (!res.ok) throw new Error((await res.json()).error ?? "Refresh failed");
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Refresh failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex items-center gap-2">
      {error && <span className="text-sm text-red-400">{error}</span>}
      <button
        onClick={refresh}
        disabled={busy}
        className="rounded-md border border-zinc-700 px-3 py-1.5 text-sm hover:border-orange-400 disabled:opacity-50"
      >
        {busy ? "Refreshing…" : `↻ Refresh from ${PROVIDER_LABEL[providerOf(leagueId)]}`}
      </button>
    </div>
  );
}
