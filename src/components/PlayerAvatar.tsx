"use client";

import { useState } from "react";

/**
 * Small player headshot: Sleeper's NFL photo, falling back to initials. (`team` is accepted for
 * convenience but not drawn; team branding lives in the player page header.)
 */
export function PlayerAvatar({
  sleeperId,
  name,
  size = 28,
  phoneSize,
}: {
  sleeperId?: string | null;
  gsisId?: string | null;
  name: string;
  team?: string | null;
  size?: number;
  /** Smaller size used on phone-width screens (under 640px). */
  phoneSize?: number;
}) {
  const sources = [
    sleeperId ? `https://sleepercdn.com/content/nfl/players/thumb/${sleeperId}.jpg` : null,
  ].filter((s): s is string => !!s);
  const [idx, setIdx] = useState(0);
  const initials = name
    .split(/\s+/)
    .filter((w) => /^[A-Za-zÀ-ž]/.test(w))
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase();

  // With phoneSize, the .fcf-av class switches between the two sizes via CSS variables.
  const style = phoneSize
    ? ({ "--av": `${size}px`, "--av-phone": `${phoneSize}px` } as React.CSSProperties)
    : { width: size, height: size };
  const sizeClass = phoneSize ? "fcf-av " : "";
  if (idx >= sources.length) {
    return (
      <span
        style={{ ...style, fontSize: Math.max(9, size * 0.36) }}
        className={`${sizeClass}inline-flex shrink-0 items-center justify-center rounded-full bg-zinc-800 font-semibold text-zinc-400`}
        aria-hidden
      >
        {initials}
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={sources[idx]}
      alt=""
      loading="lazy"
      style={style}
      onError={() => setIdx((i) => i + 1)}
      className={`${sizeClass}shrink-0 rounded-full bg-zinc-800 object-cover object-top`}
    />
  );
}
