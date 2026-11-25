-- CreateEnum
CREATE TYPE "ScoringType" AS ENUM ('POINTS', 'H2H_CATEGORIES', 'ROTO');

-- CreateEnum
CREATE TYPE "RosterSlot" AS ENUM ('STARTER', 'BENCH', 'IR', 'TAXI');

-- CreateTable
CREATE TABLE "Player" (
    "sleeperId" TEXT NOT NULL,
    "nbaId" INTEGER,
    "fullName" TEXT NOT NULL,
    "firstName" TEXT NOT NULL,
    "lastName" TEXT NOT NULL,
    "team" TEXT,
    "position" TEXT,
    "fantasyPositions" TEXT[],
    "birthDate" DATE,
    "yearsExp" INTEGER,
    "status" TEXT,
    "injuryStatus" TEXT,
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
    "nbaId" INTEGER NOT NULL,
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
CREATE TABLE "NbaPlayer" (
    "nbaId" INTEGER NOT NULL,
    "firstName" TEXT NOT NULL,
    "lastName" TEXT NOT NULL,
    "fullName" TEXT NOT NULL,
    "team" TEXT,
    "position" TEXT,
    "draftYear" INTEGER,
    "draftRound" INTEGER,
    "draftNumber" INTEGER,
    "fromYear" INTEGER,
    "toYear" INTEGER,
    "onRoster" BOOLEAN NOT NULL DEFAULT false,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "NbaPlayer_pkey" PRIMARY KEY ("nbaId")
);

-- CreateTable
CREATE TABLE "PlayerSeasonStats" (
    "nbaId" INTEGER NOT NULL,
    "season" TEXT NOT NULL,
    "team" TEXT,
    "age" INTEGER,
    "gp" INTEGER NOT NULL,
    "min" DOUBLE PRECISION NOT NULL,
    "fgm" INTEGER NOT NULL,
    "fga" INTEGER NOT NULL,
    "fg3m" INTEGER NOT NULL,
    "fg3a" INTEGER NOT NULL,
    "ftm" INTEGER NOT NULL,
    "fta" INTEGER NOT NULL,
    "oreb" INTEGER NOT NULL,
    "dreb" INTEGER NOT NULL,
    "reb" INTEGER NOT NULL,
    "ast" INTEGER NOT NULL,
    "stl" INTEGER NOT NULL,
    "blk" INTEGER NOT NULL,
    "tov" INTEGER NOT NULL,
    "pf" INTEGER NOT NULL,
    "pts" INTEGER NOT NULL,
    "dd2" INTEGER NOT NULL,
    "td3" INTEGER NOT NULL,
    "tsPct" DOUBLE PRECISION,
    "usgPct" DOUBLE PRECISION,

    CONSTRAINT "PlayerSeasonStats_pkey" PRIMARY KEY ("nbaId","season")
);

-- CreateTable
CREATE TABLE "PlayerGameLog" (
    "nbaId" INTEGER NOT NULL,
    "gameId" TEXT NOT NULL,
    "season" TEXT NOT NULL,
    "gameDate" DATE NOT NULL,
    "team" TEXT NOT NULL,
    "matchup" TEXT NOT NULL,
    "wl" TEXT,
    "min" DOUBLE PRECISION NOT NULL,
    "fgm" INTEGER NOT NULL,
    "fga" INTEGER NOT NULL,
    "fg3m" INTEGER NOT NULL,
    "fg3a" INTEGER NOT NULL,
    "ftm" INTEGER NOT NULL,
    "fta" INTEGER NOT NULL,
    "oreb" INTEGER NOT NULL,
    "dreb" INTEGER NOT NULL,
    "reb" INTEGER NOT NULL,
    "ast" INTEGER NOT NULL,
    "stl" INTEGER NOT NULL,
    "blk" INTEGER NOT NULL,
    "tov" INTEGER NOT NULL,
    "pf" INTEGER NOT NULL,
    "pts" INTEGER NOT NULL,
    "dd2" INTEGER NOT NULL,
    "td3" INTEGER NOT NULL,

    CONSTRAINT "PlayerGameLog_pkey" PRIMARY KEY ("nbaId","gameId")
);

-- CreateTable
CREATE TABLE "ValueSnapshot" (
    "date" DATE NOT NULL,
    "profile" TEXT NOT NULL,
    "sleeperId" TEXT NOT NULL,
    "dynastyValue" INTEGER NOT NULL,
    "winNowValue" INTEGER NOT NULL,
    "overallRank" INTEGER NOT NULL,
    "winNowRank" INTEGER NOT NULL,
    "posRanks" JSONB NOT NULL,
    "tier" INTEGER NOT NULL,
    "baselineFpg" DOUBLE PRECISION NOT NULL,
    "projection" JSONB NOT NULL,

    CONSTRAINT "ValueSnapshot_pkey" PRIMARY KEY ("date","profile","sleeperId")
);

-- CreateTable
CREATE TABLE "ModelConfigOverride" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "json" JSONB NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ModelConfigOverride_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Player_nbaId_key" ON "Player"("nbaId");

-- CreateIndex
CREATE INDEX "Player_active_team_idx" ON "Player"("active", "team");

-- CreateIndex
CREATE INDEX "Player_lastName_idx" ON "Player"("lastName");

-- CreateIndex
CREATE UNIQUE INDEX "PlayerIdOverride_nbaId_key" ON "PlayerIdOverride"("nbaId");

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
CREATE INDEX "PlayerGameLog_season_nbaId_idx" ON "PlayerGameLog"("season", "nbaId");

-- CreateIndex
CREATE INDEX "ValueSnapshot_profile_sleeperId_date_idx" ON "ValueSnapshot"("profile", "sleeperId", "date");

-- CreateIndex
CREATE INDEX "ValueSnapshot_profile_date_overallRank_idx" ON "ValueSnapshot"("profile", "date", "overallRank");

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
