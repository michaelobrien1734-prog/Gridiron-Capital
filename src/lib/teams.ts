/** NFL team reference data: names and brand colors (logos come from Sleeper's CDN). */

interface TeamInfo {
  name: string; // nickname, e.g. "Chiefs"
  /** Background color for the player header (team primary, darkened where the primary is too light for white text). */
  color: string;
}

const TEAMS: Record<string, TeamInfo> = {
  ARI: { name: "Cardinals", color: "#97233F" },
  ATL: { name: "Falcons", color: "#A71930" },
  BAL: { name: "Ravens", color: "#241773" },
  BUF: { name: "Bills", color: "#00338D" },
  CAR: { name: "Panthers", color: "#0B4F84" },
  CHI: { name: "Bears", color: "#0B162A" },
  CIN: { name: "Bengals", color: "#C94A0C" },
  CLE: { name: "Browns", color: "#311D00" },
  DAL: { name: "Cowboys", color: "#041E42" },
  DEN: { name: "Broncos", color: "#C24A12" },
  DET: { name: "Lions", color: "#0069A3" },
  GB: { name: "Packers", color: "#203731" },
  HOU: { name: "Texans", color: "#03202F" },
  IND: { name: "Colts", color: "#002C5F" },
  JAX: { name: "Jaguars", color: "#006778" },
  KC: { name: "Chiefs", color: "#C8102E" },
  LAC: { name: "Chargers", color: "#0072B8" },
  LAR: { name: "Rams", color: "#003594" },
  LV: { name: "Raiders", color: "#1F1F22" }, // silver/black: black keeps white text readable
  MIA: { name: "Dolphins", color: "#00798A" },
  MIN: { name: "Vikings", color: "#4F2683" },
  NE: { name: "Patriots", color: "#002244" },
  NO: { name: "Saints", color: "#1F1F22" }, // black: the gold logo stands out
  NYG: { name: "Giants", color: "#0B2265" },
  NYJ: { name: "Jets", color: "#125740" },
  PHI: { name: "Eagles", color: "#004C54" },
  PIT: { name: "Steelers", color: "#1F1F22" }, // black: the gold is too light for white text
  SEA: { name: "Seahawks", color: "#002244" },
  SF: { name: "49ers", color: "#AA0000" },
  TB: { name: "Buccaneers", color: "#A71930" },
  TEN: { name: "Titans", color: "#0C2340" },
  WAS: { name: "Commanders", color: "#5A1414" },
};
const ALIASES: Record<string, string> = { JAC: "JAX", LA: "LAR", OAK: "LV", SD: "LAC", STL: "LAR", WSH: "WAS" };

export const NFL_TEAMS = Object.keys(TEAMS);

export function teamInfo(team: string | null | undefined): (TeamInfo & { abbr: string }) | null {
  if (!team) return null;
  const abbr = ALIASES[team.toUpperCase()] ?? team.toUpperCase();
  const t = TEAMS[abbr];
  return t ? { ...t, abbr } : null;
}

/** Team logo (PNG, Sleeper's CDN) for a team abbreviation, or null. */
export function teamLogoUrl(team: string | null | undefined): string | null {
  const t = teamInfo(team);
  return t ? `https://sleepercdn.com/images/team_logos/nfl/${t.abbr.toLowerCase()}.png` : null;
}

/**
 * Bright, chart-safe version of each team's signature color (visible as a line/bar on the dark
 * #09090b chart surface). Free agents and unknown teams get neutral gray.
 */
const CHART_COLORS: Record<string, string> = {
  ARI: "#E0485F", ATL: "#E8474C", BAL: "#9B7FE0", BUF: "#3A7FE0", CAR: "#1FA9E1", CHI: "#F2783A",
  CIN: "#FB6A22", CLE: "#FF7A33", DAL: "#9AA8C0", DEN: "#FB6A22", DET: "#2F9BE8", GB: "#FFC72C",
  HOU: "#E8364F", IND: "#4A8EDB", JAX: "#2FB5C4", KC: "#E8364F", LAC: "#3AAEF0", LAR: "#FFD23F",
  LV: "#C4CED4", MIA: "#2FC4C4", MIN: "#9B6FD6", NE: "#E8475C", NO: "#D3BC8D", NYG: "#4A6FE0",
  NYJ: "#2FA862", PHI: "#2FA0A8", PIT: "#FFC72C", SEA: "#69BE28", SF: "#E8364F", TB: "#E8474C",
  TEN: "#4B92DB", WAS: "#FFB612",
};
export const FREE_AGENT_CHART_COLOR = "#A1A1AA";

export function teamChartColor(team: string | null | undefined): string {
  const t = teamInfo(team);
  return (t && CHART_COLORS[t.abbr]) ?? FREE_AGENT_CHART_COLOR;
}
