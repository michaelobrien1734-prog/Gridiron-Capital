import type { Metadata } from "next";
import { SITE_NAME, SITE_URL } from "@/lib/site";
import Link from "next/link";
import { Anton, Geist, Geist_Mono } from "next/font/google";
import { Suspense } from "react";
import { Logo } from "@/components/Logo";
import { SiteNav } from "@/components/SiteNav";
import { NAV_ITEMS } from "@/lib/nav";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });
/** Condensed display face for big headlines. */
const anton = Anton({ variable: "--font-anton", weight: "400", subsets: ["latin"] });

const SITE_DESCRIPTION =
  "Dynasty fantasy football rankings updated every day, a trade calculator built on real player values, title odds and league tools for Sleeper, ESPN, Yahoo and Fantrax.";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: `${SITE_NAME} | Dynasty Fantasy Football Rankings & Trade Calculator`,
    template: `%s · ${SITE_NAME}`,
  },
  description: SITE_DESCRIPTION,
  keywords: [
    "dynasty football rankings",
    "dynasty fantasy football",
    "superflex dynasty rankings",
    "dynasty trade calculator",
    "fantasy football trade calculator",
    "NFL dynasty rankings",
    "Sleeper dynasty football",
  ],
  openGraph: {
    type: "website",
    siteName: SITE_NAME,
    url: "/",
    title: `${SITE_NAME} | Dynasty Fantasy Football Rankings & Trade Calculator`,
    description: SITE_DESCRIPTION,
  },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} ${anton.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col text-zinc-100">
        <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded focus:bg-brand-500 focus:px-3 focus:py-1 focus:text-zinc-950">
          Skip to content
        </a>
        <header className="sticky top-0 z-40 border-b border-white/5 bg-zinc-950/75 backdrop-blur-xl after:absolute after:inset-x-0 after:-bottom-px after:h-px after:bg-gradient-to-r after:from-transparent after:via-brand-500/70 after:to-transparent">
          <nav aria-label="Main" className="mx-auto flex max-w-6xl items-center gap-4 px-4 py-2.5">
            <Link href="/" aria-label={`${SITE_NAME} home`} className="shrink-0">
              <Logo />
            </Link>
            {/* SiteNav reads the URL (active link); the fallback is the same links without highlighting. */}
            <Suspense
              fallback={
                <div className="hidden items-center gap-1 lg:flex">
                  {NAV_ITEMS.map((i) => (
                    <Link key={i.href} href={i.href} className="rounded-md px-2.5 py-1.5 text-sm text-zinc-300">{i.label}</Link>
                  ))}
                </div>
              }
            >
              <SiteNav />
            </Suspense>
          </nav>
        </header>
        <main id="main" className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:py-10">{children}</main>
        <footer className="mt-10 border-t border-white/5 bg-zinc-950/60 px-4 py-6 text-center text-xs text-zinc-500">
          <div className="font-[family-name:var(--font-display)] text-lg uppercase tracking-wide text-zinc-300">
            The Gridiron <span className="text-brand-500">Capital</span>
          </div>
          <div className="mt-1">Data: Sleeper, nflverse (box scores, snap counts, schedule), DynastyProcess player IDs · Values are our own model estimates.</div>
        </footer>
      </body>
    </html>
  );
}
