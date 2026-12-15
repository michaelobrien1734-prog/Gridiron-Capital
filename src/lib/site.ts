/** Site name and public address. Set NEXT_PUBLIC_SITE_URL in production (e.g. https://www.example.com). */
export const SITE_NAME = "The Gridiron Capital";
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000").replace(/\/$/, "");
