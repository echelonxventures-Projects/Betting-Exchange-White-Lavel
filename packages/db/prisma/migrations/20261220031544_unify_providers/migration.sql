/*
  Replace 3 hardcoded provider models (payment_provider_configs,
  kyc_provider_configs, game_provider_configs) with a single unified
  provider_configs table keyed by (tenantId, type, provider).

  `type` and `provider` are free-form TEXT: new provider CATEGORIES
  and new providers within a category are created at runtime through
  the admin UI — no enum, no schema migration, truly unlimited.

  Existing data is migrated automatically.
*/

-- CreateTable
CREATE TABLE "provider_configs" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "config" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "provider_configs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "provider_configs_tenantId_type_isActive_idx" ON "provider_configs"("tenantId", "type", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "provider_configs_tenantId_type_provider_key" ON "provider_configs"("tenantId", "type", "provider");

-- Migrate existing payment providers
INSERT INTO "provider_configs" ("id", "tenantId", "type", "provider", "isActive", "config", "createdAt", "updatedAt")
SELECT id, "tenantId", 'PAYMENT', provider, "isActive", config, "createdAt", "updatedAt"
FROM "payment_provider_configs";

-- Migrate existing KYC providers
INSERT INTO "provider_configs" ("id", "tenantId", "type", "provider", "isActive", "config", "createdAt", "updatedAt")
SELECT id, "tenantId", 'KYC', provider, "isActive", config, "createdAt", "updatedAt"
FROM "kyc_provider_configs";

-- Migrate existing game providers
INSERT INTO "provider_configs" ("id", "tenantId", "type", "provider", "isActive", "config", "createdAt", "updatedAt")
SELECT id, "tenantId", 'GAME', provider, "isActive", config, "createdAt", "updatedAt"
FROM "game_provider_configs";

-- DropForeignKey
ALTER TABLE "game_provider_configs" DROP CONSTRAINT "game_provider_configs_tenantId_fkey";
ALTER TABLE "kyc_provider_configs" DROP CONSTRAINT "kyc_provider_configs_tenantId_fkey";
ALTER TABLE "payment_provider_configs" DROP CONSTRAINT "payment_provider_configs_tenantId_fkey";

-- DropTable
DROP TABLE "game_provider_configs";
DROP TABLE "kyc_provider_configs";
DROP TABLE "payment_provider_configs";

-- AddForeignKey
ALTER TABLE "provider_configs" ADD CONSTRAINT "provider_configs_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;