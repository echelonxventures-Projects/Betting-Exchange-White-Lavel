import type { PrismaClient } from "@prisma/client";

/**
 * Provider abstraction layer for Payment, KYC and Game providers.
 *
 * Each tenant can configure one or more external providers. This module
 * defines the provider interfaces and provides sandbox (mock) adapters
 * for local development and testing.
 *
 * Production adapters would live in separate modules (or external packages)
 * and implement the same interfaces, calling real provider APIs.
 */

// ---------- Payment Provider ----------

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

// ---------- KYC Provider ----------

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

// ---------- Game Provider ----------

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

// ---------- Provider registry ----------

/**
 * Get the configured payment provider for a tenant.
 * Falls back to the sandbox provider if no config exists.
 */
export async function getPaymentProvider(
  db: PrismaClient,
  tenantId: string,
): Promise<PaymentProvider> {
  const config = await db.paymentProviderConfig.findFirst({
    where: { tenantId, isActive: true },
  });
  if (!config) {
    return new SandboxPaymentProvider();
  }

  // In production, instantiate the real provider based on config.provider.
  // For now, all providers are sandboxed.
  return new SandboxPaymentProvider();
}

/**
 * Get the configured KYC provider for a tenant.
 * Falls back to the sandbox provider if no config exists.
 */
export async function getKycProvider(
  db: PrismaClient,
  tenantId: string,
): Promise<KycProvider> {
  const config = await db.kycProviderConfig.findFirst({
    where: { tenantId, isActive: true },
  });
  if (!config) {
    return new SandboxKycProvider();
  }

  // In production, instantiate the real provider based on config.provider.
  return new SandboxKycProvider();
}

/**
 * Get the configured game provider for a tenant.
 * Falls back to the sandbox provider if no config exists.
 */
export async function getGameProvider(
  db: PrismaClient,
  tenantId: string,
): Promise<GameProvider> {
  const config = await db.gameProviderConfig.findFirst({
    where: { tenantId, isActive: true },
  });
  if (!config) {
    return new SandboxGameProvider();
  }

  // In production, instantiate the real provider based on config.provider.
  return new SandboxGameProvider();
}