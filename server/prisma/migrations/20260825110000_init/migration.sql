-- CreateEnum
CREATE TYPE "LicenseType" AS ENUM ('PAID_5', 'UNLIMITED_1Y', 'PK_SPECIAL', 'ADMIN');

-- CreateEnum
CREATE TYPE "PracticeTrack" AS ENUM ('TRACK1', 'TRACK2', 'TRACK3', 'PK');

-- CreateEnum
CREATE TYPE "StudentGroup" AS ENUM ('PRIMARY', 'JUNIOR');

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "school" TEXT NOT NULL,
    "grade" TEXT NOT NULL,
    "className" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LicenseCode" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "type" "LicenseType" NOT NULL,
    "remaining" INTEGER NOT NULL,
    "isUsed" BOOLEAN NOT NULL DEFAULT false,
    "userId" TEXT,
    "activatedAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LicenseCode_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PracticeRecord" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "licenseCodeId" TEXT,
    "track" "PracticeTrack" NOT NULL,
    "studentGroup" "StudentGroup" NOT NULL,
    "score" DOUBLE PRECISION NOT NULL,
    "totalScore" DOUBLE PRECISION NOT NULL,
    "questionCount" INTEGER NOT NULL,
    "durationSec" INTEGER,
    "resultSummary" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PracticeRecord_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_phone_key" ON "User"("phone");

-- CreateIndex
CREATE UNIQUE INDEX "LicenseCode_code_key" ON "LicenseCode"("code");

-- CreateIndex
CREATE INDEX "PracticeRecord_userId_createdAt_idx" ON "PracticeRecord"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "PracticeRecord_track_createdAt_idx" ON "PracticeRecord"("track", "createdAt");

-- AddForeignKey
ALTER TABLE "LicenseCode" ADD CONSTRAINT "LicenseCode_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PracticeRecord" ADD CONSTRAINT "PracticeRecord_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
