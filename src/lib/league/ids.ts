/**
 * League IDs by provider. Sleeper IDs are bare digits (kept as-is so existing links work);
 * ESPN, Yahoo and Fantrax IDs get a prefix so they can never collide with a Sleeper ID.
 */
export type Provider = "sleeper" | "espn" | "fantrax" | "yahoo";

export const LEAGUE_ID_RE = /^(\d{6,25}|espn-\d{1,12}|yahoo-\d{1,12}|fantrax-[a-z0-9]{6,32})$/i;

export const isLeagueId = (v: string | null | undefined): v is string => !!v && LEAGUE_ID_RE.test(v);

export function providerOf(leagueId: string): Provider {
  if (leagueId.startsWith("espn-")) return "espn";
  if (leagueId.startsWith("fantrax-")) return "fantrax";
  if (leagueId.startsWith("yahoo-")) return "yahoo";
  return "sleeper";
}

export const PROVIDER_LABEL: Record<Provider, string> = { sleeper: "Sleeper", espn: "ESPN", fantrax: "Fantrax", yahoo: "Yahoo" };

/** The provider's own ID (without our prefix). */
export const externalId = (leagueId: string) => leagueId.replace(/^(espn|fantrax|yahoo)-/, "");

/**
 * Turn what a user pasted (a bare ID or the league's web address) into our league ID,
 * or null if it doesn't look like a league from that provider.
 */
export function parseLeagueInput(provider: Provider, raw: string): string | null {
  const s = raw.trim();
  if (provider === "sleeper") {
    const m = s.match(/(?:league\/)?(\d{6,25})/);
    return m ? m[1] : null;
  }
  if (provider === "espn") {
    // e.g. https://fantasy.espn.com/football/league?leagueId=12345678
    const m = s.match(/leagueId=(\d{1,12})/i) ?? s.match(/^(\d{1,12})$/);
    return m ? `espn-${m[1]}` : null;
  }
  if (provider === "yahoo") {
    // e.g. https://football.fantasysports.yahoo.com/f1/12345 or a league key like 466.l.12345
    const m = s.match(/\/(?:nfl|f1)\/(\d{1,12})/i) ?? s.match(/\.l\.(\d{1,12})/i) ?? s.match(/^(\d{1,12})$/);
    return m ? `yahoo-${m[1]}` : null;
  }
  // e.g. https://www.fantrax.com/fantasy/league/abc123def456/home
  const m = s.match(/league\/([a-z0-9]{6,32})/i) ?? s.match(/leagueId=([a-z0-9]{6,32})/i) ?? s.match(/^([a-z0-9]{6,32})$/i);
  return m ? `fantrax-${m[1].toLowerCase()}` : null;
}
