import type { PrismaClient } from "@prisma/client";
import type { Prisma } from "@prisma/client";

/**
 * Unified provider registry — infinite extensibility.
 *
 * A provider CATEGORY (type) is a free-form string: "PAYMENT", "KYC", "GAME",
 * "SMS", "IDENTITY", or ANY new category an operator invents. Within each
 * category, unlimited provider instances can be configured through the admin
 * UI (or API) — no code change and no schema migration required.
 *
 * Each category can have a typed adapter interface (Payment/KYC/Game below).
 * Categories without a registered adapter still work: their config is stored
 * and usable by integrations reading the raw config (config-driven adapters).
 *
 * Built-in adapters are sandbox (mock) implementations for local dev and
 * tests. Production adapters plug into the same factory: register them under
 * a provider name and tenants pick them in the UI.
 */

// ---------- Typed adapter interfaces (for the built-in categories) ----------

export interface PaymentProvider {
  /** Create a deposit order (returns provider's transaction ID and redirect URL). */
  createDeposit(params: {
    tenantId: string;
    userId: string;
    amount: bigint; // minor units
    currency: string;
  }): Promise<{ providerTxId: string; redirectUrl: string }>;

  /** Verify a deposit callback (webhook or redirect) and return the verified amount. */
  verifyDeposit(params: {
    providerTxId: string;
    signature: string;
  }): Promise<{ valid: boolean; amount: bigint }>;

  /** Create a withdrawal request. */
  createWithdrawal(params: {
    tenantId: string;
    userId: string;
    amount: bigint;
    currency: string;
    accountDetails: Record<string, unknown>; // bank account, UPI ID, etc.
  }): Promise<{ providerTxId: string; status: "PENDING" | "PROCESSING" | "COMPLETED" | "FAILED" }>;
}

export interface KycProvider {
  /** Start KYC verification for a user (returns a verification URL or session ID). */
  startKyc(params: {
    tenantId: string;
    userId: string;
    docType: string; // "aadhaar", "pan", "passport", etc.
    docNumber: string;
  }): Promise<{ verificationId: string; verificationUrl?: string }>;

  /** Check KYC verification status. */
  checkKycStatus(params: {
    verificationId: string;
  }): Promise<{ status: "PENDING" | "APPROVED" | "REJECTED"; reason?: string }>;
}

export interface GameProvider {
  /** Get available games from this provider. */
  getGames(params: {
    tenantId: string;
  }): Promise<Array<{ gameId: string; name: string; category: string; thumbnailUrl?: string }>>;

  /** Start a game session (returns a session token and launch URL). */
  startSession(params: {
    tenantId: string;
    userId: string;
    gameId: string;
    balance: bigint; // minor units
    currency: string;
  }): Promise<{ sessionToken: string; launchUrl: string }>;

  /** Get game session result (win/loss amount). */
  getSessionResult(params: {
    sessionToken: string;
  }): Promise<{ status: "IN_PROGRESS" | "COMPLETED"; winAmount: bigint }>;
}

// ---------- Sandbox (Mock) Adapters ----------

/**
 * Sandbox payment provider — accepts all deposits instantly, approves all withdrawals.
 * For local dev and integration tests only.
 */
export class SandboxPaymentProvider implements PaymentProvider {
  async createDeposit(params: { tenantId: string; userId: string; amount: bigint; currency: string }) {
    return {
      providerTxId: `sandbox-deposit-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      redirectUrl: `/api/providers/payment/sandbox/callback?txId=sandbox&amount=${params.amount}`,
    };
  }

  async verifyDeposit(params: { providerTxId: string; signature: string }) {
    // Sandbox: accept any deposit. Parse amount from txId if possible.
    return { valid: true, amount: 1000n }; // mock amount
  }

  async createWithdrawal(params: {
    tenantId: string;
    userId: string;
    amount: bigint;
    currency: string;
    accountDetails: Record<string, unknown>;
  }) {
    // Sandbox: approve instantly.
    return {
      providerTxId: `sandbox-withdrawal-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      status: "COMPLETED" as const,
    };
  }
}

/**
 * Sandbox KYC provider — approves all KYC checks instantly.
 */
export class SandboxKycProvider implements KycProvider {
  async startKyc(params: { tenantId: string; userId: string; docType: string; docNumber: string }) {
    return {
      verificationId: `sandbox-kyc-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      verificationUrl: undefined,
    };
  }

  async checkKycStatus(params: { verificationId: string }) {
    // Sandbox: approve all.
    return { status: "APPROVED" as const };
  }
}

/**
 * Sandbox game provider — returns mock games and instant session results.
 */
export class SandboxGameProvider implements GameProvider {
  async getGames(params: { tenantId: string }) {
    return [
      { gameId: "slots-1", name: "Lucky Slots", category: "Slots" },
      { gameId: "roulette-1", name: "European Roulette", category: "Table" },
      { gameId: "blackjack-1", name: "Classic Blackjack", category: "Table" },
    ];
  }

  async startSession(params: { tenantId: string; userId: string; gameId: string; balance: bigint; currency: string }) {
    return {
      sessionToken: `sandbox-session-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      launchUrl: `/api/providers/game/sandbox/play?gameId=${params.gameId}`,
    };
  }

  async getSessionResult(params: { sessionToken: string }) {
    // Sandbox: random win/loss between -100 and +100.
    const winAmount = BigInt(Math.floor(Math.random() * 201) - 100);
    return {
      status: "COMPLETED" as const,
      winAmount,
    };
  }
}

// ---------- Dynamic adapter registry ----------

/**
 * Factory signature: any adapter, typed or config-driven, is created from the
 * tenant's config row. New provider names/categories need NO schema change —
 * they are configured through the UI and (optionally) a new factory registered
 * here in code for real API integrations.
 */
export type ProviderFactory<T = unknown> = (config: Record<string, unknown>) => T;

/** registry[type][providerName] -> factory. Built-ins registered below. */
const adapterRegistry = new Map<string, Map<string, ProviderFactory>>();

function registerFactory(type: string, provider: string, factory: ProviderFactory): void {
  const t = type.toUpperCase();
  if (!adapterRegistry.has(t)) adapterRegistry.set(t, new Map());
  adapterRegistry.get(t)!.set(provider, factory);
}

// Built-in sandbox adapters for the typed categories.
registerFactory("PAYMENT", "sandbox", () => new SandboxPaymentProvider());
registerFactory("KYC", "sandbox", () => new SandboxKycProvider());
registerFactory("GAME", "sandbox", () => new SandboxGameProvider());

/**
 * Register a production adapter factory at runtime (e.g. from an integration
 * module): registerAdapterFactory("PAYMENT", "razorpay", (cfg) => new RazorpayProvider(cfg)).
 * After registration the provider appears in the admin UI's list of
 * installable providers for that type — tenants configure it in the UI.
 */
export function registerAdapterFactory<T>(type: string, provider: string, factory: ProviderFactory<T>): void {
  registerFactory(type, provider, factory as ProviderFactory);
}

/** List provider names that have code-level adapters, optionally per type. */
export function listRegisteredProviders(type?: string): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const [t, providers] of adapterRegistry) {
    if (type && t !== type.toUpperCase()) continue;
    out[t] = [...providers.keys()];
  }
  return out;
}

/** True if the provider name has a registered adapter factory. */
export function hasAdapter(type: string, provider: string): boolean {
  return adapterRegistry.get(type.toUpperCase())?.has(provider) ?? false;
}

// ---------- Unified config CRUD helpers ----------

export interface ProviderConfigRow {
  id: string;
  tenantId: string;
  type: string;
  provider: string;
  isActive: boolean;
  config: Prisma.JsonValue;
  createdAt: Date;
  updatedAt: Date;
}

/** List all configured providers for a tenant, optionally filtered by type. */
export async function listProviders(
  db: PrismaClient,
  tenantId: string,
  type?: string,
): Promise<ProviderConfigRow[]> {
  return db.providerConfig.findMany({
    where: {
      tenantId,
      ...(type ? { type: type.toUpperCase() } : {}),
    },
    orderBy: [{ type: "asc" }, { provider: "asc" }],
  }) as Promise<ProviderConfigRow[]>;
}

/**
 * Create or update a provider config (upsert on tenantId+type+provider).
 * `type` and `provider` are free-form: any new combination is valid.
 */
export async function upsertProvider(
  db: PrismaClient,
  params: {
    tenantId: string;
    type: string;
    provider: string;
    config: Record<string, unknown>;
    isActive: boolean;
  },
): Promise<{ created: boolean; row: ProviderConfigRow }> {
  const type = params.type.toUpperCase();
  const provider = params.provider;

  const existing = await db.providerConfig.findUnique({
    where: {
      tenantId_type_provider: {
        tenantId: params.tenantId,
        type,
        provider,
      },
    },
  });

  if (existing) {
    const updated = await db.providerConfig.update({
      where: { id: existing.id },
      data: {
        config: params.config as Prisma.InputJsonValue,
        isActive: params.isActive,
      },
    });
    return { created: false, row: updated as ProviderConfigRow };
  }

  const created = await db.providerConfig.create({
    data: {
      tenantId: params.tenantId,
      type,
      provider,
      config: params.config as Prisma.InputJsonValue,
      isActive: params.isActive,
    },
  });
  return { created: true, row: created as ProviderConfigRow };
}

/** Delete a provider config by id (tenant-scoped by caller). */
export async function deleteProvider(db: PrismaClient, id: string): Promise<boolean> {
  const res = await db.providerConfig.deleteMany({ where: { id } });
  return res.count > 0;
}

// ---------- Typed provider resolution ----------

/**
 * Resolve the typed adapter for a category+provider.
 * 1. If an active config exists for (tenantId, type, provider) and the
 *    provider has a registered factory, instantiate from its config.
 * 2. Otherwise fall back to the first active config of that type with an
 *    adapter, or the built-in sandbox.
 */
async function resolveAdapter<T>(
  db: PrismaClient,
  tenantId: string,
  type: string,
  provider: string,
  sandbox: T,
): Promise<T> {
  const wanted = await db.providerConfig.findFirst({
    where: { tenantId, type: type.toUpperCase(), provider, isActive: true },
  });
  if (wanted) {
    const factory = adapterRegistry.get(type.toUpperCase())?.get(wanted.provider);
    if (factory) return factory(wanted.config as Record<string, unknown>) as T;
  }
  // Fall back: first active provider of this type that has an adapter.
  const configs = await db.providerConfig.findMany({
    where: { tenantId, type: type.toUpperCase(), isActive: true },
    orderBy: { createdAt: "asc" },
  });
  for (const c of configs) {
    const factory = adapterRegistry.get(type.toUpperCase())?.get(c.provider);
    if (factory) return factory(c.config as Record<string, unknown>) as T;
  }
  return sandbox;
}

/** Get the configured PAYMENT provider adapter for a tenant. */
export async function getPaymentProvider(
  db: PrismaClient,
  tenantId: string,
  provider = "sandbox",
): Promise<PaymentProvider> {
  return resolveAdapter<PaymentProvider>(db, tenantId, "PAYMENT", provider, new SandboxPaymentProvider());
}

/** Get the configured KYC provider adapter for a tenant. */
export async function getKycProvider(
  db: PrismaClient,
  tenantId: string,
  provider = "sandbox",
): Promise<KycProvider> {
  return resolveAdapter<KycProvider>(db, tenantId, "KYC", provider, new SandboxKycProvider());
}

/** Get the configured GAME provider adapter for a tenant. */
export async function getGameProvider(
  db: PrismaClient,
  tenantId: string,
  provider = "sandbox",
): Promise<GameProvider> {
  return resolveAdapter<GameProvider>(db, tenantId, "GAME", provider, new SandboxGameProvider());
}

/**
 * Read the raw config of any provider (typed or config-driven) — lets
 * integrations for categories without a code adapter (SMS, IDENTITY, …)
 * work purely from UI configuration.
 */
export async function getProviderConfig(
  db: PrismaClient,
  tenantId: string,
  type: string,
  provider?: string,
): Promise<Record<string, unknown> | null> {
  const row = await db.providerConfig.findFirst({
    where: {
      tenantId,
      type: type.toUpperCase(),
      isActive: true,
      ...(provider ? { provider } : {}),
    },
    orderBy: { createdAt: "asc" },
  });
  return (row?.config as Record<string, unknown>) ?? null;
}