import { teamInfo } from "@/lib/teams";

/** Lowercase, no accents/punctuation/suffixes: "Ja'Kobe Walter Jr." → "jakobe walter". */
export function normalizeName(name: string): string {
  // Fantrax lists "Last, First".
  const flipped = name.includes(",") ? name.split(",").map((x) => x.trim()).reverse().join(" ") : name;
  return flipped
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[.'’`]/g, "")
    .replace(/[-_]/g, " ")
    .split(/\s+/)
    .filter((w) => w && !["jr", "sr", "ii", "iii", "iv", "v"].includes(w))
    .join(" ");
}

const teamKey = (t: string | null | undefined) => teamInfo(t)?.abbr ?? null;

export interface KnownPlayer {
  sleeperId: string;
  fullName: string;
  team: string | null;
  espnId: number | null;
  active: boolean;
}

export interface ExternalPlayer {
  name: string;
  team?: string | null;
  espnId?: number | null;
}

/**
 * Matches another site's players to ours: ESPN ID first, then name (+ team to break ties).
 * Returns null instead of guessing when a name is ambiguous and the team doesn't settle it.
 */
export function playerMatcher(known: KnownPlayer[]) {
  const byEspn = new Map<number, KnownPlayer>();
  const byName = new Map<string, KnownPlayer[]>();
  for (const p of known) {
    if (p.espnId != null) byEspn.set(p.espnId, p);
    const k = normalizeName(p.fullName);
    byName.set(k, [...(byName.get(k) ?? []), p]);
  }
  return (x: ExternalPlayer): KnownPlayer | null => {
    if (x.espnId != null && byEspn.has(x.espnId)) return byEspn.get(x.espnId)!;
    const cands = byName.get(normalizeName(x.name)) ?? [];
    if (cands.length <= 1) return cands[0] ?? null;
    const team = teamKey(x.team);
    const sameTeam = team ? cands.filter((c) => teamKey(c.team) === team) : [];
    if (sameTeam.length === 1) return sameTeam[0];
    const active = (sameTeam.length ? sameTeam : cands).filter((c) => c.active);
    return active.length === 1 ? active[0] : null;
  };
}
