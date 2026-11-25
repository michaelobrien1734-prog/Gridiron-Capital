/**
 * DEMO MODE ONLY. A clearly fake, deterministic 3-season league ("Demo Manager 1-8") used to
 * preview the Hall of Fame and rivalry features when a league has no completed seasons yet.
 * Never mixed with real league data.
 */
import { mulberry32 } from "@/lib/sim/season";
import type { BracketRow, MatchupRow, RosterInfo, SeasonInfo } from "./games";

export function demoHistory() {
  const rand = mulberry32(2026);
  const teams = 8;
  const skill = Array.from({ length: teams }, (_, i) => 560 + 12 * ((i * 37) % 9) - 20 * (i % 3));
  const seasons: SeasonInfo[] = [];
  const rosters: RosterInfo[] = [];
  const matchups: MatchupRow[] = [];
  const brackets: BracketRow[] = [];
  const score = (rid: number) => Math.max(300, skill[rid - 1] + (rand() - 0.5) * 220);

  for (const [si, season] of ["2023", "2024", "2025"].entries()) {
    const id = `demo-${season}`;
    const regWeeks = 14;
    const rec = new Map(Array.from({ length: teams }, (_, i) => [i + 1, { w: 0, l: 0, pf: 0 }]));
    for (let week = 1; week <= regWeeks; week++) {
      // circle-method round robin
      const order = [1, ...Array.from({ length: teams - 1 }, (_, i) => ((i + week) % (teams - 1)) + 2)];
      for (let k = 0; k < teams / 2; k++) {
        const a = order[k];
        const b = order[teams - 1 - k];
        const pa = score(a);
        const pb = score(b);
        matchups.push({ seasonId: id, week, rosterId: a, matchupId: k + 1, points: Math.round(pa * 10) / 10 });
        matchups.push({ seasonId: id, week, rosterId: b, matchupId: k + 1, points: Math.round(pb * 10) / 10 });
        const ra = rec.get(a)!;
        const rb = rec.get(b)!;
        ra.pf += pa;
        rb.pf += pb;
        if (pa > pb) { ra.w++; rb.l++; } else { rb.w++; ra.l++; }
      }
    }
    const seedOrder = [...rec.entries()].sort((x, y) => y[1].w - x[1].w || y[1].pf - x[1].pf).map(([r]) => r);
    // playoffs: top 4, semis week 15, final + 3rd place week 16
    const semis = [[seedOrder[0], seedOrder[3]], [seedOrder[1], seedOrder[2]]];
    const semiWinners: number[] = [];
    const semiLosers: number[] = [];
    semis.forEach(([a, b], k) => {
      const pa = score(a);
      const pb = score(b);
      matchups.push({ seasonId: id, week: 15, rosterId: a, matchupId: k + 1, points: Math.round(pa * 10) / 10 });
      matchups.push({ seasonId: id, week: 15, rosterId: b, matchupId: k + 1, points: Math.round(pb * 10) / 10 });
      const [w, l] = pa > pb ? [a, b] : [b, a];
      semiWinners.push(w);
      semiLosers.push(l);
      brackets.push({ seasonId: id, bracket: "winners", round: 1, t1: a, t2: b, winner: w, loser: l, place: null });
    });
    const finalPts = semiWinners.map(score);
    const [champ, runner] = finalPts[0] > finalPts[1] ? semiWinners : [semiWinners[1], semiWinners[0]];
    semiWinners.forEach((r, k) => matchups.push({ seasonId: id, week: 16, rosterId: r, matchupId: 1, points: Math.round(finalPts[k] * 10) / 10 }));
    brackets.push({ seasonId: id, bracket: "winners", round: 2, t1: semiWinners[0], t2: semiWinners[1], winner: champ, loser: runner, place: 1 });
    brackets.push({ seasonId: id, bracket: "winners", round: 2, t1: semiLosers[0], t2: semiLosers[1], winner: semiLosers[0], loser: semiLosers[1], place: 3 });

    seasons.push({ id, season, status: "complete", playoffWeekStart: 15, lastScoredWeek: 16, championRosterId: champ, runnerUpRosterId: runner });
    for (const [rid, r] of rec) {
      rosters.push({
        seasonId: id, rosterId: rid, ownerId: `demo-${rid}`, ownerName: `Demo Manager ${rid}`,
        teamName: `Demo Team ${rid}`, wins: r.w, losses: r.l, ties: 0, fpts: Math.round(r.pf * 10) / 10,
      });
    }
    void si;
  }
  return { seasons, rosters, matchups, brackets };
}
