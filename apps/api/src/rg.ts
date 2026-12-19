import type { FastifyInstance } from "fastify";
import type { PrismaClient } from "@prisma/client";
import { Prisma } from "@prisma/client";
import { rgProfileSchema } from "@betx/contracts";
import { makeAuthGuard } from "./tenant.js";
import { makeRoleGuard, audit } from "./roles.js";

/**
 * Responsible-gaming surface:
 *   - Player: GET/PUT /rg/limits (read/update own profile)
 *   - Admin:  GET /admin/rg/limits — list all profiles; PUT to enforce a limit on a user
 *   - Enforcement: `checkRgLimits` called before deposit and order placement
 */

export async function rgRoutes(app: FastifyInstance, db: PrismaClient): Promise<void> {
  const requireAuth = makeAuthGuard(db);
  const requireAdmin = makeRoleGuard(db, ["ADMIN"]);
  const requireStaff = makeRoleGuard(db, ["ADMIN", "MODERATOR"]);

  // ---- Player self-service ----

  app.get("/rg/limits", { preHandler: requireAuth }, async (req, reply) => {
    const profile = await db.responsibleGamingProfile.findFirst({
      where: { userId: req.userId! },
    });
    if (!profile) {
      return reply.status(404).send({ error: { code: "NOT_FOUND", message: "No RG profile found" } });
    }
    return reply.send(mapProfile(profile));
  });

  app.put<{ Body: unknown }>("/rg/limits", { preHandler: requireAuth }, async (req, reply) => {
    const parsed = rgProfileSchema.partial().safeParse(req.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: { code: "VALIDATION", message: parsed.error.issues[0]?.message ?? "Invalid RG limit" } });
    }
    // Players may tighten their own protection: reality-check cadence and cool-off.
    // They may NOT set/remove self-exclusion (that requires the admin path) nor raise limits.
    const update: Record<string, unknown> = {};
    if (parsed.data.realityCheckMinutes !== undefined) {
      update.realityCheckMinutes = parsed.data.realityCheckMinutes;
    }
    if (parsed.data.coolOffUntil !== undefined && parsed.data.coolOffUntil !== null) {
      update.coolOffUntil = new Date(parsed.data.coolOffUntil);
    }
    if (Object.keys(update).length === 0) {
      return reply.status(400).send({ error: { code: "VALIDATION", message: "Nothing to update: players can set realityCheckMinutes and coolOffUntil only" } });
    }
    // Player cannot remove self-exclusion early — that requires admin.
    await db.responsibleGamingProfile.upsert({
      where: { userId: req.userId! },
      create: { userId: req.userId!, ...update } as never,
      update: update as never,
    });
    const profile = await db.responsibleGamingProfile.findFirstOrThrow({ where: { userId: req.userId! } });
    return reply.send(mapProfile(profile));
  });

  // ---- Admin ----

  app.get("/admin/rg/limits", { preHandler: requireStaff }, async (req, reply) => {
    const profiles = await db.responsibleGamingProfile.findMany({
      where: { user: { tenantId: req.tenant!.tenantId } },
      include: { user: { select: { id: true, username: true, status: true } } },
      orderBy: { updatedAt: "desc" },
    });
    return reply.send({ profiles: profiles.map((p) => ({ ...mapProfile(p), user: p.user })) });
  });

  app.put<{ Body: unknown }>("/admin/rg/limits/:userId", { preHandler: requireAdmin }, async (req, reply) => {
    const { userId } = req.params as { userId: string };
    const target = await db.user.findFirst({ where: { id: userId, tenantId: req.tenant!.tenantId } });
    if (!target) return reply.status(404).send({ error: { code: "NOT_FOUND", message: "User not found" } });

    const parsed = rgProfileSchema.partial().safeParse(req.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: { code: "VALIDATION", message: parsed.error.issues[0]?.message ?? "Invalid RG limit" } });
    }
    // Convert ISO date strings to Date objects for Prisma.
    const update: Record<string, unknown> = { ...parsed.data };
    if (update.coolOffUntil !== undefined && update.coolOffUntil !== null) {
      update.coolOffUntil = new Date(update.coolOffUntil as string);
    }
    if (update.selfExcludedUntil !== undefined && update.selfExcludedUntil !== null) {
      update.selfExcludedUntil = new Date(update.selfExcludedUntil as string);
    }
    // Admin can also re-activate a voluntarily excluded user early.
    await db.responsibleGamingProfile.upsert({
      where: { userId: target.id },
      create: { userId: target.id, ...update } as never,
      update: update as never,
    });
    await audit(db, {
      tenantId: req.tenant!.tenantId,
      actorId: req.userId!,
      actorRole: req.userRole!,
      action: "RG_LIMITS_UPDATED",
      targetType: "User",
      targetId: target.id,
      payload: update,
      ipAddress: req.ip,
    });
    const profile = await db.responsibleGamingProfile.findFirstOrThrow({ where: { userId: target.id } });
    return reply.send(mapProfile(profile));
  });
}

// ---- Enforcement (called from wallet.ts and exchange.ts / engine.ts) ----

export interface RgEnforcementError {
  code: string;
  message: string;
}

/**
 * Check responsible-gaming limits before a financial action.
 * Returns null if everything passes, or an error object if a limit is breached.
 */
export async function checkRgLimits(
  db: PrismaClient,
  userId: string,
  action: { type: "DEPOSIT" | "WAGER"; amount: bigint },
): Promise<RgEnforcementError | null> {
  const profile = await db.responsibleGamingProfile.findFirst({ where: { userId } });
  if (!profile) return null; // No limits set means no restriction.

  const now = new Date();

  // Self-exclusion
  if (profile.selfExcludedPermanently) {
    return { code: "SELF_EXCLUDED", message: "Your account is permanently self-excluded" };
  }
  if (profile.selfExcludedUntil && now < profile.selfExcludedUntil) {
    return { code: "SELF_EXCLUDED", message: `Your account is self-excluded until ${profile.selfExcludedUntil.toISOString()}` };
  }
  if (profile.coolOffUntil && now < profile.coolOffUntil) {
    return { code: "COOL_OFF", message: `Your account is in a cool-off period until ${profile.coolOffUntil.toISOString()}` };
  }

  if (action.type === "DEPOSIT") {
    if (profile.depositLimit !== null) {
      // Sum all deposits today.
      const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      const depositsAgg = await db.transaction.aggregate({
        where: {
          userId,
          type: "DEPOSIT",
          status: "COMPLETED",
          createdAt: { gte: today },
        },
        _sum: { amount: true },
      });
      const sum = depositsAgg._sum.amount ?? 0n;
      if (sum + action.amount > profile.depositLimit) {
        return {
          code: "DEPOSIT_LIMIT_EXCEEDED",
          message: `Deposit of ${action.amount} would exceed daily deposit limit of ${profile.depositLimit}`,
        };
      }
    }
  }

  if (action.type === "WAGER") {
    if (profile.wagerLimit !== null) {
      // Total unmatched stake (exposure) plus the new stake.
      const ordersAgg = await db.order.aggregate({
        where: {
          userId,
          status: { in: ["PENDING", "PARTIAL"] },
        },
        _sum: { unmatchedStake: true },
      });
      const existingExposure = ordersAgg._sum.unmatchedStake ?? 0n;
      if (existingExposure + action.amount > profile.wagerLimit) {
        return {
          code: "WAGER_LIMIT_EXCEEDED",
          message: `Total wager exposure would exceed limit of ${profile.wagerLimit}`,
        };
      }
    }
    if (profile.lossLimit !== null) {
      // Sum realised losses today (absolute value of profitLoss for LOST bets).
      const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      const lostBets = await db.bet.findMany({
        where: {
          userId,
          status: "LOST",
          settledAt: { gte: today },
          profitLoss: { not: null },
        },
        select: { profitLoss: true },
      });
      const realisedLoss = lostBets.reduce((acc, b) => acc + (b.profitLoss !== null ? -b.profitLoss : 0n), 0n);
      // Rough proxy: the action amount represents additional exposure that may become loss.
      if (realisedLoss + action.amount > profile.lossLimit) {
        return {
          code: "LOSS_LIMIT_EXCEEDED",
          message: `Realised daily losses would exceed limit of ${profile.lossLimit}`,
        };
      }
    }
  }

  return null;
}

// ---- Helpers ----

function mapProfile(p: {
  id: string;
  depositLimit: bigint | null;
  lossLimit: bigint | null;
  wagerLimit: bigint | null;
  sessionLimitMinutes: number | null;
  realityCheckMinutes: number;
  coolOffUntil: Date | null;
  selfExcludedUntil: Date | null;
  selfExcludedPermanently: boolean;
  updatedAt: Date;
}): {
  depositLimit: string | null;
  lossLimit: string | null;
  wagerLimit: string | null;
  sessionLimitMinutes: number | null;
  realityCheckMinutes: number;
  coolOffUntil: string | null;
  selfExcludedUntil: string | null;
  selfExcludedPermanently: boolean;
} {
  return {
    depositLimit: p.depositLimit?.toString() ?? null,
    lossLimit: p.lossLimit?.toString() ?? null,
    wagerLimit: p.wagerLimit?.toString() ?? null,
    sessionLimitMinutes: p.sessionLimitMinutes,
    realityCheckMinutes: p.realityCheckMinutes,
    coolOffUntil: p.coolOffUntil?.toISOString() ?? null,
    selfExcludedUntil: p.selfExcludedUntil?.toISOString() ?? null,
    selfExcludedPermanently: p.selfExcludedPermanently,
  };
}