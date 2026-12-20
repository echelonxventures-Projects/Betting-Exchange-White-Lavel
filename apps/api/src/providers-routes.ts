import type { FastifyInstance } from "fastify";
import type { PrismaClient, Prisma } from "@prisma/client";
import { z } from "zod";
import { makeRoleGuard, audit } from "./roles.js";
import {
  getPaymentProvider,
  getKycProvider,
  getGameProvider,
  listProviders,
  upsertProvider,
  deleteProvider,
  listRegisteredProviders,
  hasAdapter,
  getProviderConfig,
} from "./providers.js";

/**
 * Unified provider routes — infinite extensibility.
 *
 * Admin (any authenticated role holder with ADMIN):
 *   GET  /admin/provider-types          — every type in use + installable adapters
 *   GET  /admin/providers?type=X        — list configured providers (optionally by type)
 *   POST /admin/providers               — configure ANY type+provider (free-form, unlimited)
 *   PUT  /admin/providers/:id           — update config / active flag
 *   DELETE /admin/providers/:id         — remove a provider
 *
 * Player-facing typed endpoints (PAYMENT/KYC/GAME categories) use the
 * tenant's configured provider automatically.
 */

const configureProviderSchema = z.object({
  type: z.string().min(1).max(50),
  provider: z.string().min(1).max(100),
  config: z.record(z.union([z.string(), z.number(), z.boolean(), z.null(), z.array(z.unknown())])).default({}),
  isActive: z.boolean().default(true),
});

export async function providerRoutes(app: FastifyInstance, db: PrismaClient): Promise<void> {
  const requireAdmin = makeRoleGuard(db, ["ADMIN"]);

  // ---- Admin: list provider types in use + installable adapters ----

  app.get("/admin/provider-types", { preHandler: requireAdmin }, async (req, reply) => {
    const tenantId = req.tenant!.tenantId;
    const configured = await db.providerConfig.groupBy({
      by: ["type"],
      where: { tenantId },
      _count: { _all: true },
    });
    const types = configured.map((c) => ({ type: c.type, count: c._count._all }));
    return reply.send({
      types,
      registeredAdapters: listRegisteredProviders(),
    });
  });

  // ---- Admin: list configured providers (optionally filtered by type) ----

  app.get<{ Querystring: { type?: string } }>(
    "/admin/providers",
    { preHandler: requireAdmin },
    async (req, reply) => {
      const items = await listProviders(db, req.tenant!.tenantId, req.query.type);
      // Never expose raw config values that look like secrets in the list;
      // the full config is returned only on explicit single-get.
      return reply.send({ items });
    },
  );

  // ---- Admin: configure ANY provider (unlimited types & providers) ----

  app.post<{ Body: unknown }>(
    "/admin/providers",
    { preHandler: requireAdmin },
    async (req, reply) => {
      const parsed = configureProviderSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.status(400).send({ error: { code: "VALIDATION", message: parsed.error.issues[0]?.message ?? "Invalid request" } });
      }

      const { created, row } = await upsertProvider(db, {
        tenantId: req.tenant!.tenantId,
        type: parsed.data.type,
        provider: parsed.data.provider,
        config: parsed.data.config,
        isActive: parsed.data.isActive,
      });

      await audit(db, {
        tenantId: req.tenant!.tenantId,
        actorId: req.userId,
        actorRole: req.userRole,
        action: created ? "PROVIDER_CONFIGURED" : "PROVIDER_UPDATED",
        targetType: "ProviderConfig",
        targetId: row.id,
        payload: { type: row.type, provider: row.provider, isActive: row.isActive },
        ipAddress: req.ip,
      });

      return reply.status(created ? 201 : 200).send({
        ...row,
        hasAdapter: hasAdapter(row.type, row.provider),
      });
    },
  );

  // ---- Admin: get a single provider's full config ----

  app.get<{ Params: { id: string } }>(
    "/admin/providers/:id",
    { preHandler: requireAdmin },
    async (req, reply) => {
      const row = await db.providerConfig.findFirst({
        where: { id: req.params.id, tenantId: req.tenant!.tenantId },
      });
      if (!row) return reply.status(404).send({ error: { code: "NOT_FOUND", message: "Provider not found" } });
      return reply.send({ ...row, hasAdapter: hasAdapter(row.type, row.provider) });
    },
  );

  // ---- Admin: update provider config / active flag ----

  app.put<{ Params: { id: string }; Body: unknown }>(
    "/admin/providers/:id",
    { preHandler: requireAdmin },
    async (req, reply) => {
      const existing = await db.providerConfig.findFirst({
        where: { id: req.params.id, tenantId: req.tenant!.tenantId },
      });
      if (!existing) return reply.status(404).send({ error: { code: "NOT_FOUND", message: "Provider not found" } });

      const parsed = z
        .object({
          config: z.record(z.union([z.string(), z.number(), z.boolean(), z.null(), z.array(z.unknown())])).optional(),
          isActive: z.boolean().optional(),
        })
        .safeParse(req.body);
      if (!parsed.success) {
        return reply.status(400).send({ error: { code: "VALIDATION", message: parsed.error.issues[0]?.message ?? "Invalid request" } });
      }

      const updated = await db.providerConfig.update({
        where: { id: existing.id },
        data: {
          ...(parsed.data.config !== undefined ? { config: parsed.data.config } : {}),
          ...(parsed.data.isActive !== undefined ? { isActive: parsed.data.isActive } : {}),
        } as { config?: Prisma.InputJsonValue; isActive?: boolean },
      });

      await audit(db, {
        tenantId: req.tenant!.tenantId,
        actorId: req.userId,
        actorRole: req.userRole,
        action: "PROVIDER_UPDATED",
        targetType: "ProviderConfig",
        targetId: updated.id,
        payload: { type: updated.type, provider: updated.provider, isActive: updated.isActive },
        ipAddress: req.ip,
      });

      return reply.send({ ...updated, hasAdapter: hasAdapter(updated.type, updated.provider) });
    },
  );

  // ---- Admin: delete a provider ----

  app.delete<{ Params: { id: string } }>(
    "/admin/providers/:id",
    { preHandler: requireAdmin },
    async (req, reply) => {
      const existing = await db.providerConfig.findFirst({
        where: { id: req.params.id, tenantId: req.tenant!.tenantId },
      });
      if (!existing) return reply.status(404).send({ error: { code: "NOT_FOUND", message: "Provider not found" } });

      await deleteProvider(db, existing.id);

      await audit(db, {
        tenantId: req.tenant!.tenantId,
        actorId: req.userId,
        actorRole: req.userRole,
        action: "PROVIDER_DELETED",
        targetType: "ProviderConfig",
        targetId: existing.id,
        payload: { type: existing.type, provider: existing.provider },
        ipAddress: req.ip,
      });

      return reply.status(204).send();
    },
  );

  // ---- Admin: read raw config of any type/provider (config-driven integrations) ----

  app.get<{ Params: { type: string }; Querystring: { provider?: string } }>(
    "/admin/providers/config/:type",
    { preHandler: requireAdmin },
    async (req, reply) => {
      const config = await getProviderConfig(db, req.tenant!.tenantId, req.params.type, req.query.provider);
      if (config === null) return reply.status(404).send({ error: { code: "NOT_FOUND", message: "No active provider for type" } });
      return reply.send({ type: req.params.type.toUpperCase(), provider: req.query.provider ?? null, config });
    },
  );

  // ---- Player: use typed providers (PAYMENT / KYC / GAME) ----

  app.post<{ Body: { amount: string; currency?: string; provider?: string } }>(
    "/providers/payment/deposit",
    async (req, reply) => {
      const parsed = z.object({ amount: z.coerce.bigint().min(1n), currency: z.string().default("INR"), provider: z.string().optional() }).safeParse(req.body);
      if (!parsed.success) {
        return reply.status(400).send({ error: { code: "VALIDATION", message: "Invalid amount" } });
      }

      const provider = await getPaymentProvider(db, req.tenant!.tenantId, parsed.data.provider);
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

  app.post<{ Body: { amount: string; accountDetails: Record<string, unknown>; provider?: string } }>(
    "/providers/payment/withdraw",
    async (req, reply) => {
      const parsed = z.object({
        amount: z.coerce.bigint().min(1n),
        accountDetails: z.record(z.unknown()),
        provider: z.string().optional(),
      }).safeParse(req.body);
      if (!parsed.success) {
        return reply.status(400).send({ error: { code: "VALIDATION", message: "Invalid request" } });
      }

      const provider = await getPaymentProvider(db, req.tenant!.tenantId, parsed.data.provider);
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