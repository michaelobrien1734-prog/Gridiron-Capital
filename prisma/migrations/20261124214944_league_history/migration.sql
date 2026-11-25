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
CREATE INDEX "LeagueSeason_rootLeagueId_idx" ON "LeagueSeason"("rootLeagueId");
