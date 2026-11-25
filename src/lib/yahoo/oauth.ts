/**
 * Yahoo login (OAuth 2). Yahoo's fantasy data always needs a signed-in user, even for public leagues.
 *
 * Setup (free): create an app at https://developer.yahoo.com/apps/create with "Fantasy Sports: Read"
 * permission and redirect URI "oob", then put YAHOO_CLIENT_ID and YAHOO_CLIENT_SECRET in .env.
 *
 * Tokens stay on the server: they're kept in .data/yahoo-token.json (git-ignored) and never sent
 * to the browser.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const AUTH_URL = "https://api.login.yahoo.com/oauth2/request_auth";
const TOKEN_URL = "https://api.login.yahoo.com/oauth2/get_token";
const REDIRECT_URI = "oob"; // Yahoo shows a code to paste back, so no public callback URL is needed
const TOKEN_FILE = path.join(process.cwd(), ".data", "yahoo-token.json");

interface StoredToken {
  accessToken: string;
  refreshToken: string;
  expiresAt: number; // ms since epoch
}

export class YahooError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

function credentials() {
  if (process.env.PUBLIC_SITE === "1") return null; // would share the owner's Yahoo login with everyone
  const id = process.env.YAHOO_CLIENT_ID?.trim();
  const secret = process.env.YAHOO_CLIENT_SECRET?.trim();
  return id && secret ? { id, secret } : null;
}

export const yahooConfigured = () => credentials() !== null;

export function yahooAuthorizeUrl(): string {
  const c = credentials();
  if (!c) throw new YahooError("Yahoo isn't set up yet.", 400);
  const q = new URLSearchParams({ client_id: c.id, redirect_uri: REDIRECT_URI, response_type: "code" });
  return `${AUTH_URL}?${q}`;
}

async function readToken(): Promise<StoredToken | null> {
  try {
    return JSON.parse(await readFile(TOKEN_FILE, "utf8")) as StoredToken;
  } catch {
    return null;
  }
}

async function saveToken(t: StoredToken) {
  await mkdir(path.dirname(TOKEN_FILE), { recursive: true });
  await writeFile(TOKEN_FILE, JSON.stringify(t), { encoding: "utf8", mode: 0o600 });
}

export async function yahooConnected(): Promise<boolean> {
  return (await readToken()) !== null;
}

async function tokenRequest(body: Record<string, string>): Promise<StoredToken> {
  const c = credentials();
  if (!c) throw new YahooError("Yahoo isn't set up yet.", 400);
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: {
      Authorization: `Basic ${Buffer.from(`${c.id}:${c.secret}`).toString("base64")}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({ redirect_uri: REDIRECT_URI, ...body }),
    cache: "no-store",
  });
  const j = (await res.json().catch(() => ({}))) as { access_token?: string; refresh_token?: string; expires_in?: number; error_description?: string };
  if (!res.ok || !j.access_token) {
    throw new YahooError(j.error_description ? `Yahoo: ${j.error_description}` : "Yahoo didn't accept that code. Get a new one and try again.", 401);
  }
  const t = { accessToken: j.access_token, refreshToken: j.refresh_token ?? body.refresh_token ?? "", expiresAt: Date.now() + (j.expires_in ?? 3600) * 1000 };
  await saveToken(t);
  return t;
}

/** Exchange the code Yahoo showed the user for tokens. */
export async function connectYahoo(code: string) {
  await tokenRequest({ grant_type: "authorization_code", code: code.trim() });
}

/** A valid access token, refreshed when it's about to expire. */
export async function yahooAccessToken(): Promise<string> {
  const t = await readToken();
  if (!t) throw new YahooError("Connect your Yahoo account first.", 401);
  if (t.expiresAt - Date.now() > 60_000) return t.accessToken;
  return (await tokenRequest({ grant_type: "refresh_token", refresh_token: t.refreshToken })).accessToken;
}

/** GET a Yahoo Fantasy API path as JSON (e.g. "league/466.l.123/settings"). */
export async function yahooGet(apiPath: string): Promise<unknown> {
  const token = await yahooAccessToken();
  const sep = apiPath.includes("?") ? "&" : "?";
  const res = await fetch(`https://fantasysports.yahooapis.com/fantasy/v2/${apiPath}${sep}format=json`, {
    headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
    cache: "no-store",
  });
  if (res.status === 401) throw new YahooError("Yahoo sign-in expired. Reconnect your Yahoo account.", 401);
  if (res.status === 400 || res.status === 404) throw new YahooError("League not found on Yahoo, or your Yahoo account isn't in it.", 404);
  if (!res.ok) throw new YahooError(`Yahoo returned an error (${res.status}). Try again in a minute.`, 502);
  return res.json();
}
