-- Open Road · Уральск — начальная миграция (только стандартные типы PostgreSQL, без расширений)

-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "QualityTier" AS ENUM ('EXCELLENT', 'GOOD', 'POOR', 'CRITICAL');

-- CreateTable
CREATE TABLE "RoadNode" (
    "id" TEXT NOT NULL,
    "lat" DOUBLE PRECISION NOT NULL,
    "lng" DOUBLE PRECISION NOT NULL,

    CONSTRAINT "RoadNode_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RoadSegment" (
    "id" TEXT NOT NULL,
    "osmWayId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "highwayType" TEXT NOT NULL,
    "startNodeId" TEXT NOT NULL,
    "endNodeId" TEXT NOT NULL,
    "oneway" BOOLEAN NOT NULL DEFAULT false,
    "lengthMeters" DOUBLE PRECISION NOT NULL,
    "coordinates" JSONB NOT NULL,
    "qualityScore" INTEGER NOT NULL,
    "qualityTier" "QualityTier" NOT NULL,
    "surfaceNote" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RoadSegment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RoadReport" (
    "id" TEXT NOT NULL,
    "segmentId" TEXT NOT NULL,
    "score" INTEGER NOT NULL,
    "comment" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RoadReport_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "RoadSegment_osmWayId_idx" ON "RoadSegment"("osmWayId");

-- CreateIndex
CREATE INDEX "RoadSegment_qualityTier_idx" ON "RoadSegment"("qualityTier");

-- CreateIndex
CREATE INDEX "RoadSegment_startNodeId_idx" ON "RoadSegment"("startNodeId");

-- CreateIndex
CREATE INDEX "RoadSegment_endNodeId_idx" ON "RoadSegment"("endNodeId");

-- CreateIndex
CREATE INDEX "RoadSegment_updatedAt_idx" ON "RoadSegment"("updatedAt");

-- CreateIndex
CREATE INDEX "RoadReport_segmentId_createdAt_idx" ON "RoadReport"("segmentId", "createdAt");

-- AddForeignKey
ALTER TABLE "RoadSegment" ADD CONSTRAINT "RoadSegment_startNodeId_fkey" FOREIGN KEY ("startNodeId") REFERENCES "RoadNode"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RoadSegment" ADD CONSTRAINT "RoadSegment_endNodeId_fkey" FOREIGN KEY ("endNodeId") REFERENCES "RoadNode"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RoadReport" ADD CONSTRAINT "RoadReport_segmentId_fkey" FOREIGN KEY ("segmentId") REFERENCES "RoadSegment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Целостность оценок (Prisma не управляет CHECK-ограничениями, но и не считает их дрейфом)
ALTER TABLE "RoadSegment" ADD CONSTRAINT "RoadSegment_qualityScore_check" CHECK ("qualityScore" BETWEEN 0 AND 100);
ALTER TABLE "RoadSegment" ADD CONSTRAINT "RoadSegment_lengthMeters_check" CHECK ("lengthMeters" >= 0);
ALTER TABLE "RoadReport" ADD CONSTRAINT "RoadReport_score_check" CHECK ("score" BETWEEN 0 AND 100);
