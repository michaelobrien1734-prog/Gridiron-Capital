/**
 * Full Court Fantasy model configuration: the single source of truth for every model
 * weight and constant. /admin stores overrides in the database that are layered
 * over these defaults; nothing else should hard-code these numbers.
 */

export const MODEL_CONFIG = {
  /** Default points scoring when no league is selected (Sleeper-style NBA points; re-verify). */
  defaultScoring: {
    pts: 0.5,
    reb: 1,
    ast: 1,
    stl: 2,
    blk: 2,
    to: -1,
    tpm: 0.5,
    dd: 1,
    td: 2,
    bonus_pt_40p: 2,
    bonus_pt_50p: 2,
  } as Record<string, number>,

  /**
   * Production = rate (fantasy points per 36 min, "talent") × role (minutes per game).
   * Both are estimated separately and projected separately.
   */
  baseline: {
    /** Last two seasons, most recent first. */
    seasonWeights: [0.65, 0.35],
    /** Games before the in-progress season fully counts as "the most recent season". */
    currentSeasonFullSampleGames: 25,
    /** Pseudo-minutes of the prior rate added to every player's rate (shrinks small samples). */
    priorMinutes: 400,
    /** Games before the current-season role (minutes) fully replaces last season's. */
    roleFullSampleGames: 12,
  },

  /** Minutes estimate for players without a current role (rookies, returning players), by Sleeper depth-chart order. */
  depthChartMinutes: [30, 22, 15, 10, 7, 5] as number[],
  /** Teammates at the same primary position who are young (≤ maxAge), established (≥ minMpg) and better block minutes growth. */
  logjam: {
    maxAge: 27,
    minMpg: 26,
    /** Minutes-growth lost per blocker, by projection year Y1..Y5 (Y1 already reflects the current role). */
    mpgPenaltyPerBlocker: [0, 2.0, 1.5, 1.0, 0.5] as number[],
  },

  comps: {
    k: 30,
    maxAgeGap: 1,
    bandwidthRank: 10, // kernel bandwidth = distance of the Nth comp
    minBandwidth: 0.35,
    minWeight: 1.5, // minimum total kernel weight to trust a year's comp estimate
    minFutureMinutes: 200,
    minBaseMinutes: 250, // historical seasons need this many minutes to be comps
    /** Share of the future trajectory taken from comps (rest from the age curve). */
    blend: 0.6,
    /**
     * By projection year (Y1..Y5): how far a player's minutes move from his current role toward the
     * minutes his comps actually earned. Lets talented-but-buried players climb as opportunity opens.
     */
    roleConvergence: [0, 0.35, 0.6, 0.75, 0.85] as number[],
    /** Season stats features used for players with an NBA sample. */
    statWeights: {
      age: 3, fp36: 2.5, mpg: 1.5, usg: 1, ts: 0.6, pts36: 0.7, reb36: 0.8, ast36: 0.8, stl36: 0.5,
      blk36: 0.6, fg3a36: 0.7, fta36: 0.5, tov36: 0.4, heightIn: 1, weightLb: 0.6, wingspanPlus: 0.5,
      pickScore: 0.8,
    } as Record<string, number>,
    /** Bio-only features for rookies / players with little NBA time (matched against historical rookie seasons). */
    rookieWeights: { age: 2, pickScore: 3, heightIn: 1.2, weightLb: 0.8, wingspanPlus: 0.8 } as Record<string, number>,
    /** Minutes needed before a player is projected from his own stats instead of rookie comps. */
    rookieMinutesThreshold: 250,
  },

  availability: {
    seasonGames: 82,
    minShare: 0.4,
    /** Value multiplier = floor + (1 − floor) × expected share of games played. */
    valueFloor: 0.5,
    /** Only seasons where he was in the rotation count (a benched player's DNPs aren't injuries). */
    minMpgForAvailability: 15,
    /** Expected games share drops this much per year of age over 30. */
    agingDropPerYear: 0.015,
    /** Current-injury multipliers on this season's games share. */
    injury: {
      dayToDay: 0.97, // DTD / Questionable
      out: 0.8, // Out, no detail
      surgery: 0.6, // notes mention surgery
      seasonEnding: 0.1, // notes mention season / ACL / Achilles rupture
      /** Lingering rate penalty the following season after a major injury (Achilles/ACL). */
      majorNextYearRate: 0.95,
    },
  },

  /**
   * Manual scouting adjustments: Sleeper player ID -> talent multiplier on his per-36 rate
   * (e.g. 1.15 = 15% better than the numbers say). For things box scores can't see yet,
   * like a rookie's college tape. Leave empty to trust the model.
   */
  scoutingAdjustments: {} as Record<string, number>,

  /** Age curve: per-36 production multiplier when a player ages INTO this age. */
  ageCurve: [
    { maxAge: 21, factor: 1.06 },
    { maxAge: 22, factor: 1.05 },
    { maxAge: 23, factor: 1.04 },
    { maxAge: 24, factor: 1.03 },
    { maxAge: 25, factor: 1.02 },
    { maxAge: 26, factor: 1.01 },
    { maxAge: 29, factor: 1.0 },
    { maxAge: 30, factor: 0.985 },
    { maxAge: 31, factor: 0.975 },
    { maxAge: 32, factor: 0.96 },
    { maxAge: 33, factor: 0.945 },
    { maxAge: 34, factor: 0.93 },
    { maxAge: 99, factor: 0.9 },
  ],

  /** Projection uncertainty band (± share of mid) by year, plus widening for youth and thin comps. */
  band: {
    base: 0.06, perYear: 0.04, youthAge: 23, youthExtra: 0.03, thinCompsExtra: 0.04,
    /** Limits on the comps-based ceiling / floor ratios (Years 2-5). */
    maxCeilingRatio: 1.8,
    minFloorRatio: 0.2,
  },

  value: {
    /**
     * Upside: dynasty value for Years 2-5 uses mid + upsideWeight × (ceiling − mid), where the ceiling is
     * the 80th-percentile outcome of the player's comps. Young players with real upside gain; settled
     * veterans (comps bunched together) barely move. Redraft (Y1) never uses upside.
     */
    upsideWeight: 0.3,
    /**
     * Longevity: prime years left after the 5-year window. Each year after Y5 until primeEndAge counts
     * Y5's value × lastYearWeight × decay^k (k = years past Y5), up to maxExtraYears. A 23-year-old gets
     * several; anyone 30+ by Y5 gets none, so journeymen don't benefit.
     */
    longevity: { primeEndAge: 30, maxExtraYears: 3, decay: 0.7 },
    /** Dynasty value = Σ projected-year value × weight (Y1..Y5). Redraft = Y1 only. */
    yearWeights: [1.0, 0.85, 0.7, 0.55, 0.45],
    /** Replacement level = Y1 projected FP/G of the Nth-best player. */
    replacementRank: 150,
    /** Softness (FP/G) of the value-over-replacement curve; keeps sub-replacement players ordered. */
    softness: 2.5,
    scaleMax: 10_000,
    curveExponent: 1.0,
  },

  rankings: {
    rankedPlayerCount: 450,
    /** Tiers = natural breaks (Jenks) over value^tierTransformExponent. */
    tierCount: 14,
    tierTransformExponent: 0.5,
  },

  /** Sleeper Lock-In leagues: one game per player per week counts (see src/lib/model/lockin.ts). */
  lockIn: {
    /** Average games per player per fantasy week (82 games over ~24 weeks). */
    gamesPerWeek: 3.4,
    /** Pseudo-games of the league-typical Lock-In boost added to each player's own (shrinks small samples). */
    priorGames: 20,
  },

  picks: {
    seasonsAhead: 3,
    /**
     * Expected value at overall rookie-draft pick k = Σ_j rookieValue_j × P(pick k takes the j-th best rookie),
     * P ~ normal around j = k with sd = slotSd + slotSdPerPick × k (drafters miss).
     */
    slotSd: 0.8,
    slotSdPerPick: 0.12,
    /**
     * Class strength relative to the anchor class (the current rookie class, whose real values build the curve).
     * The 2026 class is widely seen as top-heavy and unusually strong, so later classes default slightly lower.
     * Edit as prospect information develops.
     */
    classStrength: {
      // Weak on paper as of Nov 2026: no consensus franchise-level prospect at the top
      // (nbadraftroom.com 2027 mock, updated 11/18/26: Coleman, Stokes, Joksimovic, Branch...).
      "2027": 0.75,
      "2028": 0.92, // revisit next year
      "2029": 0.95,
    } as Record<string, number>,
    /** Discount by years until the draft (1 = next draft): later production + more uncertainty. */
    yearDiscount: [0.88, 0.78, 0.7] as number[],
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
