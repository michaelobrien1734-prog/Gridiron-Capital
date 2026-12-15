-- CreateEnum
CREATE TYPE "ScoringType" AS ENUM ('POINTS', 'H2H_CATEGORIES', 'ROTO');

-- CreateEnum
CREATE TYPE "RosterSlot" AS ENUM ('STARTER', 'BENCH', 'IR', 'TAXI');

-- CreateTable
CREATE TABLE "Player" (
    "sleeperId" TEXT NOT NULL,
    "gsisId" TEXT,
    "sleeperGsisId" TEXT,
    "fullName" TEXT NOT NULL,
    "firstName" TEXT NOT NULL,
    "lastName" TEXT NOT NULL,
    "team" TEXT,
    "position" TEXT,
    "espnId" INTEGER,
    "yahooId" INTEGER,
    "fantasyPositions" TEXT[],
    "birthDate" DATE,
    "yearsExp" INTEGER,
    "status" TEXT,
    "injuryStatus" TEXT,
    "injuryBodyPart" TEXT,
    "injuryNotes" TEXT,
    "injuryStartDate" DATE,
    "newsUpdatedAt" TIMESTAMP(3),
    "depthChartPosition" TEXT,
    "depthChartOrder" INTEGER,
    "heightIn" INTEGER,
    "weightLb" INTEGER,
    "jerseyNumber" INTEGER,
    "active" BOOLEAN NOT NULL,
    "searchRank" INTEGER,
    "draftYear" INTEGER,
    "draftRound" INTEGER,
    "draftPick" INTEGER,
    "contractThrough" INTEGER,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Player_pkey" PRIMARY KEY ("sleeperId")
);

-- CreateTable
CREATE TABLE "PlayerIdOverride" (
    "sleeperId" TEXT NOT NULL,
    "gsisId" TEXT NOT NULL,
    "note" TEXT,

    CONSTRAINT "PlayerIdOverride_pkey" PRIMARY KEY ("sleeperId")
);

-- CreateTable
CREATE TABLE "SyncLog" (
    "key" TEXT NOT NULL,
    "lastRunAt" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL,
    "detail" TEXT,

    CONSTRAINT "SyncLog_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "League" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "season" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "totalRosters" INTEGER NOT NULL,
    "scoringType" "ScoringType" NOT NULL,
    "scoringSettings" JSONB NOT NULL,
    "rosterPositions" TEXT[],
    "slotCounts" JSONB NOT NULL,
    "settings" JSONB NOT NULL,
    "previousLeagueId" TEXT,
    "avatar" TEXT,
    "lastSyncedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "League_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LeagueUser" (
    "leagueId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "displayName" TEXT NOT NULL,
    "teamName" TEXT,
    "avatar" TEXT,
    "isOwner" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "LeagueUser_pkey" PRIMARY KEY ("leagueId","userId")
);

-- CreateTable
CREATE TABLE "Roster" (
    "leagueId" TEXT NOT NULL,
    "rosterId" INTEGER NOT NULL,
    "ownerId" TEXT,
    "coOwners" TEXT[],
    "wins" INTEGER NOT NULL DEFAULT 0,
    "losses" INTEGER NOT NULL DEFAULT 0,
    "ties" INTEGER NOT NULL DEFAULT 0,
    "fpts" DOUBLE PRECISION,

    CONSTRAINT "Roster_pkey" PRIMARY KEY ("leagueId","rosterId")
);

-- CreateTable
CREATE TABLE "RosterPlayer" (
    "leagueId" TEXT NOT NULL,
    "rosterId" INTEGER NOT NULL,
    "playerId" TEXT NOT NULL,
    "slot" "RosterSlot" NOT NULL,

    CONSTRAINT "RosterPlayer_pkey" PRIMARY KEY ("leagueId","playerId")
);

-- CreateTable
CREATE TABLE "DraftPick" (
    "leagueId" TEXT NOT NULL,
    "season" TEXT NOT NULL,
    "round" INTEGER NOT NULL,
    "originalRosterId" INTEGER NOT NULL,
    "ownerRosterId" INTEGER NOT NULL,

    CONSTRAINT "DraftPick_pkey" PRIMARY KEY ("leagueId","season","round","originalRosterId")
);

-- CreateTable
CREATE TABLE "Draft" (
    "id" TEXT NOT NULL,
    "leagueId" TEXT NOT NULL,
    "season" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "rounds" INTEGER,
    "slotToRoster" JSONB,

    CONSTRAINT "Draft_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NflPlayer" (
    "gsisId" TEXT NOT NULL,
    "pfrId" TEXT,
    "espnId" INTEGER,
    "firstName" TEXT NOT NULL,
    "lastName" TEXT NOT NULL,
    "fullName" TEXT NOT NULL,
    "team" TEXT,
    "position" TEXT,
    "birthDate" DATE,
    "draftYear" INTEGER,
    "draftRound" INTEGER,
    "draftPick" INTEGER,
    "rookieSeason" INTEGER,
    "lastSeason" INTEGER,
    "heightIn" INTEGER,
    "weightLb" INTEGER,
    "headshot" TEXT,
    "college" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "NflPlayer_pkey" PRIMARY KEY ("gsisId")
);

-- CreateTable
CREATE TABLE "PlayerSeasonStats" (
    "gsisId" TEXT NOT NULL,
    "season" TEXT NOT NULL,
    "team" TEXT,
    "position" TEXT NOT NULL,
    "age" INTEGER,
    "gp" INTEGER NOT NULL,
    "snapGames" DOUBLE PRECISION,
    "snapGp" INTEGER NOT NULL DEFAULT 0,
    "passAtt" INTEGER NOT NULL,
    "passCmp" INTEGER NOT NULL,
    "passYds" INTEGER NOT NULL,
    "passTd" INTEGER NOT NULL,
    "passInt" INTEGER NOT NULL,
    "sacks" INTEGER NOT NULL,
    "rushAtt" INTEGER NOT NULL,
    "rushYds" INTEGER NOT NULL,
    "rushTd" INTEGER NOT NULL,
    "targets" INTEGER NOT NULL,
    "rec" INTEGER NOT NULL,
    "recYds" INTEGER NOT NULL,
    "recTd" INTEGER NOT NULL,
    "fumLost" INTEGER NOT NULL,
    "airYards" INTEGER NOT NULL DEFAULT 0,
    "targetShare" DOUBLE PRECISION,

    CONSTRAINT "PlayerSeasonStats_pkey" PRIMARY KEY ("gsisId","season")
);

-- CreateTable
CREATE TABLE "DraftCombine" (
    "gsisId" TEXT NOT NULL,
    "season" INTEGER NOT NULL,
    "heightIn" DOUBLE PRECISION,
    "weight" DOUBLE PRECISION,
    "forty" DOUBLE PRECISION,
    "vertical" DOUBLE PRECISION,
    "broadJump" DOUBLE PRECISION,
    "cone" DOUBLE PRECISION,
    "shuttle" DOUBLE PRECISION,
    "bench" INTEGER,

    CONSTRAINT "DraftCombine_pkey" PRIMARY KEY ("gsisId")
);

-- CreateTable
CREATE TABLE "PlayerGameLog" (
    "gsisId" TEXT NOT NULL,
    "gameId" TEXT NOT NULL,
    "season" TEXT NOT NULL,
    "week" INTEGER NOT NULL,
    "gameDate" DATE NOT NULL,
    "team" TEXT NOT NULL,
    "opponent" TEXT NOT NULL,
    "position" TEXT NOT NULL,
    "offSnaps" INTEGER,
    "snapPct" DOUBLE PRECISION,
    "passAtt" INTEGER NOT NULL,
    "passCmp" INTEGER NOT NULL,
    "passYds" INTEGER NOT NULL,
    "passTd" INTEGER NOT NULL,
    "passInt" INTEGER NOT NULL,
    "pass2pt" INTEGER NOT NULL,
    "sacks" INTEGER NOT NULL,
    "passFd" INTEGER NOT NULL,
    "rushAtt" INTEGER NOT NULL,
    "rushYds" INTEGER NOT NULL,
    "rushTd" INTEGER NOT NULL,
    "rush2pt" INTEGER NOT NULL,
    "rushFd" INTEGER NOT NULL,
    "rush40" INTEGER NOT NULL,
    "targets" INTEGER NOT NULL,
    "rec" INTEGER NOT NULL,
    "recYds" INTEGER NOT NULL,
    "recTd" INTEGER NOT NULL,
    "rec2pt" INTEGER NOT NULL,
    "recFd" INTEGER NOT NULL,
    "rec40" INTEGER NOT NULL,
    "fum" INTEGER NOT NULL,
    "fumLost" INTEGER NOT NULL,
    "stTd" INTEGER NOT NULL,
    "airYards" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "PlayerGameLog_pkey" PRIMARY KEY ("gsisId","gameId")
);

-- CreateTable
CREATE TABLE "ValueSnapshot" (
    "date" DATE NOT NULL,
    "profile" TEXT NOT NULL,
    "sleeperId" TEXT NOT NULL,
    "position" TEXT NOT NULL,
    "dynastyValue" INTEGER NOT NULL,
    "redraftValue" INTEGER NOT NULL,
    "overallRank" INTEGER NOT NULL,
    "redraftRank" INTEGER NOT NULL,
    "posRank" INTEGER NOT NULL,
    "redraftPosRank" INTEGER NOT NULL,
    "tier" INTEGER NOT NULL,
    "redraftTier" INTEGER NOT NULL,
    "baselineFpg" DOUBLE PRECISION NOT NULL,
    "projection" JSONB NOT NULL,
    "details" JSONB NOT NULL,
    "reconstructed" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "ValueSnapshot_pkey" PRIMARY KEY ("date","profile","sleeperId")
);

-- CreateTable
CREATE TABLE "PickValueSnapshot" (
    "date" DATE NOT NULL,
    "profile" TEXT NOT NULL,
    "season" TEXT NOT NULL,
    "values" JSONB NOT NULL,

    CONSTRAINT "PickValueSnapshot_pkey" PRIMARY KEY ("date","profile","season")
);

-- CreateTable
CREATE TABLE "ModelConfigOverride" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "json" JSONB NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ModelConfigOverride_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NflGame" (
    "gameId" TEXT NOT NULL,
    "season" TEXT NOT NULL,
    "gameType" TEXT NOT NULL,
    "week" INTEGER NOT NULL,
    "gameDate" DATE NOT NULL,
    "home" TEXT NOT NULL,
    "away" TEXT NOT NULL,
    "homeScore" INTEGER,
    "awayScore" INTEGER,

    CONSTRAINT "NflGame_pkey" PRIMARY KEY ("gameId")
);

-- CreateTable
CREATE TABLE "Matchup" (
    "leagueId" TEXT NOT NULL,
    "week" INTEGER NOT NULL,
    "rosterId" INTEGER NOT NULL,
    "matchupId" INTEGER,
    "points" DOUBLE PRECISION,

    CONSTRAINT "Matchup_pkey" PRIMARY KEY ("leagueId","week","rosterId")
);

-- CreateTable
CREATE TABLE "InjuryEvent" (
    "id" SERIAL NOT NULL,
    "sleeperId" TEXT NOT NULL,
    "status" TEXT,
    "bodyPart" TEXT,
    "notes" TEXT,
    "newsUpdatedAt" TIMESTAMP(3),
    "observedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InjuryEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LeagueTransaction" (
    "id" TEXT NOT NULL,
    "leagueId" TEXT NOT NULL,
    "week" INTEGER NOT NULL,
    "type" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL,
    "rosterIds" INTEGER[],
    "adds" JSONB NOT NULL,
    "drops" JSONB NOT NULL,
    "draftPicks" JSONB NOT NULL,

    CONSTRAINT "LeagueTransaction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LeagueSeason" (
    "sleeperLeagueId" TEXT NOT NULL,
    "rootLeagueId" TEXT NOT NULL,
    "season" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "playoffWeekStart" INTEGER,
    "playoffTeams" INTEGER,
    "lastScoredWeek" INTEGER,
    "championRosterId" INTEGER,
    "runnerUpRosterId" INTEGER,

    CONSTRAINT "LeagueSeason_pkey" PRIMARY KEY ("sleeperLeagueId")
);

-- CreateTable
CREATE TABLE "SeasonRoster" (
    "sleeperLeagueId" TEXT NOT NULL,
    "rosterId" INTEGER NOT NULL,
    "ownerId" TEXT,
    "ownerName" TEXT,
    "teamName" TEXT,
    "wins" INTEGER NOT NULL DEFAULT 0,
    "losses" INTEGER NOT NULL DEFAULT 0,
    "ties" INTEGER NOT NULL DEFAULT 0,
    "fpts" DOUBLE PRECISION,

    CONSTRAINT "SeasonRoster_pkey" PRIMARY KEY ("sleeperLeagueId","rosterId")
);

-- CreateTable
CREATE TABLE "SeasonMatchup" (
    "sleeperLeagueId" TEXT NOT NULL,
    "week" INTEGER NOT NULL,
    "rosterId" INTEGER NOT NULL,
    "matchupId" INTEGER,
    "points" DOUBLE PRECISION,

    CONSTRAINT "SeasonMatchup_pkey" PRIMARY KEY ("sleeperLeagueId","week","rosterId")
);

-- CreateTable
CREATE TABLE "SeasonBracket" (
    "sleeperLeagueId" TEXT NOT NULL,
    "bracket" TEXT NOT NULL,
    "round" INTEGER NOT NULL,
    "match" INTEGER NOT NULL,
    "t1" INTEGER,
    "t2" INTEGER,
    "winner" INTEGER,
    "loser" INTEGER,
    "place" INTEGER,

    CONSTRAINT "SeasonBracket_pkey" PRIMARY KEY ("sleeperLeagueId","bracket","match")
);

-- CreateIndex
CREATE UNIQUE INDEX "Player_gsisId_key" ON "Player"("gsisId");

-- CreateIndex
CREATE INDEX "Player_active_team_idx" ON "Player"("active", "team");

-- CreateIndex
CREATE INDEX "Player_lastName_idx" ON "Player"("lastName");

-- CreateIndex
CREATE UNIQUE INDEX "PlayerIdOverride_gsisId_key" ON "PlayerIdOverride"("gsisId");

-- CreateIndex
CREATE INDEX "RosterPlayer_playerId_idx" ON "RosterPlayer"("playerId");

-- CreateIndex
CREATE INDEX "RosterPlayer_leagueId_rosterId_idx" ON "RosterPlayer"("leagueId", "rosterId");

-- CreateIndex
CREATE INDEX "DraftPick_leagueId_ownerRosterId_idx" ON "DraftPick"("leagueId", "ownerRosterId");

-- CreateIndex
CREATE INDEX "Draft_leagueId_idx" ON "Draft"("leagueId");

-- CreateIndex
CREATE INDEX "PlayerSeasonStats_season_idx" ON "PlayerSeasonStats"("season");

-- CreateIndex
CREATE INDEX "PlayerGameLog_season_gsisId_idx" ON "PlayerGameLog"("season", "gsisId");

-- CreateIndex
CREATE INDEX "PlayerGameLog_season_opponent_idx" ON "PlayerGameLog"("season", "opponent");

-- CreateIndex
CREATE INDEX "ValueSnapshot_profile_sleeperId_date_idx" ON "ValueSnapshot"("profile", "sleeperId", "date");

-- CreateIndex
CREATE INDEX "ValueSnapshot_profile_date_overallRank_idx" ON "ValueSnapshot"("profile", "date", "overallRank");

-- CreateIndex
CREATE INDEX "NflGame_season_week_idx" ON "NflGame"("season", "week");

-- CreateIndex
CREATE INDEX "Matchup_leagueId_week_idx" ON "Matchup"("leagueId", "week");

-- CreateIndex
CREATE INDEX "InjuryEvent_sleeperId_observedAt_idx" ON "InjuryEvent"("sleeperId", "observedAt");

-- CreateIndex
CREATE INDEX "InjuryEvent_observedAt_idx" ON "InjuryEvent"("observedAt");

-- CreateIndex
CREATE INDEX "LeagueTransaction_leagueId_createdAt_idx" ON "LeagueTransaction"("leagueId", "createdAt");

-- CreateIndex
CREATE INDEX "LeagueSeason_rootLeagueId_idx" ON "LeagueSeason"("rootLeagueId");

-- AddForeignKey
ALTER TABLE "LeagueUser" ADD CONSTRAINT "LeagueUser_leagueId_fkey" FOREIGN KEY ("leagueId") REFERENCES "League"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Roster" ADD CONSTRAINT "Roster_leagueId_fkey" FOREIGN KEY ("leagueId") REFERENCES "League"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RosterPlayer" ADD CONSTRAINT "RosterPlayer_leagueId_rosterId_fkey" FOREIGN KEY ("leagueId", "rosterId") REFERENCES "Roster"("leagueId", "rosterId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RosterPlayer" ADD CONSTRAINT "RosterPlayer_playerId_fkey" FOREIGN KEY ("playerId") REFERENCES "Player"("sleeperId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DraftPick" ADD CONSTRAINT "DraftPick_leagueId_fkey" FOREIGN KEY ("leagueId") REFERENCES "League"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Draft" ADD CONSTRAINT "Draft_leagueId_fkey" FOREIGN KEY ("leagueId") REFERENCES "League"("id") ON DELETE CASCADE ON UPDATE CASCADE;
