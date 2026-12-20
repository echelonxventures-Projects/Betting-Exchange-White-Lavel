import type { FastifyRequest, FastifyReply } from "fastify";
import type { PrismaClient } from "@prisma/client";
import { hashToken } from "@betx/db/password";

export interface TenantContext {
  tenantId: string;
  tenantSlug: string;
}

declare module "fastify" {
  interface FastifyRequest {
    tenant?: TenantContext;
    userId?: string;
    user?: {
      userId: string;
      role: string;
      tenantId: string;
    };
  }
}

/**
 * Resolves the tenant from the request host (subdomain or configured domain).
 * The API must only be reachable through the web app's proxy in production —
 * it trusts the forwarded hostname to pick the brand.
 */
export function makeTenantGuard(db: PrismaClient) {
  const cache = new Map<string, TenantContext | null>();
  const CACHE_TTL_MS = 60_000;
  let cacheExpiry = 0;

  async function resolve(host: string): Promise<TenantContext | null> {
    const now = Date.now();
    if (now > cacheExpiry) {
      cache.clear();
      cacheExpiry = now + CACHE_TTL_MS;
    }
    const cached = cache.get(host);
    if (cached !== undefined) return cached;

    const domain = await db.tenantDomain.findUnique({
      where: { domain: host },
      include: { tenant: true },
    });
    const result =
      domain && domain.tenant.isActive && !domain.tenant.isSuspended
        ? { tenantId: domain.tenantId, tenantSlug: domain.tenant.slug }
        : null;
    cache.set(host, result);
    return result;
  }

  return async function tenantGuard(req: FastifyRequest, reply: FastifyReply): Promise<void> {
    // In development the SPA is served from a different origin (localhost:5173)
    // than the tenant brand; it forwards the intended brand via X-Tenant-Host.
    // In production the SPA is served by the tenant's own host, so this is absent.
    const forwarded = req.headers["x-tenant-host"];
    const hostHeader = typeof forwarded === "string" && forwarded.length > 0 ? forwarded : (req.hostname ?? "");
    const hostWithPort = hostHeader.split(":")[0] ?? "";
    const tenant = await resolve(hostWithPort);
    if (!tenant) {
      await reply.status(404).send({ error: { code: "TENANT_NOT_FOUND", message: "Unknown brand for this host" } });
      return;
    }
    req.tenant = tenant;
  };
}

/** Requires a valid bearer session for the resolved tenant. */
export function makeAuthGuard(db: PrismaClient) {
  return async function authGuard(req: FastifyRequest, reply: FastifyReply): Promise<void> {
    const header = req.headers.authorization;
    if (!header?.startsWith("Bearer ")) {
      await reply.status(401).send({ error: { code: "UNAUTHENTICATED", message: "Missing bearer token" } });
      return;
    }
    const token = header.slice(7);
    const session = await db.session.findUnique({
      where: { tokenHash: hashToken(token) },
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
    req.userId = session.userId;
    req.user = {
      userId: session.userId,
      role: session.user.role,
      tenantId: session.tenantId,
    };
  };
}