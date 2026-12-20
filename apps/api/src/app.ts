import Fastify, { type FastifyInstance } from "fastify";
import helmet from "@fastify/helmet";
import rateLimit from "@fastify/rate-limit";
import { connect, type Db } from "@betx/db";
import { makeTenantGuard } from "./tenant.js";
import { authRoutes } from "./auth.js";
import { walletRoutes } from "./wallet.js";
import { adminRoutes } from "./admin.js";
import { sportsRoutes } from "./sports.js";
import { exchangeRoutes } from "./exchange.js";
import { rgRoutes } from "./rg.js";
import { agentRoutes } from "./agents.js";
import { providerRoutes } from "./providers-routes.js";
import { kycRoutes } from "./kyc.js";
import { paymentRoutes } from "./payments.js";
import { casinoRoutes } from "./casino.js";
import { platformRoutes } from "./platform.js";

export interface BuildAppOptions {
  db?: Db;
  databaseUrl?: string;
  rateLimitMax?: number;
}

export async function buildApp(opts: BuildAppOptions = {}): Promise<FastifyInstance> {
  const db = opts.db ?? connect(opts.databaseUrl ?? process.env.DATABASE_URL ?? "");
  const app = Fastify({
    logger: process.env.NODE_ENV === "test" ? false : { transport: undefined },
    trustProxy: true, // only safe behind the platform proxy; documented in README
  });

  await app.register(helmet);
  await app.register(rateLimit, {
    max: opts.rateLimitMax ?? 100,
    timeWindow: "1 minute",
  });

  // Platform-level (no tenant): health + tenant provisioning is ops-only via CLI.
  app.get("/", async () => ({
    service: "betx-api",
    status: "ok",
    endpoints: {
      health: "/health",
      auth: "/auth/login",
      admin: "/admin/providers (ADMIN required)",
    },
  }));
  app.get("/health", async () => ({ status: "ok", uptime: process.uptime() }));

  // Tenant-scoped routes.
  await app.register(async (scoped) => {
    scoped.addHook("preHandler", makeTenantGuard(db));
    await authRoutes(scoped, db);
    await walletRoutes(scoped, db);
    await adminRoutes(scoped, db);
    await sportsRoutes(scoped, db);
    await exchangeRoutes(scoped, db);
    await rgRoutes(scoped, db);
    await agentRoutes(scoped, db);
    await providerRoutes(scoped, db);
    await kycRoutes(scoped, db);
    await paymentRoutes(scoped, db);
    await casinoRoutes(scoped, db);
  });

  // Ops/platform routes (tenant admin bootstrap; protect with OPS token in production).
  await platformRoutes(app, db);

  app.setErrorHandler((error, _req, reply) => {
    app.log.error(error);
    reply.status(500).send({ error: { code: "INTERNAL", message: "Internal server error" } });
  });

  return app;
}