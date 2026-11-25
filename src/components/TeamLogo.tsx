import { teamInfo, teamLogoUrl } from "@/lib/teams";

/** NBA team abbreviation with its official logo (falls back to the plain text, e.g. "TOT" or FA). */
export function TeamLogo({ team, size = 22, showAbbr = true, bare = false, className = "" }: {
  team: string | null | undefined;
  size?: number;
  showAbbr?: boolean;
  /** No badge behind the logo; a faint glow keeps dark logos visible. */
  bare?: boolean;
  className?: string;
}) {
  const url = teamLogoUrl(team);
  const info = teamInfo(team);
  return (
    <span className={`inline-flex items-center gap-1.5 align-middle ${className}`}>
      {url && bare && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt={info ? `${info.name} logo` : ""} width={size} height={size} loading="lazy"
          className="shrink-0 drop-shadow-[0_0_1.5px_rgba(255,255,255,0.55)]" style={{ width: size, height: size }} />
      )}
      {url && !bare && (
        // Light badge so dark logos (Nets, Spurs, Raptors) stay visible on the dark page.
        <span className="inline-flex shrink-0 items-center justify-center rounded-md bg-zinc-100 p-0.5 shadow-sm" style={{ width: size + 4, height: size + 4 }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={url} alt={info ? `${info.name} logo` : ""} width={size} height={size} loading="lazy" style={{ width: size, height: size }} />
        </span>
      )}
      {showAbbr && <span>{info?.abbr ?? team ?? "FA"}</span>}
    </span>
  );
}
