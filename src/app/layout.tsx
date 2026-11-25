import type { Metadata } from "next";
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

export const metadata: Metadata = {
  title: { default: "Full Court Fantasy", template: "%s · Full Court Fantasy" },
  description:
    "Dynasty and redraft fantasy basketball tools for Sleeper NBA leagues: rankings, power rankings, trades, schedules, injuries and breakouts.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} ${anton.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col text-zinc-100">
        <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded focus:bg-orange-500 focus:px-3 focus:py-1 focus:text-zinc-950">
          Skip to content
        </a>
        <header className="sticky top-0 z-40 border-b border-white/5 bg-zinc-950/75 backdrop-blur-xl after:absolute after:inset-x-0 after:-bottom-px after:h-px after:bg-gradient-to-r after:from-transparent after:via-orange-500/70 after:to-transparent">
          <nav aria-label="Main" className="mx-auto flex max-w-6xl items-center gap-4 px-4 py-2.5">
            <Link href="/" aria-label="Full Court Fantasy home" className="shrink-0">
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
            Full Court <span className="text-orange-500">Fantasy</span>
          </div>
          <div className="mt-1">Data: Sleeper, NBA stats (nba_api), ESPN positions · Values are our own model estimates.</div>
        </footer>
      </body>
    </html>
  );
}
