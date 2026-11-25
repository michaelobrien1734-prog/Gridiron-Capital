/**
 * Public-site guardrails. Set PUBLIC_SITE=1 on the hosted site:
 * - Yahoo import is off (it would use the site owner's Yahoo login for every visitor).
 * - ESPN private-league cookies are ignored (same reason).
 * - League imports are rate-limited per visitor and capped overall.
 */
export const isPublicSite = () => process.env.PUBLIC_SITE === "1";

const MAX_LEAGUES = () => Number(process.env.MAX_LEAGUES ?? 300);
const PER_HOUR = 10;
const hits = new Map<string, number[]>();

/** Best-effort per-visitor limit (per server instance): 10 imports an hour. */
export function importRateLimited(ip: string, now = Date.now()): boolean {
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < 3_600_000);
  if (recent.length >= PER_HOUR) {
    hits.set(ip, recent);
    return true;
  }
  hits.set(ip, [...recent, now]);
  if (hits.size > 5000) hits.clear(); // keep memory bounded
  return false;
}

export const leagueCapReached = (count: number) => count >= MAX_LEAGUES();

export function clientIp(request: Request): string {
  return request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "local";
}
