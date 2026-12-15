import type { MetadataRoute } from "next";
import { NAV_ITEMS } from "@/lib/nav";

import { SITE_URL as BASE } from "@/lib/site";

/** Main pages for search engines. Rankings and the trade calculator rank highest: they're what people search for. */
export default function sitemap(): MetadataRoute.Sitemap {
  const top = new Set(["/rankings", "/trade"]);
  return [
    { url: BASE, changeFrequency: "daily", priority: 1 },
    ...NAV_ITEMS.map((i) => ({
      url: `${BASE}${i.href}`,
      changeFrequency: "daily" as const,
      priority: top.has(i.href) ? 0.9 : 0.6,
    })),
  ];
}
