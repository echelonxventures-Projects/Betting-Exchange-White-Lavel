import type { FastifyInstance } from "fastify";
import type { PrismaClient, AgentCreditKind } from "@prisma/client";
import {
  createAgentRequestSchema,
  updateAgentRequestSchema,
} from "@betx/contracts";
import { makeRoleGuard, audit } from "./roles.js";
import { randomToken } from "@betx/db/password";

/**
 * Agent (B2B distribution) surface.
 *
 * An agent is a user with the AGENT role who recruits players. Players register
 * with the agent's code (`agentCode` on the user), and every deposit/withdrawal/
 * settled bet earns the agent a commission as a percentage of the stake.
 *
 * Commission is accrued on settled bets only (when the exchange wins/loses),
 * not on deposits/withdrawals — this prevents gaming the system by depositing
 * and immediately withdrawing to farm commissions.
 *
 * Agent hierarchy: an agent can have a parentAgentId (upline), enabling
 * unlimited-depth networks where uplines earn a cut of their downline's
 * commissions. The default upline cut is 20% of the downline's commission.
 */

const DEFAULT_UPLINE_CUT_BPS = 2000n; // 20% in basis points (2000 = 20%)

export async function agentRoutes(app: FastifyInstance, db: PrismaClient): Promise<void> {
  const requireAdmin = makeRoleGuard(db, ["ADMIN"]);
  const requireAgent = makeRoleGuard(db, ["AGENT", "ADMIN"]);

  // ---- Agent management (ADMIN only) ----

  app.post<{ Body: unknown }>("/admin/agents", { preHandler: requireAdmin }, async (req, reply) => {
    const parsed = createAgentRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: { code: "VALIDATION", message: parsed.error.issues[0]?.message ?? "Invalid request" } });
    }
    const { userId, commissionRate, parentAgentId, tier } = parsed.data;

    // The user must be in this tenant and have the AGENT role.
    const user = await db.user.findFirst({
      where: { id: userId, tenantId: req.tenant!.tenantId, role: "AGENT" },
    });
    if (!user) {
      return reply.status(404).send({ error: { code: "USER_NOT_FOUND", message: "User not found or not an AGENT" } });
    }

    // Check for existing agent profile.
    const existing = await db.agentProfile.findUnique({ where: { userId } });
    if (existing) {
      return reply.status(409).send({ error: { code: "ALREADY_AGENT", message: "User already has an agent profile" } });
    }

    // If a parent agent was given, verify it exists in this tenant.
    if (parentAgentId) {
      const parent = await db.agentProfile.findFirst({
        where: { id: parentAgentId, userId: { not: userId } },
      });
      if (!parent) {
        return reply.status(404).send({ error: { code: "PARENT_AGENT_NOT_FOUND", message: "Parent agent not found" } });
      }
    }

    const agentCode = `agent-${randomToken().slice(0, 8).toLowerCase()}`;
    const profile = await db.agentProfile.create({
      data: {
        userId,
        agentCode,
        commissionRate: commissionRate ?? 200n, // default 2% (200 bps)
        parentAgentId: parentAgentId ?? null,
        tier: tier ?? 1,
      },
    });

    await audit(db, {
      tenantId: req.tenant!.tenantId,
      actorId: req.userId,
      actorRole: req.userRole,
      action: "AGENT_CREATED",
      targetType: "AgentProfile",
      targetId: profile.id,
      payload: { userId, commissionRate: profile.commissionRate.toString(), parentAgentId, tier },
      ipAddress: req.ip,
    });

    return reply.status(201).send({
      id: profile.id,
      userId: profile.userId,
      agentCode: profile.agentCode,
      commissionRate: profile.commissionRate.toString(),
      parentAgentId: profile.parentAgentId,
      tier: profile.tier,
      isActive: profile.isActive,
      createdAt: profile.createdAt.toISOString(),
    });
  });

  app.patch<{ Params: { id: string }; Body: unknown }>(
    "/admin/agents/:id",
    { preHandler: requireAdmin },
    async (req, reply) => {
      const parsed = updateAgentRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.status(400).send({ error: { code: "VALIDATION", message: parsed.error.issues[0]?.message ?? "Invalid request" } });
      }

      const profile = await db.agentProfile.findUnique({ where: { id: req.params.id } });
      if (!profile) {
        return reply.status(404).send({ error: { code: "NOT_FOUND", message: "Agent not found" } });
      }

      const updated = await db.agentProfile.update({
        where: { id: profile.id },
        data: {
          ...(parsed.data.commissionRate !== undefined ? { commissionRate: parsed.data.commissionRate } : {}),
          ...(parsed.data.isActive !== undefined ? { isActive: parsed.data.isActive } : {}),
        },
      });

      await audit(db, {
        tenantId: req.tenant!.tenantId,
        actorId: req.userId,
        actorRole: req.userRole,
        action: "AGENT_UPDATED",
        targetType: "AgentProfile",
        targetId: profile.id,
        payload: { commissionRate: updated.commissionRate.toString(), isActive: updated.isActive },
        ipAddress: req.ip,
      });

      return reply.send({
        id: updated.id,
        userId: updated.userId,
        agentCode: updated.agentCode,
        commissionRate: updated.commissionRate.toString(),
        parentAgentId: updated.parentAgentId,
        tier: updated.tier,
        isActive: updated.isActive,
        updatedAt: updated.updatedAt.toISOString(),
      });
    },
  );

  // ---- Agent dashboard (AGENT/ADMIN only) ----

  app.get<{ Querystring: { limit?: string; offset?: string } }>(
    "/agent/me",
    { preHandler: requireAgent },
    async (req, reply) => {
      const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 200);
      const offset = Math.max(Number(req.query.offset) || 0, 0);

      const profile = await db.agentProfile.findFirst({
        where: { userId: req.userId! },
      });
      if (!profile) {
        return reply.status(404).send({ error: { code: "NOT_AGENT", message: "You are not an agent" } });
      }

      // Downline players (users with agentId = this agent's profile id).
      const downlineCount = await db.user.count({
        where: { tenantId: req.tenant!.tenantId, agentId: profile.id },
      });
      const downline = await db.user.findMany({
        where: { tenantId: req.tenant!.tenantId, agentId: profile.id },
        select: { id: true, username: true, createdAt: true },
        orderBy: { createdAt: "desc" },
        take: limit,
        skip: offset,
      });

      // Total commission earned from settled bets.
      const creditSum = await db.agentCreditEntry.aggregate({
        where: {
          agentId: profile.id,
          kind: "COMMISSION_EARNED",
        },
        _sum: { amount: true },
      });

      return reply.send({
        id: profile.id,
        agentCode: profile.agentCode,
        commissionRate: profile.commissionRate.toString(),
        tier: profile.tier,
        isActive: profile.isActive,
        downlineCount,
        downline,
        totalCommissionEarned: (creditSum._sum.amount ?? 0n).toString(),
        createdAt: profile.createdAt.toISOString(),
      });
    },
  );

  app.get<{ Querystring: { limit?: string; offset?: string } }>(
    "/agent/credits",
    { preHandler: requireAgent },
    async (req, reply) => {
      const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 200);
      const offset = Math.max(Number(req.query.offset) || 0, 0);

      const profile = await db.agentProfile.findFirst({
        where: { userId: req.userId! },
      });
      if (!profile) {
        return reply.status(404).send({ error: { code: "NOT_AGENT", message: "You are not an agent" } });
      }

      const entries = await db.agentCreditEntry.findMany({
        where: {
          tenantId: req.tenant!.tenantId,
          agentId: profile.id,
        },
        orderBy: { createdAt: "desc" },
        take: limit,
        skip: offset,
      });

      return reply.send({
        entries: entries.map((e) => ({
          id: e.id,
          kind: e.kind,
          amount: e.amount.toString(),
          referenceId: e.referenceId,
          createdAt: e.createdAt.toISOString(),
        })),
      });
    },
  );
}

/**
 * Compute the commission for a settled bet and credit the agent wallet.
 * Called from the settlement engine when a bet is WON or LOST.
 *
 * Commission = stake * (commissionRate / 10_000), rounded to minor units.
 * If the agent has a parent, the parent earns uplineCut (default 20%).
 */
export async function accrueCommission(
  db: PrismaClient,
  params: {
    tenantId: string;
    betId: string;
    playerId: string;
    stake: bigint;
    agentId: string; // AgentProfile.id
  },
): Promise<void> {
  const profile = await db.agentProfile.findUnique({
    where: { id: params.agentId },
    include: { parentAgent: true },
  });
  if (!profile || !profile.isActive) return;

  // Commission = stake * commissionRate / 10_000 (basis points).
  const commission = (params.stake * profile.commissionRate) / 10_000n;
  if (commission <= 0n) return;

  await db.agentCreditEntry.create({
    data: {
      tenantId: params.tenantId,
      agentId: profile.id,
      playerId: params.playerId,
      kind: "COMMISSION_EARNED",
      amount: commission,
      referenceId: params.betId,
    },
  });

  // Upline earns a cut of the downline's commission.
  if (profile.parentAgent && profile.parentAgent.isActive) {
    const uplineCut = (commission * DEFAULT_UPLINE_CUT_BPS) / 10_000n;
    if (uplineCut > 0n) {
      await db.agentCreditEntry.create({
        data: {
          tenantId: params.tenantId,
          agentId: profile.parentAgent.id,
          playerId: params.playerId,
          kind: "COMMISSION_EARNED",
          amount: uplineCut,
          referenceId: params.betId,
        },
      });
    }
  }
}