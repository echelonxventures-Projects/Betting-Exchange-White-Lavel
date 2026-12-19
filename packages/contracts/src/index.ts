import { z } from "zod";

// ---------- Shared primitives ----------

export const tenantSlugSchema = z
  .string()
  .min(2)
  .max(63)
  .regex(/^[a-z0-9][a-z0-9-]*[a-z0-9]$/, "Tenant slug must be lowercase alphanumeric with dashes");

export const usernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9_]{3,24}$/, "Use 3 to 24 letters, numbers or underscores");

export const passwordSchema = z
  .string()
  .min(10, "Use at least 10 characters")
  .max(200, "Use at most 200 characters");

export const emailSchema = z.string().email().max(254).optional();

export const idempotencyKeySchema = z
  .string()
  .uuid()
  .optional();

// ---------- Auth ----------

export const registerRequestSchema = z.object({
  username: usernameSchema,
  password: passwordSchema,
  email: emailSchema,
  referralCode: z.string().trim().toLowerCase().max(40).optional(),
  agentCode: z.string().trim().max(40).optional(), // B2B agent code (not case-sensitive)
  ageConfirmed: z.literal(true, { message: "You must confirm you are 18 or older" }),
});
export type RegisterRequest = z.infer<typeof registerRequestSchema>;

export const loginRequestSchema = z.object({
  username: usernameSchema,
  password: z.string().min(1).max(200),
});
export type LoginRequest = z.infer<typeof loginRequestSchema>;

export interface AuthUser {
  id: string;
  tenantId: string;
  username: string;
  role: "PLAYER" | "AGENT" | "MODERATOR" | "ADMIN";
  status: string;
  createdAt: string;
}

export interface AuthResponse {
  user: AuthUser;
  token: string;
  expiresAt: string;
}

// ---------- Wallet ----------

export const walletSchema = z.object({
  id: z.string().uuid(),
  currency: z.string(),
  balance: z.string(), // integer minor units as string (BigInt-safe JSON)
  lockedBalance: z.string(),
  exposure: z.string(),
});
export type WalletDto = z.infer<typeof walletSchema>;

export const depositRequestSchema = z.object({
  amount: z.coerce.bigint().min(1n, "Amount must be positive").max(10_000_000_00n),
  reference: z.string().max(100).optional(),
  idempotencyKey: idempotencyKeySchema,
});
export type DepositRequest = z.infer<typeof depositRequestSchema>;

export const withdrawalRequestSchema = z.object({
  amount: z.coerce.bigint().min(1n, "Amount must be positive").max(10_000_000_00n),
  reference: z.string().max(100).optional(),
  idempotencyKey: idempotencyKeySchema,
});
export type WithdrawalRequest = z.infer<typeof withdrawalRequestSchema>;

export interface TransactionDto {
  id: string;
  type: string;
  status: string;
  amount: string;
  fee: string;
  currency: string;
  createdAt: string;
}

// ---------- Tenancy ----------

export const createTenantRequestSchema = z.object({
  slug: tenantSlugSchema,
  name: z.string().min(1).max(100),
  displayName: z.string().min(1).max(100),
  domains: z.array(z.string().regex(/^(localhost|[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+)$/i)).min(1).max(20),
  config: z.record(z.unknown()).default({}),
});
export type CreateTenantRequest = z.infer<typeof createTenantRequestSchema>;

export interface TenantDto {
  id: string;
  slug: string;
  name: string;
  displayName: string;
  isActive: boolean;
}

// ---------- Responsible Gaming ----------

export const rgProfileSchema = z.object({
  depositLimit: z.coerce.bigint().nonnegative().optional().nullable(),
  lossLimit: z.coerce.bigint().nonnegative().optional().nullable(),
  wagerLimit: z.coerce.bigint().nonnegative().optional().nullable(),
  sessionLimitMinutes: z.number().int().min(1).optional().nullable(),
  realityCheckMinutes: z.number().int().min(1).max(1440).optional(),
  coolOffUntil: z.string().datetime().optional().nullable(),
  selfExcludedUntil: z.string().datetime().optional().nullable(),
  selfExcludedPermanently: z.boolean().optional(),
});
export type RgProfileDto = z.infer<typeof rgProfileSchema>;

// ---------- Agent (B2B distribution) ----------

export const createAgentRequestSchema = z.object({
  userId: z.string().uuid(),
  commissionRate: z.coerce.bigint().min(1n).max(10_000n).optional(), // basis points (200 = 2%)
  parentAgentId: z.string().uuid().optional(),
  tier: z.number().int().min(1).max(100).optional(),
});
export type CreateAgentRequest = z.infer<typeof createAgentRequestSchema>;

export const updateAgentRequestSchema = z.object({
  commissionRate: z.coerce.bigint().min(1n).max(10_000n).optional(),
  isActive: z.boolean().optional(),
});
export type UpdateAgentRequest = z.infer<typeof updateAgentRequestSchema>;

// ---------- Errors ----------

export interface ApiError {
  error: {
    code: string;
    message: string;
  };
}