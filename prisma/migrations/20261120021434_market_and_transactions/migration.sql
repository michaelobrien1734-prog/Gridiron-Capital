-- AlterTable
ALTER TABLE "ValueSnapshot" ADD COLUMN     "reconstructed" BOOLEAN NOT NULL DEFAULT false;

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

-- CreateIndex
CREATE INDEX "LeagueTransaction_leagueId_createdAt_idx" ON "LeagueTransaction"("leagueId", "createdAt");
