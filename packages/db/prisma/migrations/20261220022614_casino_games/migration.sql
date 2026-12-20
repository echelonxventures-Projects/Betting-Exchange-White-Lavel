-- CreateTable
CREATE TABLE "game_catalog" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "rtp" INTEGER NOT NULL,
    "minBet" BIGINT NOT NULL DEFAULT 100,
    "maxBet" BIGINT NOT NULL DEFAULT 1000000,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "game_catalog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "game_sessions" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "gameId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "betAmount" BIGINT NOT NULL,
    "winAmount" BIGINT NOT NULL DEFAULT 0,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "roundId" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endedAt" TIMESTAMP(3),
    "settledAt" TIMESTAMP(3),
    "metadata" JSONB,

    CONSTRAINT "game_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "game_catalog_tenantId_category_isActive_idx" ON "game_catalog"("tenantId", "category", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "game_catalog_tenantId_provider_name_key" ON "game_catalog"("tenantId", "provider", "name");

-- CreateIndex
CREATE INDEX "game_sessions_tenantId_userId_status_idx" ON "game_sessions"("tenantId", "userId", "status");

-- CreateIndex
CREATE INDEX "game_sessions_gameId_status_idx" ON "game_sessions"("gameId", "status");

-- AddForeignKey
ALTER TABLE "game_catalog" ADD CONSTRAINT "game_catalog_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "game_sessions" ADD CONSTRAINT "game_sessions_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "game_sessions" ADD CONSTRAINT "game_sessions_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "game_sessions" ADD CONSTRAINT "game_sessions_gameId_fkey" FOREIGN KEY ("gameId") REFERENCES "game_catalog"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
