import type { FastifyInstance } from "fastify";
import type { PrismaClient, Prisma } from "@prisma/client";
import { z } from "zod";
import { makeRoleGuard, audit } from "./roles.js";
import { getPaymentProvider, getKycProvider, getGameProvider } from "./providers.js";

/**
 * Provider abstraction routes:
 * - Admin configures payment/KYC/game providers per tenant.
 * - Players use them for deposits/withdrawals, KYC verification, game sessions.
 */

const configureProviderSchema = z.object({
  provider: z.string().min(1).max(50),
  config: z.record(z.union([z.string(), z.number(), z.boolean(), z.null(), z.array(z.unknown())])).default({}),
  isActive: z.boolean().default(true),
});

export async function providerRoutes(app: FastifyInstance, db: PrismaClient): Promise<void> {
  const requireAdmin = makeRoleGuard(db, ["ADMIN"]);

  // ---- Admin: configure providers ----

  app.put<{ Body: unknown }>(
    "/admin/providers/payment",
    { preHandler: requireAdmin },
    async (req, reply) => {
      const parsed = configureProviderSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.status(400).send({ error: { code: "VALIDATION", message: parsed.error.issues[0]?.message ?? "Invalid request" } });
      }

      const existing = await db.paymentProviderConfig.findUnique({
        where: {
          tenantId_provider: {
            tenantId: req.tenant!.tenantId,
            provider: parsed.data.provider,
          },
        },
      });

      if (existing) {
        const updated = await db.paymentProviderConfig.update({
          where: { id: existing.id },
          data: {
            config: parsed.data.config as Prisma.InputJsonValue,
            isActive: parsed.data.isActive,
          },
        });

        await audit(db, {
          tenantId: req.tenant!.tenantId,
          actorId: req.userId,
          actorRole: req.userRole,
          action: "PAYMENT_PROVIDER_UPDATED",
          targetType: "PaymentProviderConfig",
          targetId: updated.id,
          payload: { provider: updated.provider, isActive: updated.isActive },
          ipAddress: req.ip,
        });

        return reply.send(updated);
      }

      const created = await db.paymentProviderConfig.create({
        data: {
          tenantId: req.tenant!.tenantId,
          provider: parsed.data.provider,
          config: parsed.data.config as Prisma.InputJsonValue,
          isActive: parsed.data.isActive,
        },
      });

      await audit(db, {
        tenantId: req.tenant!.tenantId,
        actorId: req.userId,
        actorRole: req.userRole,
        action: "PAYMENT_PROVIDER_CONFIGURED",
        targetType: "PaymentProviderConfig",
        targetId: created.id,
        payload: { provider: created.provider, isActive: created.isActive },
        ipAddress: req.ip,
      });

      return reply.status(201).send(created);
    },
  );

  app.put<{ Body: unknown }>(
    "/admin/providers/kyc",
    { preHandler: requireAdmin },
    async (req, reply) => {
      const parsed = configureProviderSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.status(400).send({ error: { code: "VALIDATION", message: parsed.error.issues[0]?.message ?? "Invalid request" } });
      }

      const existing = await db.kycProviderConfig.findUnique({
        where: {
          tenantId_provider: {
            tenantId: req.tenant!.tenantId,
            provider: parsed.data.provider,
          },
        },
      });

      if (existing) {
        const updated = await db.kycProviderConfig.update({
          where: { id: existing.id },
          data: {
            config: parsed.data.config as Prisma.InputJsonValue,
            isActive: parsed.data.isActive,
          },
        });

        await audit(db, {
          tenantId: req.tenant!.tenantId,
          actorId: req.userId,
          actorRole: req.userRole,
          action: "KYC_PROVIDER_UPDATED",
          targetType: "KycProviderConfig",
          targetId: updated.id,
          payload: { provider: updated.provider, isActive: updated.isActive },
          ipAddress: req.ip,
        });

        return reply.send(updated);
      }

      const created = await db.kycProviderConfig.create({
        data: {
          tenantId: req.tenant!.tenantId,
          provider: parsed.data.provider,
          config: parsed.data.config as Prisma.InputJsonValue,
          isActive: parsed.data.isActive,
        },
      });

      await audit(db, {
        tenantId: req.tenant!.tenantId,
        actorId: req.userId,
        actorRole: req.userRole,
        action: "KYC_PROVIDER_CONFIGURED",
        targetType: "KycProviderConfig",
        targetId: created.id,
        payload: { provider: created.provider, isActive: created.isActive },
        ipAddress: req.ip,
      });

      return reply.status(201).send(created);
    },
  );

  app.put<{ Body: unknown }>(
    "/admin/providers/game",
    { preHandler: requireAdmin },
    async (req, reply) => {
      const parsed = configureProviderSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.status(400).send({ error: { code: "VALIDATION", message: parsed.error.issues[0]?.message ?? "Invalid request" } });
      }

      const existing = await db.gameProviderConfig.findUnique({
        where: {
          tenantId_provider: {
            tenantId: req.tenant!.tenantId,
            provider: parsed.data.provider,
          },
        },
      });

      if (existing) {
        const updated = await db.gameProviderConfig.update({
          where: { id: existing.id },
          data: {
            config: parsed.data.config as Prisma.InputJsonValue,
            isActive: parsed.data.isActive,
          },
        });

        await audit(db, {
          tenantId: req.tenant!.tenantId,
          actorId: req.userId,
          actorRole: req.userRole,
          action: "GAME_PROVIDER_UPDATED",
          targetType: "GameProviderConfig",
          targetId: updated.id,
          payload: { provider: updated.provider, isActive: updated.isActive },
          ipAddress: req.ip,
        });

        return reply.send(updated);
      }

      const created = await db.gameProviderConfig.create({
        data: {
          tenantId: req.tenant!.tenantId,
          provider: parsed.data.provider,
          config: parsed.data.config as Prisma.InputJsonValue,
          isActive: parsed.data.isActive,
        },
      });

      await audit(db, {
        tenantId: req.tenant!.tenantId,
        actorId: req.userId,
        actorRole: req.userRole,
        action: "GAME_PROVIDER_CONFIGURED",
        targetType: "GameProviderConfig",
        targetId: created.id,
        payload: { provider: created.provider, isActive: created.isActive },
        ipAddress: req.ip,
      });

      return reply.status(201).send(created);
    },
  );

  // ---- Admin: list configured providers ----

  app.get("/admin/providers", { preHandler: requireAdmin }, async (req, reply) => {
    const tenantId = req.tenant!.tenantId;

    const [payment, kyc, game] = await Promise.all([
      db.paymentProviderConfig.findMany({ where: { tenantId } }),
      db.kycProviderConfig.findMany({ where: { tenantId } }),
      db.gameProviderConfig.findMany({ where: { tenantId } }),
    ]);

    return reply.send({ payment, kyc, game });
  });

  // ---- Player: use providers ----

  app.post<{ Body: { amount: string; currency: string } }>(
    "/providers/payment/deposit",
    async (req, reply) => {
      const parsed = z.object({ amount: z.coerce.bigint().min(1n), currency: z.string().default("INR") }).safeParse(req.body);
      if (!parsed.success) {
        return reply.status(400).send({ error: { code: "VALIDATION", message: "Invalid amount" } });
      }

      const provider = await getPaymentProvider(db, req.tenant!.tenantId);
      const result = await provider.createDeposit({
        tenantId: req.tenant!.tenantId,
        userId: req.userId!,
        amount: parsed.data.amount,
        currency: parsed.data.currency,
      });

      return reply.status(201).send(result);
    },
  );

  app.post<{ Body: { providerTxId: string; signature: string } }>(
    "/providers/payment/verify-deposit",
    async (req, reply) => {
      const parsed = z.object({ providerTxId: z.string(), signature: z.string() }).safeParse(req.body);
      if (!parsed.success) {
        return reply.status(400).send({ error: { code: "VALIDATION", message: "Invalid request" } });
      }

      const provider = await getPaymentProvider(db, req.tenant!.tenantId);
      const result = await provider.verifyDeposit(parsed.data);

      if (!result.valid) {
        return reply.status(422).send({ error: { code: "VERIFICATION_FAILED", message: "Deposit verification failed" } });
      }

      // In production, this would credit the user's wallet via the ledger.
      // For now, just return success.
      return reply.send({ verified: true, amount: result.amount.toString() });
    },
  );

  app.post<{ Body: { amount: string; accountDetails: Record<string, unknown> } }>(
    "/providers/payment/withdraw",
    async (req, reply) => {
      const parsed = z.object({
        amount: z.coerce.bigint().min(1n),
        accountDetails: z.record(z.unknown()),
      }).safeParse(req.body);
      if (!parsed.success) {
        return reply.status(400).send({ error: { code: "VALIDATION", message: "Invalid request" } });
      }

      const provider = await getPaymentProvider(db, req.tenant!.tenantId);
      const result = await provider.createWithdrawal({
        tenantId: req.tenant!.tenantId,
        userId: req.userId!,
        amount: parsed.data.amount,
        currency: "INR",
        accountDetails: parsed.data.accountDetails,
      });

      return reply.status(201).send(result);
    },
  );

  app.post<{ Body: { docType: string; docNumber: string } }>(
    "/providers/kyc/start",
    async (req, reply) => {
      const parsed = z.object({ docType: z.string(), docNumber: z.string() }).safeParse(req.body);
      if (!parsed.success) {
        return reply.status(400).send({ error: { code: "VALIDATION", message: "Invalid request" } });
      }

      const provider = await getKycProvider(db, req.tenant!.tenantId);
      const result = await provider.startKyc({
        tenantId: req.tenant!.tenantId,
        userId: req.userId!,
        docType: parsed.data.docType,
        docNumber: parsed.data.docNumber,
      });

      return reply.status(201).send(result);
    },
  );

  app.get<{ Params: { verificationId: string } }>(
    "/providers/kyc/status/:verificationId",
    async (req, reply) => {
      const provider = await getKycProvider(db, req.tenant!.tenantId);
      const result = await provider.checkKycStatus({ verificationId: req.params.verificationId });
      return reply.send(result);
    },
  );

  app.get("/providers/game/games", async (req, reply) => {
    const provider = await getGameProvider(db, req.tenant!.tenantId);
    const games = await provider.getGames({ tenantId: req.tenant!.tenantId });
    return reply.send({ games });
  });

  app.post<{ Body: { gameId: string } }>(
    "/providers/game/session",
    async (req, reply) => {
      const parsed = z.object({ gameId: z.string() }).safeParse(req.body);
      if (!parsed.success) {
        return reply.status(400).send({ error: { code: "VALIDATION", message: "Invalid gameId" } });
      }

      const provider = await getGameProvider(db, req.tenant!.tenantId);
      // In production, fetch the user's wallet balance.
      const wallet = await db.wallet.findFirst({
        where: { tenantId: req.tenant!.tenantId, userId: req.userId! },
      });
      const balance = wallet?.balance ?? 0n;

      const result = await provider.startSession({
        tenantId: req.tenant!.tenantId,
        userId: req.userId!,
        gameId: parsed.data.gameId,
        balance,
        currency: "INR",
      });

      return reply.status(201).send(result);
    },
  );

  app.get<{ Params: { sessionToken: string } }>(
    "/providers/game/result/:sessionToken",
    async (req, reply) => {
      const provider = await getGameProvider(db, req.tenant!.tenantId);
      const result = await provider.getSessionResult({ sessionToken: req.params.sessionToken });
      return reply.send(result);
    },
  );
}