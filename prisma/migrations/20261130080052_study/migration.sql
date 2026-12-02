-- CreateTable
CREATE TABLE "StudyCampaign" (
    "code" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StudyCampaign_pkey" PRIMARY KEY ("code")
);

-- CreateTable
CREATE TABLE "StudyRun" (
    "id" TEXT NOT NULL,
    "campaignCode" TEXT NOT NULL,
    "manualFirst" BOOLEAN NOT NULL,
    "age" TEXT NOT NULL,
    "experience" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "manualStartedAt" TIMESTAMP(3),
    "manualFinishedAt" TIMESTAMP(3),
    "appStartedAt" TIMESTAMP(3),
    "appFinishedAt" TIMESTAMP(3),
    "manualExtra" TEXT,
    "manualMissing" TEXT,
    "sus" INTEGER[],
    "comment" TEXT,
    "phoneAgent" TEXT,
    "finishedAt" TIMESTAMP(3),
    "excluded" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "StudyRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StudyEvent" (
    "id" BIGSERIAL NOT NULL,
    "runId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "phase" TEXT NOT NULL,
    "code" TEXT,
    "result" TEXT,
    "manual" BOOLEAN NOT NULL DEFAULT false,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StudyEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "StudyRun_campaignCode_startedAt_idx" ON "StudyRun"("campaignCode", "startedAt");

-- CreateIndex
CREATE INDEX "StudyEvent_runId_at_idx" ON "StudyEvent"("runId", "at");

-- AddForeignKey
ALTER TABLE "StudyRun" ADD CONSTRAINT "StudyRun_campaignCode_fkey" FOREIGN KEY ("campaignCode") REFERENCES "StudyCampaign"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudyEvent" ADD CONSTRAINT "StudyEvent_runId_fkey" FOREIGN KEY ("runId") REFERENCES "StudyRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;
