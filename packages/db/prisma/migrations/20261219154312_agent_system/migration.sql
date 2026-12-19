-- CreateEnum
CREATE TYPE "AgentCreditKind" AS ENUM ('PLAYER_DEPOSIT_CREDIT', 'PLAYER_WITHDRAWAL_DEBIT', 'COMMISSION_EARNED');

-- AlterEnum
ALTER TYPE "UserRole" ADD VALUE 'AGENT';

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "agentId" TEXT;

-- CreateTable
CREATE TABLE "agent_profiles" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "agentCode" TEXT NOT NULL,
    "parentAgentId" TEXT,
    "commissionRate" BIGINT NOT NULL DEFAULT 200,
    "tier" INTEGER NOT NULL DEFAULT 1,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "agent_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "agent_credit_entries" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "agentId" TEXT NOT NULL,
    "playerId" TEXT NOT NULL,
    "kind" "AgentCreditKind" NOT NULL,
    "amount" BIGINT NOT NULL,
    "referenceId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "agent_credit_entries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "agent_profiles_userId_key" ON "agent_profiles"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "agent_profiles_agentCode_key" ON "agent_profiles"("agentCode");

-- CreateIndex
CREATE INDEX "agent_profiles_parentAgentId_idx" ON "agent_profiles"("parentAgentId");

-- CreateIndex
CREATE INDEX "agent_credit_entries_tenantId_agentId_createdAt_idx" ON "agent_credit_entries"("tenantId", "agentId", "createdAt");

-- CreateIndex
CREATE INDEX "agent_credit_entries_tenantId_playerId_idx" ON "agent_credit_entries"("tenantId", "playerId");

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_agentId_fkey" FOREIGN KEY ("agentId") REFERENCES "agent_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agent_profiles" ADD CONSTRAINT "agent_profiles_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agent_profiles" ADD CONSTRAINT "agent_profiles_parentAgentId_fkey" FOREIGN KEY ("parentAgentId") REFERENCES "agent_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agent_credit_entries" ADD CONSTRAINT "agent_credit_entries_agentId_fkey" FOREIGN KEY ("agentId") REFERENCES "agent_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
