import { outlookLabel, type Label } from "@/lib/league/outlook";
import { OutlookBadge } from "./OutlookBadge";

const BANDS = ["Top 2", "Top half", "Bottom half", "Bottom 2"] as const;

/** Ranks (1..n) in each band: top 2 | rest of top half | rest of bottom half | bottom 2. */
function bandRanks(n: number): number[][] {
  const half = Math.floor(n / 2);
  const all = Array.from({ length: n }, (_, i) => i + 1);
  return [
    all.filter((r) => r <= 2),
    all.filter((r) => r > 2 && r <= half),
    all.filter((r) => r > half && r < n - 1),
    all.filter((r) => r >= n - 1),
  ];
}

/**
 * Key for the outlook labels: Contending (Current rank) × Future rank, computed from the same
 * outlookLabel() the power rankings use, so it always matches.
 */
export function OutlookKey({ teams }: { teams: number }) {
  const bands = bandRanks(teams);
  const cell = (ci: number, fi: number): Label[] => {
    const set = new Set<Label>();
    for (const c of bands[ci]) for (const f of bands[fi]) set.add(outlookLabel(c, f, teams));
    // Show the most common/defining label first, special cases (GOAT, Elite Rebuilder) after.
    return [...set].sort((a, b) => (a === "GOAT" || a === "Elite Rebuilder" ? 1 : 0) - (b === "GOAT" || b === "Elite Rebuilder" ? 1 : 0));
  };
  return (
    <div className="overflow-x-auto rounded-2xl border border-white/10 bg-zinc-950/60 p-4">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-[family-name:var(--font-display)] text-2xl uppercase tracking-wide">Outlook key</h3>
        <p className="text-xs text-zinc-400">Rows: Current rank (contending). Columns: Future rank (rebuild outlook). {teams} teams.</p>
      </div>
      <table className="w-full min-w-[560px] text-sm">
        <thead>
          <tr>
            <th className="w-28 pb-2 text-left text-xs font-semibold uppercase tracking-wider text-zinc-500">Contending ↓ / Future →</th>
            {BANDS.map((b) => (
              <th key={b} className="pb-2 text-center text-xs font-semibold uppercase tracking-wider text-zinc-400">{b}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {BANDS.map((row, ci) => (
            <tr key={row} className="border-t border-white/5">
              <th scope="row" className="py-2 text-left text-xs font-semibold uppercase tracking-wider text-zinc-400">{row}</th>
              {BANDS.map((col, fi) => (
                <td key={col} className="px-1 py-2 text-center">
                  <div className="flex flex-col items-center gap-1">
                    {cell(ci, fi).map((l) => (
                      <OutlookBadge key={l} label={l} />
                    ))}
                  </div>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-2 text-[11px] text-zinc-500">
        GOAT = #1 in both. Elite Rebuilder = #1 Future with a bottom-half Current rank. &quot;Top half&quot; and &quot;Bottom half&quot; exclude the top 2 and bottom 2.
      </p>
    </div>
  );
}
