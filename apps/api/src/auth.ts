import type { FastifyInstance } from "fastify";
import type { PrismaClient } from "@prisma/client";
import {
  registerRequestSchema,
  loginRequestSchema,
  type AuthResponse,
} from "@betx/contracts";
import { hashPassword, verifyPassword, randomToken, hashToken } from "@betx/db/password";
import { makeAuthGuard } from "./tenant.js";

export async function authRoutes(app: FastifyInstance, db: PrismaClient): Promise<void> {
  const requireAuth = makeAuthGuard(db);

  app.post<{ Body: unknown }>("/auth/register", async (req, reply) => {
    const parsed = registerRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.status(400).send({
        error: { code: "VALIDATION", message: parsed.error.issues[0]?.message ?? "Invalid request" },
      });
    }
    const { username, password, email, referralCode, agentCode } = parsed.data;
    const tenantId = req.tenant!.tenantId;

    const existing = await db.user.findFirst({
      where: { tenantId, OR: [{ username }, ...(email ? [{ email }] : [])] },
    });
    if (existing) {
      return reply.status(409).send({ error: { code: "USER_EXISTS", message: "Username or email already taken" } });
    }

    // Resolve agent (if provided) — link this user to the agent.
    let agentId: string | undefined;
    if (agentCode) {
      const agentProfile = await db.agentProfile.findUnique({ where: { agentCode } });
      if (agentProfile && agentProfile.isActive) {
        // Verify the agent's user belongs to this tenant.
        const agentUser = await db.user.findFirst({
          where: { id: agentProfile.userId, tenantId },
        });
        if (agentUser) {
          agentId = agentProfile.id;
        }
      }
    }

    const passwordHash = await hashPassword(password);
    const user = await db.user.create({
      data: {
        tenantId,
        username,
        email,
        passwordHash,
        referralCode: `${username}-${randomToken().slice(0, 6).toLowerCase()}`,
        wallets: { create: { tenantId, currency: "INR" } },
        rgProfile: { create: {} },
        ...(agentId ? { agentId } : {}),
      },
    });

    // Link referral if the code belongs to a user in this tenant.
    if (referralCode) {
      const referrer = await db.user.findFirst({
        where: { tenantId, referralCode },
      });
      if (referrer) {
        await db.user.update({ where: { id: user.id }, data: { referredById: referrer.id } });
      }
    }

    const token = randomToken();
    const expiresAt = new Date(Date.now() + 72 * 3600 * 1000);
    await db.session.create({
      data: { tenantId, userId: user.id, tokenHash: hashToken(token), expiresAt },
    });

    const body: AuthResponse = {
      user: {
        id: user.id,
        tenantId: user.tenantId,
        username: user.username,
        role: user.role,
        status: user.status,
        createdAt: user.createdAt.toISOString(),
      },
      token,
      expiresAt: expiresAt.toISOString(),
    };
    return reply.status(201).send(body);
  });

  app.post<{ Body: unknown }>("/auth/login", async (req, reply) => {
    const parsed = loginRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: { code: "VALIDATION", message: "Invalid credentials format" } });
    }
    const { username, password } = parsed.data;
    const tenantId = req.tenant!.tenantId;

    const user = await db.user.findUnique({ where: { tenantId_username: { tenantId, username } } });
    if (!user || !(await verifyPassword(password, user.passwordHash))) {
      // Constant-ish response: do not reveal which field failed.
      return reply.status(401).send({ error: { code: "INVALID_CREDENTIALS", message: "Invalid username or password" } });
    }
    if (user.status !== "ACTIVE") {
      return reply.status(403).send({ error: { code: "USER_NOT_ACTIVE", message: "Account is not active" } });
    }
    if (user.lockedUntil && user.lockedUntil > new Date()) {
      return reply.status(423).send({ error: { code: "ACCOUNT_LOCKED", message: "Account temporarily locked" } });
    }

    const token = randomToken();
    const expiresAt = new Date(Date.now() + 72 * 3600 * 1000);
    await db.$transaction([
      db.user.update({
        where: { id: user.id },
        data: { lastLoginAt: new Date(), lastLoginIp: req.ip, loginAttempts: 0, lockedUntil: null },
      }),
      db.session.create({
        data: { tenantId, userId: user.id, tokenHash: hashToken(token), expiresAt, ipAddress: req.ip },
      }),
    ]);

    const body: AuthResponse = {
      user: {
        id: user.id,
        tenantId: user.tenantId,
        username: user.username,
        role: user.role,
        status: user.status,
        createdAt: user.createdAt.toISOString(),
      },
      token,
      expiresAt: expiresAt.toISOString(),
    };
    return reply.send(body);
  });

  app.post("/auth/logout", { preHandler: requireAuth }, async (req, reply) => {
    const header = req.headers.authorization!;
    await db.session.updateMany({
      where: { tokenHash: hashToken(header.slice(7)), userId: req.userId! },
      data: { revokedAt: new Date() },
    });
    return reply.status(204).send();
  });

  app.get("/auth/me", { preHandler: requireAuth }, async (req, reply) => {
    const user = await db.user.findUnique({ where: { id: req.userId! } });
    if (!user) return reply.status(404).send({ error: { code: "NOT_FOUND", message: "User not found" } });
    return reply.send({
      id: user.id,
      tenantId: user.tenantId,
      username: user.username,
      email: user.email,
      role: user.role,
      status: user.status,
      kycStatus: user.kycStatus,
      createdAt: user.createdAt.toISOString(),
    });
  });
}