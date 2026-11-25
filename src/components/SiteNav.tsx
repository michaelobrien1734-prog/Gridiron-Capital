"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { NAV_ITEMS } from "@/lib/nav";


/** Site navigation: inline links on desktop, a disclosure menu on small screens. */
export function SiteNav() {
  const pathname = usePathname();
  const menu = useRef<HTMLDetailsElement>(null);
  const isActive = (href: string) => pathname === href || pathname.startsWith(`${href}/`);
  // Close the mobile menu after navigating.
  useEffect(() => {
    if (menu.current) menu.current.open = false;
  }, [pathname]);

  const link = (href: string, label: string, extra = "") => (
    <Link
      key={href}
      href={href}
      aria-current={isActive(href) ? "page" : undefined}
      className={`rounded-full px-3 py-1.5 text-sm font-medium transition ${isActive(href) ? "bg-orange-500/15 text-orange-300 shadow-[inset_0_0_0_1px_rgba(249,115,22,0.45),0_0_16px_-4px_rgba(249,115,22,0.6)]" : "text-zinc-300 hover:bg-white/5 hover:text-white"} ${extra}`}
    >
      {label}
    </Link>
  );

  return (
    <>
      <div className="hidden items-center gap-1 lg:flex">{NAV_ITEMS.map((i) => link(i.href, i.label))}</div>
      <details ref={menu} className="relative ml-auto lg:hidden">
        <summary className="cursor-pointer list-none rounded-md border border-zinc-700 px-3 py-1.5 text-sm text-zinc-200" aria-label="Open menu">
          Menu ☰
        </summary>
        <div className="absolute right-0 z-20 mt-2 flex w-48 flex-col fcf-card bg-zinc-950 p-1 shadow-xl">
          {NAV_ITEMS.map((i) => link(i.href, i.label, "block"))}
        </div>
      </details>
    </>
  );
}
