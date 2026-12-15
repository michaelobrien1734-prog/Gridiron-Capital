/**
 * The Gridiron Capital model configuration: the single source of truth for every model
 * weight and constant. /admin stores overrides in the database that are layered over these
 * defaults; nothing else should hard-code these numbers.
 *
 * Units: "snap" = share of the team's offensive snaps in a game, in percent (0-100).
 * "rate100" = fantasy points per full game of snaps (FP/G ÷ snap share): the talent/efficiency part.
 * FP/G = rate100 × snap / 100.
 */

export type Pos = "QB" | "RB" | "WR" | "TE";
type AgeRow = { maxAge: number; factor: number };

export const MODEL_CONFIG = {
  /** Default points scoring when no league is selected (Sleeper's default full-PPR settings). */
  defaultScoring: {
    pass_yd: 0.04,
    pass_td: 4,
    pass_int: -1,
    pass_2pt: 2,
    rush_yd: 0.1,
    rush_td: 6,
    rush_2pt: 2,
    rec: 1,
    rec_yd: 0.1,
    rec_td: 6,
    rec_2pt: 2,
    fum_lost: -2,
  } as Record<string, number>,

  /**
   * Default lineups when no league is selected (12 teams). Superflex is the second default format.
   * Replacement level at each position comes from filling these lineups league-wide.
   */
  formats: {
    teams: 12,
    oneQb: ["QB", "RB", "RB", "WR", "WR", "WR", "TE", "FLEX", "FLEX"] as string[],
    superflex: ["QB", "RB", "RB", "WR", "WR", "WR", "TE", "FLEX", "FLEX", "SUPER_FLEX"] as string[],
    /**
     * Replacement sits this far past the last starter at each position (bench depth has value in
     * dynasty). QB is deeper: superflex rosters carry ~3 QBs, and a missing QB is replaced by a backup.
     */
    replacementDepth: { QB: 1.5, RB: 1.25, WR: 1.2, TE: 1.25 } as Record<Pos, number>,
  },

  /** Production = rate (FP per full game of snaps) × role (snap share). */
  baseline: {
    /** Last two seasons, most recent first. */
    seasonWeights: [0.65, 0.35],
    /** Games before the in-progress season fully counts as "the most recent season". */
    currentSeasonFullSampleGames: 7,
    /** Pseudo snap-games (×100) of the prior rate added to every player's rate (shrinks small samples). */
    priorSnaps: 400,
    /** Snap-games (×100) at which a season's rate counts half (rate reliability). */
    reliabilitySnaps: 400,
    /** Games before the current-season role (snap share) fully replaces last season's. */
    roleFullSampleGames: 4,
    /**
     * QBs are all-or-nothing: a healthy QB the depth chart lists as a backup gets a backup's snap share,
     * and the listed starter gets at least this much.
     */
    qbStarterSnap: 95,
  },

  /** Snap share for players without a current role (rookies, returning players), by Sleeper depth-chart order. */
  depthChartSnaps: {
    QB: [97, 4, 1],
    RB: [60, 35, 12, 5],
    WR: [82, 30, 10, 4],
    TE: [78, 35, 12, 4],
  } as Record<Pos, number[]>,
  /** Teammates at the same position who are young (≤ maxAge), established (≥ minSnap) and better block snap growth. */
  logjam: {
    maxAge: 27,
    minSnap: 55,
    /** Starters per team at each position: blockers only count past these (3 WRs can all start). */
    starters: { QB: 1, RB: 1, WR: 3, TE: 1 } as Record<Pos, number>,
    /** Snap-share growth (points) lost per blocker, by projection year Y1..Y5. */
    snapPenaltyPerBlocker: [0, 15, 12, 8, 4] as number[],
  },

  comps: {
    k: 30,
    maxAgeGap: 1,
    bandwidthRank: 10, // kernel bandwidth = distance of the Nth comp
    minBandwidth: 0.35,
    minWeight: 1.5, // minimum total kernel weight to trust a year's comp estimate
    minFutureSnaps: 300, // a comp's future season needs this many snap-games ×100 to measure rate growth
    minBaseSnaps: 400, // historical seasons need this many snap-games ×100 to be comps
    /** Share of the future trajectory taken from comps (rest from the age curve). */
    blend: 0.6,
    /**
     * By projection year (Y1..Y5): how far a player's snap share moves from his current role toward the
     * snap share his comps actually earned. Lets talented-but-buried players climb as opportunity opens.
     */
    roleConvergence: [0, 0.35, 0.6, 0.75, 0.85] as number[],
    /** Season stats features for players with an NFL sample (comps come from the same position only). */
    statWeights: {
      age: 3, fp100: 2.5, snap: 1.5, pass100: 1, rush100: 1, tgt100: 1, ypa: 0.6, ypc: 0.4, ypt: 0.6,
      tgtShare: 1, adot: 0.4, heightIn: 0.4, weightLb: 0.6, forty: 0.6, pickScore: 1,
    } as Record<string, number>,
    /** Bio-only features for rookies / players with little NFL time (matched against historical rookie seasons). */
    rookieWeights: { age: 2, pickScore: 3, heightIn: 0.8, weightLb: 1, forty: 1 } as Record<string, number>,
    /** Snap-games ×100 needed before a player is projected from his own stats instead of rookie comps. */
    rookieSnapsThreshold: 300,
  },

  availability: {
    minShare: 0.4,
    /** Value multiplier = floor + (1 − floor) × expected share of games played. */
    valueFloor: 0.5,
    /** Only seasons where he had a real role count (a backup's inactive games aren't injuries). */
    minSnapForAvailability: 35,
    /** Expected games share drops this much per year of age over 30. */
    agingDropPerYear: 0.015,
    /** Current-injury multipliers on this season's remaining games share. */
    injury: {
      questionable: 0.97,
      doubtful: 0.9,
      out: 0.8,
      ir: 0.45, // IR / PUP / NFI: at least four games
      surgery: 0.4,
      seasonEnding: 0.05,
      /** Lingering rate penalty the following season after a major injury (ACL / Achilles). */
      majorNextYearRate: 0.93,
    },
  },

  /**
   * Manual scouting adjustments: Sleeper player ID -> talent multiplier on his rate
   * (e.g. 1.15 = 15% better than the numbers say). For things box scores can't see yet,
   * like a rookie's college tape. Leave empty to trust the model.
   */
  scoutingAdjustments: {} as Record<string, number>,

  /** Age curves by position: rate multiplier when a player ages INTO this age. */
  ageCurve: {
    QB: [
      { maxAge: 22, factor: 1.06 }, { maxAge: 23, factor: 1.05 }, { maxAge: 24, factor: 1.04 },
      { maxAge: 25, factor: 1.03 }, { maxAge: 26, factor: 1.02 }, { maxAge: 27, factor: 1.01 },
      { maxAge: 32, factor: 1.0 }, { maxAge: 33, factor: 0.98 }, { maxAge: 34, factor: 0.97 },
      { maxAge: 35, factor: 0.95 }, { maxAge: 36, factor: 0.93 }, { maxAge: 37, factor: 0.9 },
      { maxAge: 99, factor: 0.85 },
    ],
    RB: [
      { maxAge: 21, factor: 1.05 }, { maxAge: 22, factor: 1.04 }, { maxAge: 23, factor: 1.02 },
      { maxAge: 24, factor: 1.01 }, { maxAge: 25, factor: 1.0 }, { maxAge: 26, factor: 0.98 },
      { maxAge: 27, factor: 0.95 }, { maxAge: 28, factor: 0.92 }, { maxAge: 29, factor: 0.9 },
      { maxAge: 30, factor: 0.87 }, { maxAge: 99, factor: 0.82 },
    ],
    WR: [
      { maxAge: 21, factor: 1.07 }, { maxAge: 22, factor: 1.06 }, { maxAge: 23, factor: 1.05 },
      { maxAge: 24, factor: 1.03 }, { maxAge: 25, factor: 1.02 }, { maxAge: 26, factor: 1.01 },
      { maxAge: 28, factor: 1.0 }, { maxAge: 29, factor: 0.98 }, { maxAge: 30, factor: 0.96 },
      { maxAge: 31, factor: 0.94 }, { maxAge: 32, factor: 0.92 }, { maxAge: 33, factor: 0.9 },
      { maxAge: 99, factor: 0.86 },
    ],
    TE: [
      { maxAge: 22, factor: 1.08 }, { maxAge: 23, factor: 1.07 }, { maxAge: 24, factor: 1.05 },
      { maxAge: 25, factor: 1.04 }, { maxAge: 26, factor: 1.02 }, { maxAge: 27, factor: 1.01 },
      { maxAge: 29, factor: 1.0 }, { maxAge: 30, factor: 0.98 }, { maxAge: 31, factor: 0.96 },
      { maxAge: 32, factor: 0.94 }, { maxAge: 33, factor: 0.92 }, { maxAge: 99, factor: 0.88 },
    ],
  } as Record<Pos, AgeRow[]>,

  /** Projection uncertainty band (± share of mid) by year, plus widening for youth and thin comps. */
  band: {
    base: 0.1, perYear: 0.05, youthAge: 23, youthExtra: 0.04, thinCompsExtra: 0.05,
    /** Limits on the comps-based ceiling / floor ratios (Years 2-5). */
    maxCeilingRatio: 2.0,
    minFloorRatio: 0.15,
  },

  value: {
    /**
     * Upside: dynasty value for Years 2-5 uses mid + upsideWeight × (ceiling − mid), where the ceiling is
     * the 80th-percentile outcome of the player's comps. Redraft (Y1) never uses upside.
     */
    upsideWeight: 0.3,
    /**
     * Longevity: prime years left after the 5-year window, by position. Each year after Y5 until
     * primeEndAge counts Y5's value × lastYearWeight × decay^k, up to maxExtraYears.
     */
    longevity: { primeEndAge: { QB: 35, RB: 27, WR: 30, TE: 30 } as Record<Pos, number>, maxExtraYears: 3, decay: 0.7 },
    /** Dynasty value = Σ projected-year value × weight (Y1..Y5). Redraft = Y1 only. */
    yearWeights: [1.0, 0.85, 0.7, 0.55, 0.45],
    /**
     * Y1 is the rest of the current season: its weight shrinks as the season is played, down to this
     * share at the end of the regular season (Y2 = next season, already the main event by December).
     */
    y1MinWeight: 0.25,
    /** Softness (FP/G) of the value-over-replacement curve; keeps sub-replacement players ordered. */
    softness: 1.5,
    scaleMax: 10_000,
    curveExponent: 1.0,
  },

  rankings: {
    rankedPlayerCount: 400,
    /** Tiers = natural breaks (Jenks) over value^tierTransformExponent. */
    tierCount: 14,
    tierTransformExponent: 0.5,
  },

  picks: {
    seasonsAhead: 3,
    /**
     * Expected value at overall rookie-draft pick k = Σ_j rookieValue_j × P(pick k takes the j-th best rookie),
     * P ~ normal around j = k with sd = slotSd + slotSdPerPick × k (drafters miss).
     */
    slotSd: 0.8,
    slotSdPerPick: 0.12,
    /** Class strength relative to the anchor class (the current rookie class). Edit as prospect information develops. */
    classStrength: {
      "2027": 1,
      "2028": 1,
      "2029": 1,
    } as Record<string, number>,
    /** Discount by years until the draft (1 = next draft): later production + more uncertainty. */
    yearDiscount: [0.9, 0.8, 0.72] as number[],
    /** Uncertainty (in draft slots) of a projected slot: next draft shrinks as the season is played. */
    nextDraftSlotSd: { seasonStart: 2.5, seasonEnd: 0.3 },
    laterDraftSlotSdShare: 0.3, // × number of teams
  },

  team: {
    /** Star-weighted team value: sort assets by value, weight the i-th by decay^(i-1). */
    assetDecay: 0.9,
    /** How many players count at each position for positional strength. */
    positionDepth: 2,
  },

  trade: {
    /** Stud adjustment: each asset counts v × (1 + studBonus × (v / scaleMax)^studExponent). */
    studBonus: 0.6,
    studExponent: 1.8,
    /** Each extra asset received beyond what you send costs a roster spot worth this value. */
    rosterSpotValue: 250,
    /** Verdict thresholds on the % difference of adjusted totals. */
    fairPct: 0.05,
    slightPct: 0.15,
    /** Contender / Rebuilding modes reshape the year weights. */
    modeYearWeights: {
      dynasty: [1.0, 0.85, 0.7, 0.55, 0.45],
      contender: [1.0, 0.7, 0.4, 0.2, 0.1],
      rebuilding: [0.4, 0.7, 0.9, 0.9, 0.8],
      redraft: [1, 0, 0, 0, 0],
    } as Record<string, number[]>,
    /** Pick value multiplier by mode (picks are worthless in redraft). */
    modePickMultiplier: { dynasty: 1, contender: 0.7, rebuilding: 1.25, redraft: 0 } as Record<string, number>,
  },
};

export type ModelConfig = typeof MODEL_CONFIG;
