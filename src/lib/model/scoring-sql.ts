/**
 * Turn a Sleeper NFL scoring_settings map into a SQL expression that computes one game's fantasy
 * points from a "PlayerGameLog" row (aliased as g), plus the same math in JS for a stat line.
 * Kicker, team defense and IDP keys are ignored (the model covers QB / RB / WR / TE).
 */

/** The stat line fields used for scoring (the PlayerGameLog columns). */
export interface StatLine {
  position?: string | null;
  passAtt: number; passCmp: number; passYds: number; passTd: number; passInt: number; pass2pt: number;
  sacks: number; passFd: number;
  rushAtt: number; rushYds: number; rushTd: number; rush2pt: number; rushFd: number; rush40: number;
  targets: number; rec: number; recYds: number; recTd: number; rec2pt: number; recFd: number; rec40: number;
  fum: number; fumLost: number; stTd: number;
}

type Expr = { sql: string; js: (l: StatLine) => number };
const col = (c: keyof StatLine): Expr => ({ sql: `g."${c}"`, js: (l) => Number(l[c] ?? 0) });

/** Sleeper scoring key -> per-game stat. */
const STATS: Record<string, Expr> = {
  pass_yd: col("passYds"),
  pass_td: col("passTd"),
  pass_int: col("passInt"),
  pass_2pt: col("pass2pt"),
  pass_att: col("passAtt"),
  pass_cmp: col("passCmp"),
  pass_inc: { sql: `(g."passAtt" - g."passCmp")`, js: (l) => l.passAtt - l.passCmp },
  pass_sack: col("sacks"),
  pass_fd: col("passFd"),
  rush_yd: col("rushYds"),
  rush_td: col("rushTd"),
  rush_2pt: col("rush2pt"),
  rush_att: col("rushAtt"),
  rush_fd: col("rushFd"),
  rush_40p: col("rush40"),
  rec: col("rec"),
  rec_yd: col("recYds"),
  rec_td: col("recTd"),
  rec_2pt: col("rec2pt"),
  rec_fd: col("recFd"),
  rec_40p: col("rec40"),
  fum: col("fum"),
  fum_lost: col("fumLost"),
  st_td: col("stTd"),
};

/** Per-position bonuses on a stat (TE premium etc.). */
const POSITION_BONUS: Record<string, { stat: keyof StatLine; position: string }> = {
  bonus_rec_te: { stat: "rec", position: "TE" },
  bonus_rec_rb: { stat: "rec", position: "RB" },
  bonus_rec_wr: { stat: "rec", position: "WR" },
  bonus_fd_qb: { stat: "passFd", position: "QB" },
};

/** Threshold bonuses: bonus_<stat>_<n> pays once when the game total reaches n. */
const THRESHOLD: Record<string, Expr> = {
  pass_yd: col("passYds"),
  rush_yd: col("rushYds"),
  rec_yd: col("recYds"),
  rush_rec_yd: { sql: `(g."rushYds" + g."recYds")`, js: (l) => l.rushYds + l.recYds },
  pass_cmp: col("passCmp"),
  rush_att: col("rushAtt"),
  rec: col("rec"),
};
const THRESHOLD_KEY = /^bonus_(pass_yd|rush_yd|rec_yd|rush_rec_yd|pass_cmp|rush_att|rec)_(\d+)p?$/;

/** Sleeper keys for kickers, team defense and IDP: not part of this model. */
const OUT_OF_SCOPE = /^(fg|xp|pts_allow|yds_allow|def_|idp_|blk_kick|sack$|int$|ff$|fum_rec$|safe$|kr_|pr_|tkl|qb_hit|pass_def)/;

function terms(scoring: Record<string, number>) {
  const out: { sql: string; js: (l: StatLine) => number }[] = [];
  const ignored: string[] = [];
  for (const [key, raw] of Object.entries(scoring)) {
    const w = Number(raw);
    if (!w || !Number.isFinite(w)) continue;
    const stat = STATS[key];
    if (stat) {
      out.push({ sql: `(${stat.sql})::float8 * ${w}`, js: (l) => stat.js(l) * w });
      continue;
    }
    const pb = POSITION_BONUS[key];
    if (pb) {
      const e = col(pb.stat);
      out.push({
        sql: `(CASE WHEN g.position = '${pb.position}' THEN (${e.sql})::float8 * ${w} ELSE 0 END)`,
        js: (l) => (l.position === pb.position ? e.js(l) * w : 0),
      });
      continue;
    }
    const th = THRESHOLD_KEY.exec(key);
    if (th) {
      const e = THRESHOLD[th[1]];
      const n = Number(th[2]);
      out.push({ sql: `(CASE WHEN ${e.sql} >= ${n} THEN ${w} ELSE 0 END)`, js: (l) => (e.js(l) >= n ? w : 0) });
      continue;
    }
    if (!OUT_OF_SCOPE.test(key)) ignored.push(key);
  }
  return { out, ignored };
}

export function fantasyPointsSql(scoring: Record<string, number>): { sql: string; ignored: string[] } {
  const { out, ignored } = terms(scoring);
  return { sql: out.length ? out.map((t) => t.sql).join(" + ") : "0", ignored };
}

/** Same scoring applied to a stat line in JS (season totals, per-game displays, tests). */
export function fantasyPoints(line: StatLine, scoring: Record<string, number>): number {
  return terms(scoring).out.reduce((s, t) => s + t.js(line), 0);
}

/** Season totals carry no per-game bonuses; fill the per-game-only fields with 0 to score them. */
export function seasonLine(s: Partial<StatLine> & { position?: string | null }): StatLine {
  return {
    position: s.position ?? null,
    passAtt: s.passAtt ?? 0, passCmp: s.passCmp ?? 0, passYds: s.passYds ?? 0, passTd: s.passTd ?? 0, passInt: s.passInt ?? 0,
    pass2pt: s.pass2pt ?? 0, sacks: s.sacks ?? 0, passFd: s.passFd ?? 0, rushAtt: s.rushAtt ?? 0, rushYds: s.rushYds ?? 0,
    rushTd: s.rushTd ?? 0, rush2pt: s.rush2pt ?? 0, rushFd: s.rushFd ?? 0, rush40: s.rush40 ?? 0, targets: s.targets ?? 0,
    rec: s.rec ?? 0, recYds: s.recYds ?? 0, recTd: s.recTd ?? 0, rec2pt: s.rec2pt ?? 0, recFd: s.recFd ?? 0, rec40: s.rec40 ?? 0,
    fum: s.fum ?? 0, fumLost: s.fumLost ?? 0, stTd: s.stTd ?? 0,
  };
}
