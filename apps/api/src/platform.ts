import type { FastifyInstance } from "fastify";
import type { PrismaClient } from "@prisma/client";
import { createTenantRequestSchema, type TenantDto } from "@betx/contracts";

/**
 * Tenant provisioning. In production this must be CLI/ops-only
 * (pnpm --filter @betx/api tenant:create). The HTTP route exists for local
 * dev bootstrap and is rate-limited; gate it with OPS_API_TOKEN when set.
 */
export async function platformRoutes(app: FastifyInstance, db: PrismaClient): Promise<void> {
  const opsToken = process.env.OPS_API_TOKEN;

  app.post<{ Body: unknown }>("/platform/tenants", async (req, reply) => {
    if (opsToken) {
      const auth = req.headers.authorization;
      if (auth !== `Bearer ${opsToken}`) {
        return reply.status(401).send({ error: { code: "UNAUTHENTICATED", message: "Ops token required" } });
      }
    }
    const parsed = createTenantRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.status(400).send({
        error: { code: "VALIDATION", message: parsed.error.issues[0]?.message ?? "Invalid tenant config" },
      });
    }
    const { slug, name, displayName, domains, config } = parsed.data;

    const existing = await db.tenant.findUnique({ where: { slug } });
    if (existing) {
      return reply.status(409).send({ error: { code: "TENANT_EXISTS", message: "Slug already taken" } });
    }

    const tenant = await db.tenant.create({
      data: {
        slug,
        name,
        displayName,
        config: config as object,
        tenantDomains: {
          create: domains.map((d, i) => ({ domain: d, isPrimary: i === 0 })),
        },
      },
    });

    const body: TenantDto = {
      id: tenant.id,
      slug: tenant.slug,
      name: tenant.name,
      displayName: tenant.displayName,
      isActive: tenant.isActive,
    };
    return reply.status(201).send(body);
  });

  app.get("/platform/tenants", async (_req, reply) => {
    const tenants = await db.tenant.findMany({ where: { isActive: true }, select: { id: true, slug: true, name: true, displayName: true, isActive: true } });
    return reply.send({ tenants });
  });
}