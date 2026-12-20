import type { FastifyInstance } from "fastify";
import type { PrismaClient, Prisma } from "@prisma/client";
import { z } from "zod";
import { makeRoleGuard, audit } from "./roles.js";
import {
  listProviders,
  upsertProvider,
  deleteProvider,
  listRegisteredProviders,
  hasAdapter,
  getProviderConfig,
} from "./providers.js";

/**
 * Unified provider routes — admin CRUD for unlimited provider types & instances.
 *
 * Admin (any authenticated role holder with ADMIN):
 *   GET  /admin/provider-types          — every type in use + installable adapters
 *   GET  /admin/providers?type=X        — list configured providers (optionally by type)
 *   POST /admin/providers               — configure ANY type+provider (free-form, unlimited)
 *   PUT  /admin/providers/:id           — update config / active flag
 *   DELETE /admin/providers/:id         — remove a provider
 *
 * Player-facing flows (deposit/KYC/casino) are handled by entity-level modules
 * (wallet.ts, kyc.ts, casino.ts) which read provider config via getProviderConfig().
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
}