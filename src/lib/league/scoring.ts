import type { SleeperLeague } from "@/lib/sleeper/types";

export type ScoringTypeName = "POINTS" | "H2H_CATEGORIES" | "ROTO";

const CATEGORY_KEY = /(_pct|pct$|^fgp$|^ftp$|^cat_)/i;

/**
 * Detect points vs category scoring.
 *
 * Verified: a points league exposes non-zero numeric weights in scoring_settings
 * and no scoring-type flag in settings. NOT yet verified against a real Sleeper
 * category league, so we check several plausible signals and fall back to POINTS.
 */
export function detectScoringType(
  league: Pick<SleeperLeague, "scoring_settings" | "settings">,
): ScoringTypeName {
  const s = league.settings ?? {};
  const explicit = String(s.scoring_type ?? s.scoring_mode ?? "").toLowerCase();
  if (explicit.includes("roto")) return "ROTO";
  if (explicit.includes("cat")) return "H2H_CATEGORIES";

  const scoring = league.scoring_settings ?? {};
  const keys = Object.keys(scoring);
  if (keys.some((k) => CATEGORY_KEY.test(k) && scoring[k] !== 0)) return "H2H_CATEGORIES";

  const nonZero = keys.filter((k) => scoring[k] !== 0);
  if (keys.length > 0 && nonZero.length === 0) return "H2H_CATEGORIES";
  return "POINTS";
}

const LABELS: Record<string, string> = {
  pass_yd: "Pass yd", pass_td: "Pass TD", pass_int: "INT", pass_2pt: "Pass 2pt", pass_att: "Pass att", pass_cmp: "Completion",
  pass_inc: "Incompletion", pass_sack: "Sacked", pass_fd: "Pass 1st down",
  rush_yd: "Rush yd", rush_td: "Rush TD", rush_2pt: "Rush 2pt", rush_att: "Carry", rush_fd: "Rush 1st down",
  rec: "Reception", rec_yd: "Rec yd", rec_td: "Rec TD", rec_2pt: "Rec 2pt", rec_fd: "Rec 1st down",
  bonus_rec_te: "TE reception bonus", bonus_rec_rb: "RB reception bonus", bonus_rec_wr: "WR reception bonus",
  fum: "Fumble", fum_lost: "Fumble lost", st_td: "Special teams TD",
};

/** Only offensive scoring matters to the model (kickers, defenses and IDP aren't modeled). */
const OFFENSE = /^(pass_|rush_|rec|bonus_|fum|st_td)/;

/** Human-readable summary of non-zero scoring weights. */
export function describeScoring(scoring: Record<string, number>): string[] {
  return Object.entries(scoring)
    .filter(([k, v]) => v !== 0 && OFFENSE.test(k) && !/^bonus_(def|fg|xp|tkl|sack|int)/.test(k))
    .map(([k, v]) => `${LABELS[k] ?? k} ${v > 0 ? "+" : ""}${v}`);
}
