/** Full Court Fantasy logo: a basketball over full-court lines, plus the wordmark. */
export function LogoMark({ size = 32 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" role="img" aria-label="Full Court Fantasy logo">
      <title>Full Court Fantasy</title>
      <rect x="1" y="1" width="62" height="62" rx="14" fill="#18181b" stroke="#3f3f46" strokeWidth="2" />
      {/* full court: sidelines, half-court line, center circle, keys */}
      <g stroke="#52525b" strokeWidth="1.5" fill="none">
        <rect x="8" y="14" width="48" height="36" rx="2" />
        <line x1="32" y1="14" x2="32" y2="50" />
        <rect x="8" y="25" width="9" height="14" />
        <rect x="47" y="25" width="9" height="14" />
      </g>
      {/* basketball */}
      <circle cx="32" cy="32" r="13" fill="#f97316" stroke="#7c2d12" strokeWidth="1.5" />
      <g stroke="#7c2d12" strokeWidth="1.6" fill="none" strokeLinecap="round">
        <line x1="32" y1="19" x2="32" y2="45" />
        <line x1="19" y1="32" x2="45" y2="32" />
        <path d="M23 22.5c4 5 4 14 0 19" />
        <path d="M41 22.5c-4 5-4 14 0 19" />
      </g>
      {/* motion streak */}
      <path d="M11 56h18" stroke="#fb923c" strokeWidth="2.5" strokeLinecap="round" />
      <path d="M33 56h8" stroke="#fb923c" strokeWidth="2.5" strokeLinecap="round" opacity="0.6" />
    </svg>
  );
}

export function Logo() {
  return (
    <span className="flex items-center gap-2">
      <LogoMark size={34} />
      <span className="leading-none">
        <span className="block text-[15px] font-extrabold tracking-tight text-zinc-50">FULL COURT</span>
        <span className="block text-[10px] font-semibold tracking-[0.35em] text-orange-400">FANTASY</span>
      </span>
    </span>
  );
}
