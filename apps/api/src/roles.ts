import type { FastifyRequest, FastifyReply } from "fastify";
import type { PrismaClient, UserRole } from "@prisma/client";
import { hashToken } from "@betx/db/password";

declare module "fastify" {
  interface FastifyRequest {
    userRole?: UserRole;
  }
}

/** Requires an authenticated session whose user holds one of the given roles. */
export function makeRoleGuard(db: PrismaClient, roles: UserRole[]) {
  return async function roleGuard(req: FastifyRequest, reply: FastifyReply): Promise<void> {
    const header = req.headers.authorization;
    if (!header?.startsWith("Bearer ")) {
      await reply.status(401).send({ error: { code: "UNAUTHENTICATED", message: "Missing bearer token" } });
      return;
    }
    const session = await db.session.findUnique({
      where: { tokenHash: hashToken(header.slice(7)) },
      include: { user: true },
    });
    if (!session || session.revokedAt || session.expiresAt < new Date()) {
      await reply.status(401).send({ error: { code: "UNAUTHENTICATED", message: "Invalid or expired session" } });
      return;
    }
    if (req.tenant && session.tenantId !== req.tenant.tenantId) {
      await reply.status(403).send({ error: { code: "TENANT_MISMATCH", message: "Session belongs to another brand" } });
      return;
    }
    if (session.user.status !== "ACTIVE") {
      await reply.status(403).send({ error: { code: "USER_NOT_ACTIVE", message: "Account is not active" } });
      return;
    }
    if (!roles.includes(session.user.role)) {
      await reply.status(403).send({ error: { code: "FORBIDDEN", message: "Insufficient role" } });
      return;
    }
    req.userId = session.userId;
    req.userRole = session.user.role;
  };
}

/** Write an audit log row for staff actions. */
export async function audit(
  db: PrismaClient,
  params: {
    tenantId: string;
    actorId?: string;
    actorRole?: string;
    action: string;
    targetType?: string;
    targetId?: string;
    payload?: Record<string, unknown>;
    ipAddress?: string;
  },
): Promise<void> {
  await db.auditLog.create({
    data: {
      tenantId: params.tenantId,
      actorId: params.actorId ?? null,
      actorRole: params.actorRole ?? null,
      action: params.action,
      targetType: params.targetType ?? null,
      targetId: params.targetId ?? null,
      payload: (params.payload ?? undefined) as object | undefined,
      ipAddress: params.ipAddress ?? null,
    },
  });
}