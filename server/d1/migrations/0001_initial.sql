CREATE TABLE "XqdQuiz_User" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "name" TEXT NOT NULL,
  "phone" TEXT NOT NULL,
  "school" TEXT NOT NULL,
  "grade" TEXT NOT NULL,
  "className" TEXT,
  "isExpert" INTEGER NOT NULL DEFAULT 0 CHECK ("isExpert" IN (0, 1)),
  "createdAt" TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "updatedAt" TEXT NOT NULL
);

CREATE TABLE "XqdQuiz_LicenseCode" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "code" TEXT NOT NULL,
  "type" TEXT NOT NULL CHECK ("type" IN ('PAID_5', 'UNLIMITED_1Y', 'PK_SPECIAL', 'ADMIN')),
  "remaining" INTEGER NOT NULL CHECK (typeof("remaining") = 'integer' AND "remaining" >= 0),
  "isUsed" INTEGER NOT NULL DEFAULT 0 CHECK ("isUsed" IN (0, 1)),
  "userId" TEXT,
  "activatedAt" TEXT,
  "expiresAt" TEXT,
  "createdAt" TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "updatedAt" TEXT NOT NULL,
  CONSTRAINT "XqdQuiz_LicenseCode_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "XqdQuiz_User"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE TABLE "XqdQuiz_PracticeRecord" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "userId" TEXT NOT NULL,
  "licenseCodeId" TEXT,
  "track" TEXT NOT NULL CHECK ("track" IN ('TRACK1', 'TRACK2', 'TRACK3', 'PK')),
  "studentGroup" TEXT NOT NULL CHECK ("studentGroup" IN ('PRIMARY', 'JUNIOR')),
  "score" REAL NOT NULL,
  "totalScore" REAL NOT NULL,
  "questionCount" INTEGER NOT NULL,
  "durationSec" INTEGER,
  "resultSummary" TEXT CHECK ("resultSummary" IS NULL OR json_valid("resultSummary")),
  "createdAt" TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  CONSTRAINT "XqdQuiz_PracticeRecord_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "XqdQuiz_User"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "XqdQuiz_User_phone_key" ON "XqdQuiz_User"("phone");
CREATE UNIQUE INDEX "XqdQuiz_LicenseCode_code_key" ON "XqdQuiz_LicenseCode"("code");
CREATE INDEX "XqdQuiz_User_createdAt_idx" ON "XqdQuiz_User"("createdAt", "id");
CREATE INDEX "XqdQuiz_LicenseCode_createdAt_idx" ON "XqdQuiz_LicenseCode"("createdAt", "id");
CREATE INDEX "XqdQuiz_LicenseCode_userId_createdAt_idx" ON "XqdQuiz_LicenseCode"("userId", "createdAt");
CREATE INDEX "XqdQuiz_PracticeRecord_createdAt_idx" ON "XqdQuiz_PracticeRecord"("createdAt", "id");
CREATE INDEX "XqdQuiz_PracticeRecord_userId_createdAt_idx" ON "XqdQuiz_PracticeRecord"("userId", "createdAt");
CREATE INDEX "XqdQuiz_PracticeRecord_track_createdAt_idx" ON "XqdQuiz_PracticeRecord"("track", "createdAt");
