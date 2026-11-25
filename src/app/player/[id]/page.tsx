import Link from "next/link";
import { notFound } from "next/navigation";
import { BarChart, LineBandChart } from "@/components/charts";
import { PlayerAvatar } from "@/components/PlayerAvatar";
import { PlayerHero } from "@/components/PlayerHero";
import { TeamLogo } from "@/components/TeamLogo";
import { getPlayerPage, type SeasonLine } from "@/lib/values/player";
import { resolveProfile } from "@/lib/values/queries";
import { teamChartColor } from "@/lib/teams";

const f1 = (n: number) => n.toFixed(1);
const pct = (n: number | null) => (n == null ? "—" : `${(n * 100).toFixed(1)}`);
const ratio = (a: number, b: number) => (b ? `${((a / b) * 100).toFixed(1)}` : "—");

function Card({ title, children, className = "" }: { title: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={`fcf-card p-4 ${className}`}>
      <h2 className="fcf-h2 fcf-h2-sm">{title}</h2>
      {children}
    </section>
  );
}

function Stat({ label, value, sub }: { label: string; value: React.ReactNode; sub?: React.ReactNode }) {
  return (
    <div>
      <div className="text-xs text-zinc-400">{label}</div>
      <div className="text-2xl font-semibold tabular-nums">{value}</div>
      {sub && <div className="text-xs text-zinc-500">{sub}</div>}
    </div>
  );
}

function StatsTable({ rows, per36 }: { rows: SeasonLine[]; per36: boolean }) {
  const norm = (v: number, s: SeasonLine) => (per36 ? (s.min ? (v / s.min) * 36 : 0) : s.gp ? v / s.gp : 0);
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm tabular-nums">
        <thead className="text-xs uppercase text-zinc-400">
          <tr className="text-right">
            <th className="py-1 text-left">Season</th><th className="text-left">Tm</th><th>GP</th><th>MIN</th>
            <th>PTS</th><th>REB</th><th>AST</th><th>STL</th><th>BLK</th><th>TOV</th><th>3PM</th>
            <th>FG%</th><th>FT%</th><th>TS%</th><th>USG%</th><th>FP/G</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((s) => (
            <tr key={s.season} className="border-t border-zinc-800/70 text-right">
              <td className="py-1 text-left">{s.season}</td>
              <td className="text-left text-zinc-300"><TeamLogo team={s.team} bare size={24} /></td>
              <td>{s.gp}</td>
              <td>{per36 ? "36.0" : f1(s.gp ? s.min / s.gp : 0)}</td>
              <td>{f1(norm(s.pts, s))}</td><td>{f1(norm(s.reb, s))}</td><td>{f1(norm(s.ast, s))}</td>
              <td>{f1(norm(s.stl, s))}</td><td>{f1(norm(s.blk, s))}</td><td>{f1(norm(s.tov, s))}</td>
              <td>{f1(norm(s.fg3m, s))}</td>
              <td>{ratio(s.fgm, s.fga)}</td><td>{ratio(s.ftm, s.fta)}</td>
              <td>{pct(s.tsPct)}</td><td>{pct(s.usgPct)}</td>
              <td className="font-semibold">{s.fpg == null ? "—" : per36 ? f1(s.gp && s.min ? (s.fpg * s.gp / s.min) * 36 : 0) : f1(s.fpg)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default async function PlayerPage({ params, searchParams }: PageProps<"/player/[id]">) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const league = typeof sp.league === "string" ? sp.league : undefined;
  const profile = await resolveProfile(league);
  const data = await getPlayerPage(id, profile);
  if (!data) notFound();
  const { player, snapshot, seasonLines, gameLog, history, comps, insights, rosteredBy } = data;
  // Charts wear the player's team color (gray for free agents).
  const teamColor = teamChartColor(player.team);
  const q = profile === "default" ? "" : `?league=${profile}`;

  const draft = player.draftYear
    ? player.draftRound
      ? `${player.draftYear} · Round ${player.draftRound}, #${player.draftPick}`
      : `${player.draftYear} · Undrafted`
    : "—";
  const fpgBySeason = [...seasonLines].reverse().filter((s) => s.fpg != null).map((s) => ({ label: s.season, value: s.fpg! }));
  const startYear = Number(data.currentSeason.slice(0, 4));
  const projData = snapshot
    ? snapshot.projection.mid.map((m, i) => ({
        label: `Y${i + 1} ${String(startYear + i).slice(-2)}-${String(startYear + i + 1).slice(-2)}`,
        mid: m, low: snapshot.projection.low[i], high: snapshot.projection.high[i],
      }))
    : [];

  return (
    <div className="space-y-5">
      {/* Bio: team-branded header */}
      <div className="space-y-2">
        <Link href={`/rankings${q}`} className="text-sm text-zinc-400 hover:text-orange-400">← Rankings</Link>
        <PlayerHero
          sleeperId={player.sleeperId}
          nbaId={player.nbaId}
          firstName={player.firstName}
          lastName={player.lastName}
          fullName={player.fullName}
          team={player.team}
          positions={player.fantasyPositions}
          primaryPosition={snapshot?.position ?? player.primaryPosition ?? player.position}
          jerseyNumber={player.jerseyNumber}
          birthDate={player.birthDate}
          heightIn={player.heightIn}
          weightLb={player.weightLb}
          yearsExp={player.yearsExp}
          injuryStatus={player.injuryStatus}
          isRookie={player.isRookie}
          draft={draft}
          owner={(rosteredBy.find((r) => r.leagueId === profile) ?? rosteredBy[0]) ?? null}
          leagueId={profile === "default" ? null : profile}
        />
        {rosteredBy.length > 1 && (
          <p className="text-xs text-zinc-500">
            Also rostered in: {rosteredBy.filter((r) => r.leagueId !== profile).map((r) => `${r.leagueName} (${r.teamName})`).join(", ")}
          </p>
        )}
      </div>

      {/* Value */}
      {snapshot ? (
        <div className="grid grid-cols-2 gap-4 fcf-card p-4 sm:grid-cols-5">
          <Stat label="Dynasty value" value={snapshot.dynastyValue.toLocaleString()} sub={`Tier ${snapshot.tier}`} />
          <Stat label="Overall rank" value={`#${snapshot.overallRank}`} sub="5-year" />
          <Stat
            label="Positional rank"
            value={`${snapshot.position}${snapshot.posRank}`}
            sub={`Primary position · redraft ${snapshot.position}${snapshot.redraftPosRank}`}
          />
          <Stat label="Redraft value" value={snapshot.redraftValue.toLocaleString()} sub={`#${snapshot.redraftRank} this season · tier ${snapshot.redraftTier}`} />
          {snapshot.details.lockIn ? (
            <Stat
              label="Lock-In weekly score"
              value={f1(snapshot.projection.mid[0])}
              sub={`${f1(snapshot.projection.mid[0] / snapshot.details.lockIn.multiplier)} avg game × ${snapshot.details.lockIn.multiplier.toFixed(2)} best-game boost · plays in ${Math.round(snapshot.details.lockIn.weeklyAvailability * 100)}% of weeks`}
            />
          ) : (
            <Stat
              label="Projected FP/G"
              value={f1(snapshot.projection.mid[0])}
              sub={`${f1(snapshot.projection.mpg[0])} min × ${f1(snapshot.projection.rate36[0])} FP/36 · plays ${Math.round(snapshot.projection.availability[0] * 100)}% of games`}
            />
          )}
          {snapshot.details.lockIn && (
            <p className="col-span-2 text-xs text-zinc-400 sm:col-span-5">
              <span className="font-semibold text-orange-300">Lock-In league:</span> only one game a week counts, so his value uses the expected score of
              his best lockable game ({snapshot.details.lockIn.multiplier >= 1.32 ? "a boom-or-bust scorer, which helps in Lock-In" : snapshot.details.lockIn.multiplier <= 1.22 ? "a steady scorer, so he gains less from picking his best game" : "a typical game-to-game spread"}; based on {snapshot.details.lockIn.games} recent games).
            </p>
          )}
        </div>
      ) : (
        <p className="fcf-card p-4 text-sm text-zinc-400">
          Not in the top 450 for this scoring, so there is no dynasty value.
        </p>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Fantasy points per game by season">
          <BarChart data={fpgBySeason} color={teamColor} label="Fantasy points per game by season" />
        </Card>
        <Card title="5-year projection (FP/G, with low–high range)">
          {projData.length ? <LineBandChart data={projData} color={teamColor} label="Five-year fantasy points per game projection" /> : <p className="text-sm text-zinc-500">No projection.</p>}
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Role & depth chart">
          {snapshot ? (
            <div className="space-y-2 text-sm">
              <p>
                <span className="text-zinc-400">Minutes now:</span> {f1(snapshot.details.role.mpgNow)}
                {snapshot.details.role.gamesPlayed != null && (
                  <span className="text-zinc-400"> · started {snapshot.details.role.gamesStarted ?? 0} of {snapshot.details.role.gamesPlayed} games</span>
                )}
              </p>
              <p>
                <span className="text-zinc-400">Projected minutes Y1–Y5:</span>{" "}
                <span className="font-mono">{snapshot.projection.mpg.map((m) => m.toFixed(0)).join(" → ")}</span>
              </p>
              {data.depthChart.length > 0 && (
                <div>
                  <div className="text-zinc-400">{player.team} depth chart at {player.depthChartPosition}:</div>
                  <ol className="mt-1 space-y-0.5">
                    {data.depthChart.map((d) => (
                      <li key={d.sleeperId} className={`flex items-center gap-2 ${d.sleeperId === player.sleeperId ? "font-semibold text-orange-300" : ""}`}>
                        <span className="w-4 text-right">{d.depthChartOrder ?? "–"}.</span>
                        <PlayerAvatar sleeperId={d.sleeperId} nbaId={d.nbaId} name={d.fullName} team={player.team} size={20} />
                        <Link href={`/player/${d.sleeperId}${q}`} className="hover:underline">{d.fullName}</Link>
                        {d.injuryStatus && <span className="ml-1 text-xs text-red-400">{d.injuryStatus}</span>}
                      </li>
                    ))}
                  </ol>
                </div>
              )}
              {snapshot.details.role.blockers.length > 0 && (
                <p className="text-amber-300">Logjam: {snapshot.details.role.blockers.join(", ")}</p>
              )}
            </div>
          ) : (
            <p className="text-sm text-zinc-500">No role data.</p>
          )}
        </Card>
        <Card title="Historical comps (size, athleticism, play style at the same age)">
          {snapshot && snapshot.details.comps.length ? (
            <>
              <ul className="divide-y divide-zinc-800/70 text-sm">
                {snapshot.details.comps.map((c) => (
                  <li key={`${c.nbaId}-${c.season}`} className="flex items-center justify-between py-1.5">
                    <span className="flex items-center gap-2">
                      <PlayerAvatar nbaId={c.nbaId} name={c.name} size={24} />
                      {c.name}
                    </span>
                    <span className="font-mono text-xs text-zinc-400">{c.season} · age {c.age}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-xs text-zinc-500">
                {snapshot.details.compSource === "rookie"
                  ? "Matched on draft slot, age, height, weight and wingspan against past rookies."
                  : "Matched on per-36 production, usage, efficiency, minutes, size and draft slot."}{" "}
                How these players developed drives the Y2–Y5 projection ({snapshot.details.effectiveComps} effective comps).
              </p>
            </>
          ) : (
            <p className="text-sm text-zinc-500">Not enough comparable players; projection uses the age curve.</p>
          )}
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Strengths">
          <ul className="space-y-1.5 text-sm">
            {insights.strengths.map((s) => <li key={s} className="flex gap-2"><span className="text-emerald-400">+</span>{s}</li>)}
            {!insights.strengths.length && <li className="text-zinc-500">None stand out.</li>}
          </ul>
        </Card>
        <Card title="Risks">
          <ul className="space-y-1.5 text-sm">
            {insights.risks.map((s) => <li key={s} className="flex gap-2"><span className="text-red-400">!</span>{s}</li>)}
            {!insights.risks.length && <li className="text-zinc-500">None stand out.</li>}
          </ul>
        </Card>
      </div>

      <Card title="Per game">
        <StatsTable rows={seasonLines} per36={false} />
      </Card>
      <Card title="Per 36 minutes">
        <StatsTable rows={seasonLines} per36 />
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Dynasty stock price history (0–100)">
          {history.length >= 2 ? (
            <>
              <LineBandChart data={history.map((h) => ({ label: h.date.slice(5), mid: h.value / 100 }))} showBand={false} color={teamColor}
                format="fixed1" label="Dynasty value history, 0 to 100" />
              <p className="mt-1 text-xs text-zinc-500">
                Overall rank #{history[0].rank} → #{history[history.length - 1].rank}.
                {history.some((h) => h.reconstructed) &&
                  ` Days through ${history.filter((h) => h.reconstructed).at(-1)!.date} were reconstructed from box scores (no injury or depth-chart history). Model estimates, not market prices.`}{" "}
                <Link href={`/market${q}`} className="text-orange-400 hover:underline">Stock market →</Link>
              </p>
            </>
          ) : (
            <p className="text-sm text-zinc-400">
              {history.length === 1 ? `Ranked #${history[0].rank} on ${history[0].date}. ` : ""}
              History builds up as the daily job saves a snapshot each day.
            </p>
          )}
        </Card>
        <Card title="Similar current players (age & production)">
          <ul className="divide-y divide-zinc-800/70 text-sm">
            {comps.map((c) => (
              <li key={c.sleeperId} className="flex items-center justify-between py-1.5">
                <span className="flex items-center gap-2">
                  <PlayerAvatar sleeperId={c.sleeperId} name={c.name} team={c.team} size={24} />
                  <Link href={`/player/${c.sleeperId}${q}`} className="hover:text-orange-400">{c.name}</Link>
                </span>
                <span className="font-mono text-xs text-zinc-400">
                  age {c.age ?? "—"} · {f1(c.baselineFpg)} FP/G · {c.value.toLocaleString()}
                </span>
              </li>
            ))}
            {!comps.length && <li className="text-zinc-500">No comparables.</li>}
          </ul>
        </Card>
      </div>

      <Card title={`${data.currentSeason} game log`}>
        {gameLog.length ? (
          <div className="max-h-96 overflow-auto">
            <table className="w-full text-sm tabular-nums">
              <thead className="sticky top-0 bg-zinc-900 text-xs uppercase text-zinc-400">
                <tr className="text-right">
                  <th className="py-1 text-left">Date</th><th className="text-left">Matchup</th><th className="text-left">W/L</th>
                  <th>MIN</th><th>PTS</th><th>REB</th><th>AST</th><th>STL</th><th>BLK</th><th>TOV</th><th>3PM</th><th>FG</th><th>FT</th><th>FP</th>
                </tr>
              </thead>
              <tbody>
                {gameLog.map((g) => (
                  <tr key={g.gameId} className="border-t border-zinc-800/70 text-right">
                    <td className="py-1 text-left">{g.gameDate.toISOString().slice(5, 10)}</td>
                    <td className="text-left text-zinc-400">{g.matchup}</td>
                    <td className="text-left">{g.wl ?? ""}</td>
                    <td>{Math.round(g.min)}</td><td>{g.pts}</td><td>{g.reb}</td><td>{g.ast}</td><td>{g.stl}</td>
                    <td>{g.blk}</td><td>{g.tov}</td><td>{g.fg3m}</td><td>{g.fgm}-{g.fga}</td><td>{g.ftm}-{g.fta}</td>
                    <td className="font-semibold">{f1(g.fp)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-sm text-zinc-500">No games this season.</p>
        )}
      </Card>
      <p className="text-xs text-zinc-500">
        Fantasy points use {profile === "default" ? "default points scoring" : "your league's scoring"}.
      </p>
    </div>
  );
}
