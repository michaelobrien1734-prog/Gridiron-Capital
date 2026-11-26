/** Fastbreak Fantasy logo: a basketball on the run with speed streaks behind it, plus the wordmark. */
export function LogoMark({ size = 32 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" role="img" aria-label="Fastbreak Fantasy logo">
      <title>Fastbreak Fantasy</title>
      <rect x="1" y="1" width="62" height="62" rx="14" fill="#18181b" stroke="#3f3f46" strokeWidth="2" />
      {/* speed streaks trailing the ball */}
      <g stroke="#fb923c" strokeWidth="3" strokeLinecap="round">
        <line x1="8" y1="24" x2="24" y2="24" opacity="0.55" />
        <line x1="5" y1="33" x2="22" y2="33" />
        <line x1="10" y1="42" x2="24" y2="42" opacity="0.55" />
      </g>
      {/* basketball, tilted forward */}
      <g transform="rotate(-18 39 33)">
        <circle cx="39" cy="33" r="15" fill="#f97316" stroke="#7c2d12" strokeWidth="1.6" />
        <g stroke="#7c2d12" strokeWidth="1.7" fill="none" strokeLinecap="round">
          <line x1="39" y1="18" x2="39" y2="48" />
          <line x1="24" y1="33" x2="54" y2="33" />
          <path d="M29 21.5c4.6 5.8 4.6 17.2 0 23" />
          <path d="M49 21.5c-4.6 5.8-4.6 17.2 0 23" />
        </g>
      </g>
    </svg>
  );
}

export function Logo() {
  return (
    <span className="flex items-center gap-2">
      <LogoMark size={34} />
      <span className="leading-none">
        <span className="block text-[15px] font-extrabold italic tracking-tight text-zinc-50">FASTBREAK</span>
        <span className="block text-xs font-semibold tracking-[0.35em] text-orange-400">FANTASY</span>
      </span>
    </span>
  );
}
