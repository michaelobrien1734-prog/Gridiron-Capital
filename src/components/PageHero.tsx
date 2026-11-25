/**
 * Eye-catching page header in the home page's style: condensed display title with an orange accent,
 * drifting glow, grid texture and a large faint glyph. Children are the page's description / controls.
 */
export function PageHero({
  eyebrow,
  title,
  accent,
  glyph,
  aside,
  children,
}: {
  eyebrow: string;
  title: string;
  /** Second line, rendered with the animated orange sheen. */
  accent?: string;
  /** SVG path data (24×24 viewBox) drawn huge and faint on the right. */
  glyph?: string;
  /** Optional content on the right (buttons, quick stats). */
  aside?: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <section className="relative isolate overflow-hidden rounded-3xl border border-white/10 px-5 py-8 sm:px-8 sm:py-10">
      <div aria-hidden className="absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_top_left,_#1c1917_0%,_#09090b_70%)]" />
      <div aria-hidden className="fcf-glow absolute -right-24 -top-32 -z-10 h-80 w-80 rounded-full bg-orange-500/25 blur-[100px]" />
      <div aria-hidden className="fcf-grid absolute inset-0 -z-10" />
      {glyph && (
        <svg aria-hidden viewBox="0 0 24 24" className="absolute -right-6 top-1/2 -z-10 h-56 w-56 -translate-y-1/2 text-orange-500/10 sm:h-72 sm:w-72" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round">
          <path d={glyph} />
        </svg>
      )}
      <div className="flex flex-wrap items-end justify-between gap-6">
        <div className="min-w-0 max-w-3xl">
          <span className="inline-flex items-center gap-2 rounded-full border border-orange-500/30 bg-orange-500/10 px-3 py-1 text-xs font-semibold uppercase tracking-[0.2em] text-orange-300">
            <span className="h-1.5 w-1.5 rounded-full bg-orange-400 shadow-[0_0_10px_2px_rgba(251,146,60,0.8)]" />
            {eyebrow}
          </span>
          <h1 className="mt-4 font-[family-name:var(--font-display)] text-5xl uppercase leading-[0.9] tracking-tight text-white sm:text-6xl lg:text-7xl">
            {title}
            {accent && <span className="fcf-sheen block">{accent}</span>}
          </h1>
          {children && <div className="mt-4 space-y-2 text-sm text-zinc-300 [&_p]:text-zinc-300">{children}</div>}
        </div>
        {aside && <div className="max-w-full sm:shrink-0">{aside}</div>}
      </div>
    </section>
  );
}

/** Glyphs for page heroes (24×24 path data). */
export const GLYPHS = {
  trade: "M7 4 3 8l4 4M3 8h14M17 20l4-4-4-4M21 16H7",
  schedule: "M4 5h16v15H4zM4 10h16M9 3v4M15 3v4",
  injuries: "M12 5v14M5 12h14",
  breakouts: "M13 2 4 14h7l-1 8 9-12h-7l1-8Z",
  market: "M3 17l6-6 4 4 8-8M15 7h6v6",
  picks: "M12 3l2.5 5 5.5.8-4 3.9.9 5.5L12 15.6 7.1 18.2l.9-5.5-4-3.9 5.5-.8L12 3Z",
  simulator: "M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4ZM7 6H4a3 3 0 0 0 3 4M17 6h3a3 3 0 0 1-3 4",
  rivalries: "M14.5 17.5 3 6V3h3l11.5 11.5M13 19l6-6M16 16l4 4M19 21l2-2",
  halloffame: "M6 9a6 6 0 1 0 12 0A6 6 0 0 0 6 9ZM8.5 14 7 22l5-3 5 3-1.5-8",
  league: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM3 12h18M12 3c2.5 2.5 2.5 15.5 0 18M12 3c-2.5 2.5-2.5 15.5 0 18",
} as const;
