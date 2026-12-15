import { SITE_NAME } from "@/lib/site";

/** Site logo: a football on the run with speed streaks behind it, plus the wordmark. */
export function LogoMark({ size = 32 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" role="img" aria-label={`${SITE_NAME} logo`}>
      <title>{SITE_NAME}</title>
      <rect x="1" y="1" width="62" height="62" rx="14" fill="#18181b" stroke="#3f3f46" strokeWidth="2" />
      {/* speed streaks trailing the ball */}
      <g stroke="#86cc45" strokeWidth="3" strokeLinecap="round">
        <line x1="6" y1="24" x2="20" y2="24" opacity="0.55" />
        <line x1="4" y1="33" x2="19" y2="33" />
        <line x1="8" y1="42" x2="20" y2="42" opacity="0.55" />
      </g>
      {/* football, tilted forward */}
      <g transform="rotate(-28 39 33)">
        <path d="M18 33C24 20 54 20 60 33C54 46 24 46 18 33Z" fill="#b45309" stroke="#431407" strokeWidth="1.6" />
        <g stroke="#fafafa" strokeWidth="1.6" strokeLinecap="round">
          <line x1="31" y1="33" x2="47" y2="33" />
          <line x1="33" y1="30.5" x2="33" y2="35.5" />
          <line x1="37" y1="30.5" x2="37" y2="35.5" />
          <line x1="41" y1="30.5" x2="41" y2="35.5" />
          <line x1="45" y1="30.5" x2="45" y2="35.5" />
          <line x1="23.5" y1="27.5" x2="23.5" y2="38.5" opacity="0.8" />
          <line x1="54.5" y1="27.5" x2="54.5" y2="38.5" opacity="0.8" />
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
        <span className="block text-[9px] font-semibold tracking-[0.3em] text-zinc-400">THE</span>
        <span className="block text-[15px] font-extrabold italic tracking-tight text-zinc-50">GRIDIRON</span>
        <span className="block text-xs font-semibold tracking-[0.35em] text-brand-400">CAPITAL</span>
      </span>
    </span>
  );
}
