-- AlterTable
ALTER TABLE "Player" ADD COLUMN     "newsUpdatedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "NbaGame" (
    "gameId" TEXT NOT NULL,
    "season" TEXT NOT NULL,
    "gameDate" DATE NOT NULL,
    "home" TEXT NOT NULL,
    "away" TEXT NOT NULL,
    "status" INTEGER NOT NULL,
    "homeScore" INTEGER,
    "awayScore" INTEGER,

    CONSTRAINT "NbaGame_pkey" PRIMARY KEY ("gameId")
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

-- CreateIndex
CREATE INDEX "NbaGame_season_gameDate_idx" ON "NbaGame"("season", "gameDate");

-- CreateIndex
CREATE INDEX "Matchup_leagueId_week_idx" ON "Matchup"("leagueId", "week");

-- CreateIndex
CREATE INDEX "InjuryEvent_sleeperId_observedAt_idx" ON "InjuryEvent"("sleeperId", "observedAt");

-- CreateIndex
CREATE INDEX "InjuryEvent_observedAt_idx" ON "InjuryEvent"("observedAt");
