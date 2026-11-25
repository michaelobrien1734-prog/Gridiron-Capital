"use client";

import { useState } from "react";

/**
 * Small player headshot. Tries NBA.com's official headshot (uniform, handles many at once) when we
 * know the NBA ID, then Sleeper's photo, then falls back to initials. (`team` is accepted for
 * convenience but not drawn; team branding lives in the player page header.)
 */
export function PlayerAvatar({
  sleeperId,
  nbaId,
  name,
  size = 28,
}: {
  sleeperId?: string | null;
  nbaId?: number | null;
  name: string;
  team?: string | null;
  size?: number;
}) {
  const sources = [
    nbaId ? `https://cdn.nba.com/headshots/nba/latest/260x190/${nbaId}.png` : null,
    sleeperId ? `https://sleepercdn.com/content/nba/players/thumb/${sleeperId}.jpg` : null,
  ].filter((s): s is string => !!s);
  const [idx, setIdx] = useState(0);
  const initials = name
    .split(/\s+/)
    .filter((w) => /^[A-Za-zÀ-ž]/.test(w))
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase();

  const style = { width: size, height: size };
  if (idx >= sources.length) {
    return (
      <span
        style={{ ...style, fontSize: Math.max(9, size * 0.36) }}
        className="inline-flex shrink-0 items-center justify-center rounded-full bg-zinc-800 font-semibold text-zinc-400"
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
      className="shrink-0 rounded-full bg-zinc-800 object-cover object-top"
    />
  );
}
