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
const f0 = (n: number) => Math.round(n).toLocaleString();
const pctOf = (n: number | null) => (n == null ? "—" : `${Math.round(n * 100)}%`);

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

/** Which stat groups matter for a position (a WR's passing line is noise). */
function groupsFor(position: string | null, rows: SeasonLine[]) {
  const any = (f: (s: SeasonLine) => boolean) => rows.some(f);
  return {
    pass: position === "QB" || any((s) => s.passAtt >= 10),
    rush: position !== "TE" || any((s) => s.rushAtt >= 5),
    rec: position !== "QB" || any((s) => s.targets >= 5),
  };
}

function StatsTable({ rows, perGame, position }: { rows: SeasonLine[]; perGame: boolean; position: string | null }) {
  const g = groupsFor(position, rows);
  const n = (v: number, s: SeasonLine) => (perGame ? (s.gp ? f1(v / s.gp) : "—") : f0(v));
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm tabular-nums">
        <thead className="text-xs uppercase text-zinc-400">
          <tr className="text-right">
            <th className="py-1 text-left">Season</th><th className="text-left">Tm</th><th>GP</th><th title="Share of offensive snaps">Snap%</th>
            {g.pass && <><th>Cmp</th><th>Att</th><th>Pass Yds</th><th>Pass TD</th><th>INT</th></>}
            {g.rush && <><th>Car</th><th>Rush Yds</th><th>Rush TD</th></>}
            {g.rec && <><th>Tgt</th><th>Rec</th><th>Rec Yds</th><th>Rec TD</th><th title="Share of team targets">Tgt%</th></>}
            <th>FL</th><th>FP/G</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((s) => (
            <tr key={s.season} className="border-t border-zinc-800/70 text-right">
              <td className="py-1 text-left">{s.season}</td>
              <td className="text-left text-zinc-300"><TeamLogo team={s.team} bare size={24} /></td>
              <td>{s.gp}</td>
              <td>{pctOf(s.snapPct)}</td>
              {g.pass && <><td>{n(s.passCmp, s)}</td><td>{n(s.passAtt, s)}</td><td>{n(s.passYds, s)}</td><td>{n(s.passTd, s)}</td><td>{n(s.passInt, s)}</td></>}
              {g.rush && <><td>{n(s.rushAtt, s)}</td><td>{n(s.rushYds, s)}</td><td>{n(s.rushTd, s)}</td></>}
              {g.rec && <><td>{n(s.targets, s)}</td><td>{n(s.rec, s)}</td><td>{n(s.recYds, s)}</td><td>{n(s.recTd, s)}</td><td>{pctOf(s.targetShare)}</td></>}
              <td>{n(s.fumLost, s)}</td>
              <td className="font-semibold">{s.fpg == null ? "—" : f1(s.fpg)}</td>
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
  const profile = await resolveProfile(league, typeof sp.format === "string" ? sp.format : null);
  const data = await getPlayerPage(id, profile);
  if (!data) notFound();
  const { player, snapshot, seasonLines, gameLog, history, comps, insights, rosteredBy } = data;
  // Charts wear the player's team color (gray for free agents).
  const teamColor = teamChartColor(player.team);
  const q = profile === "default" ? "" : profile === "default-sf" ? "?format=sf" : `?league=${profile}`;

  const draft = player.draftYear
    ? player.draftRound
      ? `${player.draftYear} · Round ${player.draftRound}, #${player.draftPick}`
      : `${player.draftYear} · Undrafted`
    : "—";
  const fpgBySeason = [...seasonLines].reverse().filter((s) => s.fpg != null).map((s) => ({ label: s.season, value: s.fpg! }));
  const startYear = Number(data.currentSeason.slice(0, 4));
  const projData = snapshot
    ? snapshot.projection.mid.map((m, i) => ({
        label: `Y${i + 1} ${startYear + i}`,
        mid: m, low: snapshot.projection.low[i], high: snapshot.projection.high[i],
      }))
    : [];

  return (
    <div className="space-y-5">
      {/* Bio: team-branded header */}
      <div className="space-y-2">
        <Link href={`/rankings${q}`} className="text-sm text-zinc-400 hover:text-brand-400">← Rankings</Link>
        <PlayerHero
          sleeperId={player.sleeperId}
          gsisId={player.gsisId}
          firstName={player.firstName}
          lastName={player.lastName}
          fullName={player.fullName}
          team={player.team}
          positions={player.fantasyPositions}
          primaryPosition={snapshot?.position ?? player.position}
          jerseyNumber={player.jerseyNumber}
          birthDate={player.birthDate}
          heightIn={player.heightIn}
          weightLb={player.weightLb}
          yearsExp={player.yearsExp}
          injuryStatus={player.injuryStatus}
          isRookie={player.isRookie}
          draft={draft}
          owner={(rosteredBy.find((r) => r.leagueId === profile) ?? rosteredBy[0]) ?? null}
          leagueId={profile.startsWith("default") ? null : profile}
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
          <Stat
            label="Projected FP/G"
            value={f1(snapshot.projection.mid[0])}
            sub={`${f1(snapshot.projection.snap[0])}% of snaps × ${f1(snapshot.projection.rate100[0])} FP per full game · plays ${Math.round(snapshot.projection.availability[0] * 100)}% of games`}
          />
          {snapshot.details.replacementFpg != null && (
            <p className="col-span-2 text-xs text-zinc-400 sm:col-span-5">
              Value is measured over a replacement-level {snapshot.position} in this format ({f1(snapshot.details.replacementFpg)} FP/G).
            </p>
          )}
        </div>
      ) : (
        <p className="fcf-card p-4 text-sm text-zinc-400">
          No dynasty value for this player under this scoring (the model covers QB, RB, WR and TE with a recent NFL sample or rookie draft capital).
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
                <span className="text-zinc-400">Snap share now:</span> {f1(snapshot.details.role.snapNow)}%
                {snapshot.details.role.gamesPlayed != null && (
                  <span className="text-zinc-400"> · {snapshot.details.role.gamesPlayed} games this season</span>
                )}
              </p>
              <p>
                <span className="text-zinc-400">Projected snap share Y1–Y5:</span>{" "}
                <span className="font-mono">{snapshot.projection.snap.map((m) => `${m.toFixed(0)}%`).join(" → ")}</span>
              </p>
              {data.depthChart.length > 0 && (
                <div>
                  <div className="text-zinc-400">{player.team} depth chart at {player.depthChartPosition}:</div>
                  <ol className="mt-1 space-y-0.5">
                    {data.depthChart.map((d) => (
                      <li key={d.sleeperId} className={`flex items-center gap-2 ${d.sleeperId === player.sleeperId ? "font-semibold text-brand-300" : ""}`}>
                        <span className="w-4 text-right">{d.depthChartOrder ?? "–"}.</span>
                        <PlayerAvatar sleeperId={d.sleeperId} name={d.fullName} team={player.team} size={20} />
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
        <Card title="Historical comps (same position, age, size, speed and role)">
          {snapshot && snapshot.details.comps.length ? (
            <>
              <ul className="divide-y divide-zinc-800/70 text-sm">
                {snapshot.details.comps.map((c) => (
                  <li key={`${c.gsisId}-${c.season}`} className="flex items-center justify-between py-1.5">
                    <span className="flex items-center gap-2">
                      <PlayerAvatar name={c.name} size={24} />
                      {c.name}
                    </span>
                    <span className="font-mono text-xs text-zinc-400">{c.season} · age {c.age}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-xs text-zinc-500">
                {snapshot.details.compSource === "rookie"
                  ? "Matched on draft slot, age, height, weight and 40 time against past rookies at his position."
                  : "Matched on per-snap production, snap share, volume, efficiency, target share, size, speed and draft slot."}{" "}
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
        <StatsTable rows={seasonLines} perGame position={snapshot?.position ?? player.position} />
      </Card>
      <Card title="Season totals">
        <StatsTable rows={seasonLines} perGame={false} position={snapshot?.position ?? player.position} />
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
                <Link href={`/market${q}`} className="text-brand-400 hover:underline">Stock market →</Link>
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
                  <Link href={`/player/${c.sleeperId}${q}`} className="hover:text-brand-400">{c.name}</Link>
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
                  <th className="py-1 text-left">Wk</th><th className="text-left">Opp</th><th className="text-left">Result</th>
                  <th>Snap%</th><th>Pass</th><th>Rush</th><th>Rec</th><th>TD</th><th>FP</th>
                </tr>
              </thead>
              <tbody>
                {gameLog.map((g) => (
                  <tr key={g.gameId} className="border-t border-zinc-800/70 text-right">
                    <td className="py-1 text-left">{g.week}</td>
                    <td className="text-left text-zinc-400">{g.matchup}</td>
                    <td className="text-left">{g.result}</td>
                    <td>{pctOf(g.snapPct)}</td>
                    <td className="text-zinc-300">{g.passAtt ? `${g.passCmp}/${g.passAtt}, ${g.passYds} yds${g.passInt ? `, ${g.passInt} INT` : ""}` : "—"}</td>
                    <td className="text-zinc-300">{g.rushAtt ? `${g.rushAtt}-${g.rushYds}` : "—"}</td>
                    <td className="text-zinc-300">{g.targets ? `${g.rec}/${g.targets}, ${g.recYds}` : "—"}</td>
                    <td>{g.passTd + g.rushTd + g.recTd + g.stTd || ""}</td>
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
        Fantasy points use {profile.startsWith("default") ? "default full-PPR scoring" : "your league's scoring"}.
      </p>
    </div>
  );
}
