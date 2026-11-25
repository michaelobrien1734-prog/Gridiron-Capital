/** A fantasy team's Sleeper logo, or its first letter when it has none. */
export function FantasyTeamLogo({ src, name, size = 28 }: { src: string | null | undefined; name: string; size?: number }) {
  return src ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt="" width={size} height={size} loading="lazy" className="shrink-0 rounded-full object-cover ring-1 ring-white/15" style={{ width: size, height: size }} />
  ) : (
    <span className="inline-flex shrink-0 items-center justify-center rounded-full bg-zinc-800 font-bold text-zinc-300 ring-1 ring-white/10" style={{ width: size, height: size, fontSize: size * 0.42 }}>
      {name.charAt(0).toUpperCase()}
    </span>
  );
}
