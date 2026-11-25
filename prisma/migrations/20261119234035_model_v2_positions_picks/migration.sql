/*
  Warnings:

  - You are about to drop the column `posRanks` on the `ValueSnapshot` table. All the data in the column will be lost.
  - You are about to drop the column `winNowRank` on the `ValueSnapshot` table. All the data in the column will be lost.
  - You are about to drop the column `winNowValue` on the `ValueSnapshot` table. All the data in the column will be lost.
  - Added the required column `details` to the `ValueSnapshot` table without a default value. This is not possible if the table is not empty.
  - Added the required column `posRank` to the `ValueSnapshot` table without a default value. This is not possible if the table is not empty.
  - Added the required column `position` to the `ValueSnapshot` table without a default value. This is not possible if the table is not empty.
  - Added the required column `redraftPosRank` to the `ValueSnapshot` table without a default value. This is not possible if the table is not empty.
  - Added the required column `redraftRank` to the `ValueSnapshot` table without a default value. This is not possible if the table is not empty.
  - Added the required column `redraftTier` to the `ValueSnapshot` table without a default value. This is not possible if the table is not empty.
  - Added the required column `redraftValue` to the `ValueSnapshot` table without a default value. This is not possible if the table is not empty.

*/
-- AlterTable
ALTER TABLE "NbaPlayer" ADD COLUMN     "heightIn" INTEGER,
ADD COLUMN     "weightLb" INTEGER;

-- AlterTable
ALTER TABLE "Player" ADD COLUMN     "depthChartOrder" INTEGER,
ADD COLUMN     "depthChartPosition" TEXT,
ADD COLUMN     "espnId" INTEGER,
ADD COLUMN     "heightIn" INTEGER,
ADD COLUMN     "injuryBodyPart" TEXT,
ADD COLUMN     "injuryNotes" TEXT,
ADD COLUMN     "injuryStartDate" DATE,
ADD COLUMN     "primaryPosition" TEXT,
ADD COLUMN     "weightLb" INTEGER;

-- AlterTable
ALTER TABLE "PlayerSeasonStats" ADD COLUMN     "gs" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "ValueSnapshot" DROP COLUMN "posRanks",
DROP COLUMN "winNowRank",
DROP COLUMN "winNowValue",
ADD COLUMN     "details" JSONB NOT NULL,
ADD COLUMN     "posRank" INTEGER NOT NULL,
ADD COLUMN     "position" TEXT NOT NULL,
ADD COLUMN     "redraftPosRank" INTEGER NOT NULL,
ADD COLUMN     "redraftRank" INTEGER NOT NULL,
ADD COLUMN     "redraftTier" INTEGER NOT NULL,
ADD COLUMN     "redraftValue" INTEGER NOT NULL;

-- CreateTable
CREATE TABLE "DraftCombine" (
    "nbaId" INTEGER NOT NULL,
    "season" INTEGER NOT NULL,
    "heightNoShoes" DOUBLE PRECISION,
    "weight" DOUBLE PRECISION,
    "wingspan" DOUBLE PRECISION,
    "standingReach" DOUBLE PRECISION,
    "maxVertical" DOUBLE PRECISION,
    "laneAgility" DOUBLE PRECISION,
    "sprint" DOUBLE PRECISION,

    CONSTRAINT "DraftCombine_pkey" PRIMARY KEY ("nbaId")
);

-- CreateTable
CREATE TABLE "PickValueSnapshot" (
    "date" DATE NOT NULL,
    "profile" TEXT NOT NULL,
    "season" TEXT NOT NULL,
    "values" JSONB NOT NULL,

    CONSTRAINT "PickValueSnapshot_pkey" PRIMARY KEY ("date","profile","season")
);
