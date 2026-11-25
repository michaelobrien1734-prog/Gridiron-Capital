import type { Label } from "@/lib/league/outlook";

/** Outlook colors chosen by the league owner; the label text is always shown. */
const STYLES: Record<Label, string> = {
  GOAT: "bg-yellow-400 text-zinc-950 ring-1 ring-yellow-200", // gold
  Powerhouse: "bg-blue-900 text-blue-50 ring-1 ring-blue-500", // dark blue
  "Elite Contender": "bg-orange-500 text-zinc-950",
  "Fringe Contender": "bg-green-600 text-green-50",
  "No Man's Land": "bg-pink-500 text-pink-50",
  Rebuilding: "bg-sky-400 text-sky-950", // light blue (Powerhouse is the dark blue)
  "Elite Rebuilder": "bg-red-600 text-red-50",
  Runt: "bg-zinc-600 text-zinc-100",
};

export function OutlookBadge({ label, className = "" }: { label: string; className?: string }) {
  const style = STYLES[label as Label] ?? "bg-zinc-700 text-zinc-100";
  return (
    <span className={`inline-block whitespace-nowrap rounded px-1.5 py-0.5 text-xs font-semibold ${style} ${className}`}>
      {label === "GOAT" ? "🐐 GOAT" : label}
    </span>
  );
}
