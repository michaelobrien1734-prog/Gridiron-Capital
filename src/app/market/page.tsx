import { isLeagueId } from "@/lib/league/ids";
import { GLYPHS, PageHero } from "@/components/PageHero";
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { ChangeText, Sparkline, WatchButton, WatchlistView } from "@/components/market";
import { OutlookBadge } from "@/components/OutlookBadge";
import { PlayerAvatar } from "@/components/PlayerAvatar";
import { TeamLogo } from "@/components/TeamLogo";
import { prisma } from "@/lib/db";
import { marketBoard, observedTrades, portfolios } from "@/lib/market/service";
import { resolveProfile } from "@/lib/values/queries";

export const metadata: Metadata = { title: "Dynasty Stock Market" };

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const TABS = [
  ["movers", "Risers & fallers"],
  ["signals", "Buy low / sell high"],
  ["all", "All stocks"],
  ["watchlist", "Watchlist"],
  ["portfolios", "Team portfolios"],
  ["trades", "Observed trades"],
] as const;

type Stock = NonNullable<Awaited<ReturnType<typeof marketBoard>>>["stocks"][number];

function StockLine({ s, q, window, tone }: { s: Stock; q: string; window: 7 | 30; tone?: "up" | "down" }) {
  const ch = window === 7 ? s.change7 : s.change30;
  const toneText = tone === "up" ? "text-emerald-400" : tone === "down" ? "text-red-400" : "text-zinc-100";
  const chip = tone === "up" ? "bg-emerald-500/15 text-emerald-300" : tone === "down" ? "bg-red-500/15 text-red-300" : "bg-white/5";
  return (
    <li className="flex items-center gap-2.5 px-3 py-3 sm:gap-3 sm:px-4 sm:py-3.5">
      <WatchButton id={s.sleeperId} name={s.name} />
      <span className="shrink-0"><PlayerAvatar sleeperId={s.sleeperId} gsisId={s.gsisId} name={s.name} team={s.team} size={44} /></span>
      <div className="min-w-0 flex-1">
        <Link href={`/player/${s.sleeperId}${q}`} className={`block truncate text-base font-bold hover:underline sm:text-lg ${toneText}`}>{s.name}</Link>
        <span className="mt-0.5 flex flex-wrap items-center gap-2 text-sm text-zinc-400">
          <span>{s.position}</span>
          <TeamLogo team={s.team} size={16} />
          <span>· age {s.age ?? "?"}</span>
        </span>
        {s.drivers[0] && <span className="mt-0.5 line-clamp-2 text-xs text-zinc-400 sm:text-sm">{s.drivers[0].text}</span>}
      </div>
      <span className="hidden shrink-0 sm:block"><Sparkline data={s.spark} tone={tone} /></span>
      <div className="w-16 shrink-0 text-right sm:w-20">
        <div className="font-mono text-lg font-bold text-zinc-50">{s.price.toFixed(1)}</div>
        <span className={`inline-block rounded-md px-1.5 py-0.5 font-mono text-sm font-semibold ${chip}`}><ChangeText abs={ch?.abs} /></span>
      </div>
    </li>
  );
}

export default async function MarketPage({ searchParams }: PageProps<"/market">) {
  await connection();
  const sp = await searchParams;
  const tab = (TABS.find(([k]) => k === one(sp.tab))?.[0] ?? "movers") as (typeof TABS)[number][0];
  const window = one(sp.window) === "7" ? 7 : 30;
  const leagues = await prisma.league.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } });
  const lp = one(sp.league);
  const leagueId = lp === "none" ? null : lp && isLeagueId(lp) ? lp : leagues[0]?.id ?? null;
  const profile = await resolveProfile(leagueId);
  const board = await marketBoard(profile);
  const search = (one(sp.q) ?? "").trim().toLowerCase();
  const q = leagueId ? `?league=${leagueId}` : "";
  const href = (patch: Record<string, string>) => {
    const p = new URLSearchParams({ tab, window: String(window), league: leagueId ?? "none", ...patch });
    return `/market?${p}`;
  };
  const pill = (active: boolean) => `rounded-md px-3 py-1 text-sm ${active ? "bg-brand-500 font-medium text-zinc-950" : "text-zinc-300 hover:bg-zinc-800"}`;

  if (!board) return <p className="text-zinc-400">No values yet. Run <code>npm run daily</code>.</p>;
  const ranked = board.stocks.filter((s) => s.rank <= 400);
  const ch = (s: Stock) => (window === 7 ? s.change7?.abs : s.change30?.abs) ?? 0;
  const risers = [...ranked].sort((a, b) => ch(b) - ch(a)).filter((s) => ch(s) > 0).slice(0, 15);
  const fallers = [...ranked].sort((a, b) => ch(a) - ch(b)).filter((s) => ch(s) < 0).slice(0, 15);

  return (
    <div className="space-y-5">
      <PageHero eyebrow="Dynasty Stock Market" title="Buy low." accent="Sell high." glyph={GLYPHS.market}>
        
        <p className="text-sm text-zinc-400">
          Every player&apos;s dynasty value as a 0–100 &quot;stock price&quot; (the best player = 100), tracked daily.{" "}
          <span className="font-semibold text-zinc-200">All prices are our model&apos;s estimates</span>, not market data. Real trades from your league are on the
          &quot;Observed trades&quot; tab. History since week 1
          {board.reconstructedThrough ? ` (through ${board.reconstructedThrough}) was reconstructed from box scores and doesn't know past injuries or depth charts` : ""}.
        </p>
      </PageHero>

      <nav aria-label="Market sections" className="fcf-pills flex flex-wrap gap-1 border-b border-zinc-800 pb-2">
        {TABS.map(([k, label]) => <Link key={k} href={href({ tab: k })} className={pill(tab === k)} aria-current={tab === k ? "page" : undefined}>{label}</Link>)}
      </nav>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        {(tab === "movers" || tab === "all") && (
          <>
            <Link href={href({ window: "7" })} className={pill(window === 7)}>7 days</Link>
            <Link href={href({ window: "30" })} className={pill(window === 30)}>30 days</Link>
          </>
        )}
        <span className="text-zinc-500">Scoring:</span>
        <Link href={href({ league: "none" })} className={pill(!leagueId)}>Default</Link>
        {leagues.map((l) => <Link key={l.id} href={href({ league: l.id })} className={pill(leagueId === l.id)}>{l.name}</Link>)}
      </div>

      {tab === "movers" && (
        <div className="grid gap-6 lg:grid-cols-2">
          {[["Risers", risers], ["Fallers", fallers]].map(([title, list]) => (
            <section key={title as string} aria-labelledby={`h-${title}`}>
              <h2 id={`h-${title}`} className={`fcf-h2 ${title === "Risers" ? "!text-emerald-400" : "!text-red-400"}`}>{title === "Risers" ? "▲" : "▼"} {title as string} · last {window} days</h2>
              <ul className="divide-y divide-zinc-800 fcf-card">
                {(list as Stock[]).map((s) => <StockLine key={s.sleeperId} s={s} q={q} window={window} tone={title === "Risers" ? "up" : "down"} />)}
                {!(list as Stock[]).length && <li className="px-3 py-2 text-sm text-zinc-500">No moves yet.</li>}
              </ul>
            </section>
          ))}
        </div>
      )}

      {tab === "signals" && (
        <div className="grid gap-4 lg:grid-cols-2">
          {(["buy-low", "sell-high"] as const).map((kind) => {
            const list = ranked.filter((s) => s.signal?.kind === kind).slice(0, 20);
            return (
              <section key={kind} aria-labelledby={`h-${kind}`}>
                <h2 id={`h-${kind}`} className="fcf-h2">{kind === "buy-low" ? "Buy low" : "Sell high"}</h2>
                <p className="mb-2 text-xs text-zinc-500">Model signal from the last 30 days of value changes. An estimate, not a market price.</p>
                <ul className="divide-y divide-zinc-800 fcf-card">
                  {list.map((s) => (
                    <li key={s.sleeperId} className="px-4 py-3.5">
                      <div className="flex items-center gap-2">
                        <WatchButton id={s.sleeperId} name={s.name} />
                        <PlayerAvatar sleeperId={s.sleeperId} gsisId={s.gsisId} name={s.name} team={s.team} size={44} />
                        <Link href={`/player/${s.sleeperId}${q}`} className="min-w-0 flex-1 truncate font-medium hover:text-brand-400">{s.name}</Link>
                        <span className="font-mono font-semibold">{s.price.toFixed(1)}</span>
                        <span className="w-14 text-right font-mono text-xs"><ChangeText abs={s.change30?.abs} /></span>
                      </div>
                      <p className={`mt-2 text-base ${kind === "buy-low" ? "text-emerald-300" : "text-amber-300"}`}>{s.signal!.reason}</p>
                    </li>
                  ))}
                  {!list.length && <li className="px-3 py-2 text-sm text-zinc-500">None right now.</li>}
                </ul>
              </section>
            );
          })}
        </div>
      )}

      {tab === "all" && (
        <section className="space-y-2">
          <form action="/market" className="flex gap-3">
            <input type="hidden" name="tab" value="all" />
            <input type="hidden" name="league" value={leagueId ?? "none"} />
            <input type="hidden" name="window" value={window} />
            <label htmlFor="q" className="sr-only">Search players</label>
            <input id="q" name="q" defaultValue={search} placeholder="Search players…" className="fcf-input flex-1" />
            <button className="fcf-btn">Search</button>
          </form>
          <ul className="divide-y divide-zinc-800 fcf-card">
            {ranked.filter((s) => !search || s.name.toLowerCase().includes(search)).slice(0, search ? 100 : 150).map((s) => (
              <StockLine key={s.sleeperId} s={s} q={q} window={window} />
            ))}
          </ul>
        </section>
      )}

      {tab === "watchlist" && (
        <WatchlistView
          stocks={board.stocks.map(({ sleeperId, gsisId, name, team, position, price, change7, change30, spark }) => ({ sleeperId, gsisId, name, team, position, price, change7, change30, spark }))}
          leagueQuery={q}
        />
      )}

      {tab === "portfolios" && (leagueId ? <Portfolios leagueId={leagueId} board={board} /> : <p className="text-zinc-400">Pick a league to see team portfolios.</p>)}
      {tab === "trades" && (leagueId ? <Trades leagueId={leagueId} profile={profile} q={q} /> : <p className="text-zinc-400">Pick a league to see its trades.</p>)}
    </div>
  );
}

async function Portfolios({ leagueId, board }: { leagueId: string; board: NonNullable<Awaited<ReturnType<typeof marketBoard>>> }) {
  const teams = await portfolios(leagueId, board);
  if (!teams) return null;
  const COLORS = { young: "#3987e5", prime: "#d95926", vet: "#199e70", picks: "#c98500" };
  return (
    <section className="space-y-2">
      <div className="flex flex-wrap gap-3 text-xs text-zinc-400">
        {Object.entries({ young: "≤24", prime: "25–28", vet: "29+", picks: "Picks" }).map(([k, l]) => (
          <span key={k} className="flex items-center gap-1"><span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: COLORS[k as keyof typeof COLORS] }} />{l}</span>
        ))}
      </div>
      <ul className="grid gap-3 md:grid-cols-2">
        {teams.map((t) => (
          <li key={t.rosterId} className="fcf-card p-3">
            <div className="flex items-center justify-between gap-2">
              <Link href={`/league/${leagueId}/team/${t.rosterId}`} className="truncate font-semibold hover:text-brand-400">{t.name}</Link>
              <OutlookBadge label={t.label} />
            </div>
            <div className="mt-1 flex flex-wrap items-baseline gap-x-4 text-sm">
              <span className="font-mono text-lg font-semibold">{t.total.toFixed(1)}</span>
              <span className="text-xs text-zinc-400">7d <ChangeText abs={t.change7} /></span>
              <span className="text-xs text-zinc-400">30d <ChangeText abs={t.change30} /></span>
            </div>
            <div className="mt-2 flex h-2.5 overflow-hidden rounded bg-zinc-800" role="img"
              aria-label={`Allocation: under 25 ${t.allocation.young.toFixed(0)}, 25-28 ${t.allocation.prime.toFixed(0)}, 29+ ${t.allocation.vet.toFixed(0)}, picks ${t.allocation.picks.toFixed(0)}`}>
              {(["young", "prime", "vet", "picks"] as const).map((k) => (
                <div key={k} style={{ width: `${(t.allocation[k] / Math.max(1, t.total)) * 100}%`, backgroundColor: COLORS[k] }} className="border-r-2 border-zinc-950 last:border-r-0" />
              ))}
            </div>
            <div className="mt-2 grid grid-cols-2 gap-2 text-xs text-zinc-400">
              {t.topGainer && <span>Top gainer: <span className="text-zinc-200">{t.topGainer.name}</span> <ChangeText abs={t.topGainer.stock?.change30?.abs} /></span>}
              {t.topLoser && t.topLoser !== t.topGainer && <span>Top loser: <span className="text-zinc-200">{t.topLoser.name}</span> <ChangeText abs={t.topLoser.stock?.change30?.abs} /></span>}
            </div>
          </li>
        ))}
      </ul>
      <p className="text-xs text-zinc-500">Portfolio = sum of player prices + pick values (÷100). Changes compare today&apos;s roster at each player&apos;s price 7 / 30 days ago.</p>
    </section>
  );
}

async function Trades({ leagueId, profile, q }: { leagueId: string; profile: string; q: string }) {
  const trades = await observedTrades(leagueId, profile);
  if (!trades.length) return <p className="text-zinc-400">No completed trades in this league yet.</p>;
  return (
    <section className="space-y-3">
      <p className="text-xs text-zinc-500">
        <span className="font-semibold text-zinc-300">Observed</span>: completed trades from Sleeper&apos;s transaction log.
        Prices beside each player are <span className="font-semibold text-zinc-300">our estimates</span> on the trade date and today (0–100).
      </p>
      {trades.map((t) => (
        <article key={t.id} className="fcf-card p-3">
          <div className="mb-2 text-xs text-zinc-500">Trade · {t.date}</div>
          <div className="grid gap-3 md:grid-cols-2">
            {t.sides.map((s) => (
              <div key={s.rosterId}>
                <div className="text-sm font-semibold">{s.team} received</div>
                <ul className="mt-1 space-y-1 text-sm">
                  {s.players.map((p) => (
                    <li key={p.sleeperId} className="flex items-center gap-2">
                      <PlayerAvatar sleeperId={p.sleeperId} gsisId={p.gsisId} name={p.name} team={p.team} size={22} />
                      <Link href={`/player/${p.sleeperId}${q}`} className="truncate hover:text-brand-400">{p.name}</Link>
                      <span className="ml-auto font-mono text-xs text-zinc-400">
                        {p.valueThen != null ? (p.valueThen / 100).toFixed(1) : "—"} → {p.valueNow != null ? (p.valueNow / 100).toFixed(1) : "—"}
                      </span>
                    </li>
                  ))}
                  {s.picks.map((p) => <li key={p.label + p.from} className="text-zinc-300">{p.label} pick <span className="text-xs text-zinc-500">(originally {p.from})</span></li>)}
                  {!s.players.length && !s.picks.length && <li className="text-zinc-500">—</li>}
                </ul>
              </div>
            ))}
          </div>
        </article>
      ))}
    </section>
  );
}
