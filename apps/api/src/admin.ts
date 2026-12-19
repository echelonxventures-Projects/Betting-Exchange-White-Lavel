import type { FastifyInstance } from "fastify";
import type { PrismaClient } from "@prisma/client";
import { Prisma } from "@prisma/client";
import { makeRoleGuard, audit } from "./roles.js";

/**
 * Tenant staff surface: admin/moderator endpoints.
 * - users list, suspend/close, role change (ADMIN only, never self-demote)
 * - tenant config read/update (ADMIN only)
 * - audit log read (ADMIN only)
 */
export async function adminRoutes(app: FastifyInstance, db: PrismaClient): Promise<void> {
  const requireAdmin = makeRoleGuard(db, ["ADMIN"]);
  const requireStaff = makeRoleGuard(db, ["ADMIN", "MODERATOR"]);

  // ---- Users ----

  app.get<{ Querystring: { status?: string; limit?: string } }>(
    "/admin/users",
    { preHandler: requireStaff },
    async (req, reply) => {
      const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 200);
      const status = req.query.status;
      const users = await db.user.findMany({
        where: {
          tenantId: req.tenant!.tenantId,
          ...(status ? { status: status as never } : {}),
        },
        select: {
          id: true,
          username: true,
          email: true,
          role: true,
          status: true,
          kycStatus: true,
          createdAt: true,
          lastLoginAt: true,
        },
        orderBy: { createdAt: "desc" },
        take: limit,
      });
      return reply.send({ users });
    },
  );

  app.patch<{ Params: { id: string }; Body: { status?: string } }>(
    "/admin/users/:id",
    { preHandler: requireStaff },
    async (req, reply) => {
      const allowed = ["ACTIVE", "SUSPENDED", "CLOSED", "SELF_EXCLUDED"] as const;
      const next = req.body?.status;
      if (!next || !(allowed as readonly string[]).includes(next)) {
        return reply.status(400).send({ error: { code: "VALIDATION", message: "status must be one of " + allowed.join(", ") } });
      }
      if (req.params.id === req.userId) {
        return reply.status(400).send({ error: { code: "VALIDATION", message: "You cannot change your own status" } });
      }
      const target = await db.user.findFirst({ where: { id: req.params.id, tenantId: req.tenant!.tenantId } });
      if (!target) return reply.status(404).send({ error: { code: "NOT_FOUND", message: "User not found" } });

      const updated = await db.user.update({
        where: { id: target.id },
        data: { status: next as never },
        select: { id: true, username: true, status: true },
      });
      if (next === "SUSPENDED" || next === "CLOSED" || next === "SELF_EXCLUDED") {
        await db.session.updateMany({
          where: { userId: target.id, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }
      await audit(db, {
        tenantId: req.tenant!.tenantId,
        actorId: req.userId,
        actorRole: req.userRole,
        action: "USER_STATUS_CHANGED",
        targetType: "User",
        targetId: target.id,
        payload: { from: target.status, to: next },
        ipAddress: req.ip,
      });
      return reply.send(updated);
    },
  );

  app.patch<{ Params: { id: string }; Body: { role?: string } }>(
    "/admin/users/:id/role",
    { preHandler: requireAdmin },
    async (req, reply) => {
      const allowed = ["PLAYER", "MODERATOR", "ADMIN"] as const;
      const next = req.body?.role;
      if (!next || !(allowed as readonly string[]).includes(next)) {
        return reply.status(400).send({ error: { code: "VALIDATION", message: "role must be one of " + allowed.join(", ") } });
      }
      if (req.params.id === req.userId) {
        return reply.status(400).send({ error: { code: "VALIDATION", message: "You cannot change your own role" } });
      }
      const target = await db.user.findFirst({ where: { id: req.params.id, tenantId: req.tenant!.tenantId } });
      if (!target) return reply.status(404).send({ error: { code: "NOT_FOUND", message: "User not found" } });

      // Never leave a tenant without an ADMIN.
      if (target.role === "ADMIN" && next !== "ADMIN") {
        const admins = await db.user.count({ where: { tenantId: req.tenant!.tenantId, role: "ADMIN" } });
        if (admins <= 1) {
          return reply.status(409).send({ error: { code: "LAST_ADMIN", message: "Tenant must keep at least one ADMIN" } });
        }
      }
      const updated = await db.user.update({
        where: { id: target.id },
        data: { role: next as never },
        select: { id: true, username: true, role: true },
      });
      await audit(db, {
        tenantId: req.tenant!.tenantId,
        actorId: req.userId,
        actorRole: req.userRole,
        action: "USER_ROLE_CHANGED",
        targetType: "User",
        targetId: target.id,
        payload: { from: target.role, to: next },
        ipAddress: req.ip,
      });
      return reply.send(updated);
    },
  );

  // ---- Tenant config ----

  app.get("/admin/config", { preHandler: requireAdmin }, async (req, reply) => {
    const tenant = await db.tenant.findUniqueOrThrow({ where: { id: req.tenant!.tenantId } });
    return reply.send({ slug: tenant.slug, config: tenant.config });
  });

  app.patch<{ Body: { config?: Record<string, unknown> } }>(
    "/admin/config",
    { preHandler: requireAdmin },
    async (req, reply) => {
      const next = req.body?.config;
      if (!next || typeof next !== "object") {
        return reply.status(400).send({ error: { code: "VALIDATION", message: "config object required" } });
      }
      const tenant = await db.tenant.findUniqueOrThrow({ where: { id: req.tenant!.tenantId } });
      await db.tenant.update({ where: { id: tenant.id }, data: { config: next as Prisma.InputJsonValue } });
      await audit(db, {
        tenantId: tenant.id,
        actorId: req.userId,
        actorRole: req.userRole,
        action: "TENANT_CONFIG_UPDATED",
        targetType: "Tenant",
        targetId: tenant.id,
        ipAddress: req.ip,
      });
      return reply.send({ slug: tenant.slug, config: next });
    },
  );

  // ---- Audit log ----

  app.get<{ Querystring: { limit?: string } }>(
    "/admin/audit",
    { preHandler: requireAdmin },
    async (req, reply) => {
      const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 200);
      const logs = await db.auditLog.findMany({
        where: { tenantId: req.tenant!.tenantId },
        orderBy: { createdAt: "desc" },
        take: limit,
      });
      return reply.send({ logs });
    },
  );
}