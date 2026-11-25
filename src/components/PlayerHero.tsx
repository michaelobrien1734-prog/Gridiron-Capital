import Link from "next/link";
import { WatchButton } from "@/components/market";
import { ageDecimal } from "@/lib/format";
import { teamInfo, teamLogoUrl } from "@/lib/teams";

export interface PlayerHeroProps {
  sleeperId: string;
  nbaId: number | null;
  firstName: string;
  lastName: string;
  fullName: string;
  team: string | null;
  positions: string[];
  primaryPosition: string | null;
  jerseyNumber: number | null;
  birthDate: Date | null;
  heightIn: number | null;
  weightLb: number | null;
  yearsExp: number | null;
  injuryStatus: string | null;
  isRookie: boolean;
  draft: string;
  owner: { leagueId: string; rosterId: number; teamName: string; slot: string } | null;
  leagueId: string | null;
}

const feetInches = (inches: number | null) => (inches ? `${Math.floor(inches / 12)}'${inches % 12}"` : "—");

/** Team-branded player header: team color, faint logo pattern, big logo behind the headshot. */
export function PlayerHero(p: PlayerHeroProps) {
  const t = teamInfo(p.team);
  const logo = teamLogoUrl(p.team);
  const color = t?.color ?? "#3f3f46";
  const headshot = p.nbaId
    ? `https://cdn.nba.com/headshots/nba/latest/1040x760/${p.nbaId}.png`
    : `https://sleepercdn.com/content/nba/players/${p.sleeperId}.jpg`;
  const positions = [p.primaryPosition, ...p.positions.filter((x) => x !== p.primaryPosition)].filter(Boolean).join("/");
  const first = p.firstName || p.fullName.split(" ")[0];
  const last = p.lastName || p.fullName.split(" ").slice(1).join(" ");

  return (
    <section
      aria-label={`${p.fullName} player card`}
      className="relative overflow-hidden rounded-2xl border border-white/10"
      style={{ background: `linear-gradient(115deg, ${color} 0%, ${color} 38%, color-mix(in srgb, ${color} 45%, #09090b) 100%)` }}
    >
      {/* faint repeating logo pattern, fading out toward the photo */}
      {logo && (
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 opacity-[0.08]"
          style={{
            backgroundImage: `url(${logo})`,
            backgroundSize: "56px 56px",
            backgroundRepeat: "repeat",
            maskImage: "linear-gradient(to left, black 30%, transparent 75%)",
            WebkitMaskImage: "linear-gradient(to left, black 30%, transparent 75%)",
          }}
        />
      )}

      <div className="relative grid md:grid-cols-[minmax(0,320px)_1fr]">
        {/* photo column */}
        <div className="relative flex flex-col">
          {/* not overflow-hidden: the photo's faded edges extend past the frame instead of being cut off */}
          <div className="relative h-60 sm:h-72">
            {logo && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={logo}
                alt=""
                aria-hidden
                className="absolute -left-10 top-3 h-56 w-56 object-contain opacity-50 sm:h-64 sm:w-64"
                // a faint light outline keeps dark logos (Pelicans, Jazz, Pacers) visible on dark team colors
                style={{ filter: "drop-shadow(0 0 1px rgba(255,255,255,0.55)) drop-shadow(0 0 6px rgba(255,255,255,0.18))" }}
              />
            )}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={headshot}
              alt={p.fullName}
              className="absolute -bottom-6 left-1/2 h-[104%] max-w-none -translate-x-1/2 object-contain object-bottom drop-shadow-[0_10px_18px_rgba(0,0,0,0.5)]"
              style={{
                // Soften the hard crop lines at the shoulders and bottom of NBA headshots.
                maskImage: "linear-gradient(to right, transparent 0%, black 14%, black 86%, transparent 100%)",
                WebkitMaskImage: "linear-gradient(to right, transparent 0%, black 14%, black 86%, transparent 100%)",
              }}
            />
          </div>
          {/* team box overlaps the bottom of the photo so the jersey tucks behind it */}
          <div className="relative z-10 -mt-6 bg-zinc-950/95 px-5 pb-4 pt-5 text-center shadow-[0_-12px_24px_-8px_rgba(0,0,0,0.6)] md:[clip-path:polygon(0_0,90%_0,100%_100%,0_100%)]">
            <div className="text-2xl font-extrabold uppercase tracking-wide text-white">{t?.name ?? "Free agent"}</div>
            <div className="mt-0.5 text-base font-semibold">
              <span className="text-pink-400">{positions || "—"}</span>
              <span className="text-zinc-200"> • {t?.abbr ?? "FA"}{p.jerseyNumber != null ? ` • #${p.jerseyNumber}` : ""}</span>
            </div>
          </div>
        </div>

        {/* details column */}
        <div className="flex flex-col justify-center gap-4 p-5 text-white sm:p-6">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            {p.owner ? (
              <Link href={`/league/${p.owner.leagueId}/team/${p.owner.rosterId}`} className="flex items-center gap-1.5 text-white/90 hover:text-white">
                <span className="text-sky-300" aria-hidden>→</span> {p.owner.teamName}
                <span className="text-xs text-white/60">({p.owner.slot.toLowerCase()})</span>
              </Link>
            ) : (
              p.leagueId && <span className="rounded-full bg-emerald-500/25 px-2 py-0.5 text-xs font-semibold text-emerald-200">Free agent in your league</span>
            )}
            {p.isRookie && <span className="rounded-full bg-sky-400/25 px-2 py-0.5 text-xs font-semibold text-sky-100">ROOKIE</span>}
            {p.injuryStatus && <span className="rounded-full bg-red-600 px-2 py-0.5 text-xs font-bold">{p.injuryStatus}</span>}
          </div>

          <h1 className="leading-none">
            <span className="block text-2xl font-bold uppercase tracking-wide text-white/95 sm:text-3xl">{first}</span>
            <span className="block text-4xl font-extrabold uppercase tracking-tight sm:text-5xl">{last}</span>
          </h1>

          <dl className="grid max-w-xl grid-cols-4 gap-2 text-center sm:text-left">
            {[
              ["Age", ageDecimal(p.birthDate)?.toFixed(1) ?? "—"],
              ["Height", feetInches(p.heightIn)],
              ["Weight", p.weightLb ? `${p.weightLb} lbs` : "—"],
              ["Exp", String(p.yearsExp ?? 0)],
            ].map(([k, v]) => (
              <div key={k}>
                <dt className="text-xs font-semibold uppercase tracking-wider text-white/70">{k}</dt>
                <dd className="text-xl font-extrabold tabular-nums sm:text-3xl">{v}</dd>
              </div>
            ))}
          </dl>

          <div className="flex flex-wrap items-center gap-3">
            <Link
              href={`/trade${p.leagueId ? `?league=${p.leagueId}` : ""}`}
              className="rounded-full bg-white/85 px-5 py-2 text-sm font-bold uppercase tracking-wide text-zinc-900 hover:bg-white"
            >
              Trade calculator
            </Link>
            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-white/85" title="Add to watchlist">
              <WatchButton id={p.sleeperId} name={p.fullName} />
            </span>
            <span className="text-xs text-white/70">Draft: {p.draft}</span>
          </div>
        </div>
      </div>
    </section>
  );
}
