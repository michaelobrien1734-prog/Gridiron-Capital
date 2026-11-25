"use client";

import { useState } from "react";

/** Copies an absolute link to a site path. */
export function CopyLinkButton({ path, label = "Copy link" }: { path: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      onClick={async () => {
        await navigator.clipboard.writeText(new URL(path, window.location.origin).toString());
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      }}
      className="rounded-md border border-zinc-700 px-3 py-1.5 text-sm hover:border-orange-400"
    >
      {copied ? "Copied!" : label}
    </button>
  );
}
