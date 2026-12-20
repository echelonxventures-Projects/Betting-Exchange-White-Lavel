import type { FastifyInstance } from "fastify";
import { PrismaClient } from "@prisma/client";
import { makeAuthGuard } from "./tenant.js";
import { applyLedgerCommand, DuplicateCommandError } from "@betx/db/ledger";

export async function paymentRoutes(app: FastifyInstance, db: PrismaClient): Promise<void> {
  const requireAuth = makeAuthGuard(db);

  /** Player creates a deposit order */
  app.post("/payments/deposit", { preHandler: requireAuth }, async (req, reply) => {
    const body = req.body as { amount: string; method: string };
    if (!body.amount || !body.method) {
      return reply.code(400).send({ error: "amount and method required" });
    }

    const amount = BigInt(body.amount);
    if (amount <= 0n) {
      return reply.code(400).send({ error: "amount must be positive" });
    }

    // Mock payment gateway order (sandbox); production would call external provider
    const providerOrderId = `deposit_${Date.now()}_${Math.random().toString(36).slice(2)}`;
    const expiresAt = new Date(Date.now() + 30 * 60 * 1000); // 30 min expiry

    const order = await db.paymentOrder.create({
      data: {
        tenantId: req.tenant!.tenantId,
        userId: req.user!.userId,
        type: "DEPOSIT",
        status: "PENDING",
        amount,
        method: body.method,
        providerOrderId,
        expiresAt,
      },
    });

    return {
      orderId: order.id,
      providerOrderId,
      amount: order.amount.toString(),
      expiresAt: order.expiresAt,
      status: order.status,
    };
  });

  /** Player creates a withdrawal order */
  app.post("/payments/withdraw", { preHandler: requireAuth }, async (req, reply) => {
    const body = req.body as { amount: string; method: string; accountRef?: string };
    if (!body.amount || !body.method) {
      return reply.code(400).send({ error: "amount and method required" });
    }

    const amount = BigInt(body.amount);
    if (amount <= 0n) {
      return reply.code(400).send({ error: "amount must be positive" });
    }

    // Check wallet balance
    const wallet = await db.wallet.findFirst({
      where: { tenantId: req.tenant!.tenantId, userId: req.user!.userId },
    });
    if (!wallet || wallet.balance < amount) {
      return reply.code(400).send({ error: "Insufficient balance" });
    }

    // Create withdrawal order (pending admin approval)
    const order = await db.paymentOrder.create({
      data: {
        tenantId: req.tenant!.tenantId,
        userId: req.user!.userId,
        type: "WITHDRAWAL",
        status: "PENDING",
        amount,
        method: body.method,
      },
    });

    return {
      orderId: order.id,
      amount: order.amount.toString(),
      status: order.status,
    };
  });

  /** Payment gateway callback (webhook) — signed verification required in production */
  app.post("/payments/callback", async (req, reply) => {
    const body = req.body as { providerOrderId: string; status: string; signature?: string };
    if (!body.providerOrderId || !body.status) {
      return reply.code(400).send({ error: "providerOrderId and status required" });
    }

    // TODO: verify HMAC signature in production (shared secret with gateway)
    // For sandbox, we trust the callback

    const order = await db.paymentOrder.findFirst({
      where: { providerOrderId: body.providerOrderId },
      include: { user: true },
    });
    if (!order) {
      return reply.code(404).send({ error: "Order not found" });
    }
    if (order.status !== "PENDING") {
      return reply.code(409).send({ error: "Order already processed" });
    }

    if (order.type === "DEPOSIT" && body.status === "SUCCESS") {
      // Credit the wallet via ledger
      try {
        await applyLedgerCommand(db, order.tenantId, order.userId, {
          walletId: (await db.wallet.findFirstOrThrow({ where: { userId: order.userId, tenantId: order.tenantId } })).id,
          type: "DEPOSIT",
          amount: order.amount,
          referenceId: order.providerOrderId ?? undefined,
          referenceType: "PAYMENT_ORDER",
          idempotencyKey: `deposit_${order.id}`,
          description: `Deposit via ${order.method}`,
        });

        await db.paymentOrder.update({
          where: { id: order.id },
          data: { status: "COMPLETED", callbackPayload: body as any },
        });

        return { ok: true, status: "COMPLETED" };
      } catch (err) {
        if (err instanceof DuplicateCommandError) {
          // Already credited (idempotency)
          await db.paymentOrder.update({
            where: { id: order.id },
            data: { status: "COMPLETED", callbackPayload: body as any },
          });
          return { ok: true, status: "COMPLETED" };
        }
        throw err;
      }
    }

    if (body.status === "FAILED" || body.status === "EXPIRED") {
      await db.paymentOrder.update({
        where: { id: order.id },
        data: { status: body.status, callbackPayload: body as any },
      });
      return { ok: true, status: body.status };
    }

    return reply.code(400).send({ error: "Invalid status" });
  });

  /** Admin lists pending withdrawals */
  app.get("/admin/payments/pending", { preHandler: requireAuth }, async (req, reply) => {
    if (req.user!.role !== "ADMIN" && req.user!.role !== "MODERATOR") {
      return reply.code(403).send({ error: "Admin access required" });
    }

    const limit = Math.min(parseInt((req.query as any).limit ?? "50"), 200);
    const offset = parseInt((req.query as any).offset ?? "0");

    const [items, total] = await Promise.all([
      db.paymentOrder.findMany({
        where: { tenantId: req.tenant!.tenantId, type: "WITHDRAWAL", status: "PENDING" },
        include: { user: { select: { id: true, username: true, email: true } } },
        take: limit,
        skip: offset,
        orderBy: { createdAt: "asc" },
      }),
      db.paymentOrder.count({
        where: { tenantId: req.tenant!.tenantId, type: "WITHDRAWAL", status: "PENDING" },
      }),
    ]);
    return { items, total };
  });

  /** Admin approves withdrawal */
  app.patch("/admin/payments/:id/approve", { preHandler: requireAuth }, async (req, reply) => {
    if (req.user!.role !== "ADMIN" && req.user!.role !== "MODERATOR") {
      return reply.code(403).send({ error: "Admin access required" });
    }

    const { id } = req.params as { id: string };
    const order = await db.paymentOrder.findUnique({ where: { id } });
    if (!order || order.tenantId !== req.tenant!.tenantId) {
      return reply.code(404).send({ error: "Not found" });
    }
    if (order.type !== "WITHDRAWAL" || order.status !== "PENDING") {
      return reply.code(409).send({ error: "Not a pending withdrawal" });
    }

    // Debit the wallet via ledger
    await applyLedgerCommand(db, order.tenantId, order.userId, {
      walletId: (await db.wallet.findFirstOrThrow({ where: { userId: order.userId, tenantId: order.tenantId } })).id,
      type: "WITHDRAWAL",
      amount: order.amount,
      referenceId: order.id,
      referenceType: "PAYMENT_ORDER",
      idempotencyKey: `withdraw_${order.id}`,
      description: `Withdrawal via ${order.method}`,
    });

    await db.paymentOrder.update({
      where: { id },
      data: {
        status: "COMPLETED",
        reviewedById: req.user!.userId,
        reviewedAt: new Date(),
      },
    });

    return { ok: true, status: "COMPLETED" };
  });

  /** Admin rejects withdrawal */
  app.patch("/admin/payments/:id/reject", { preHandler: requireAuth }, async (req, reply) => {
    if (req.user!.role !== "ADMIN" && req.user!.role !== "MODERATOR") {
      return reply.code(403).send({ error: "Admin access required" });
    }

    const { id } = req.params as { id: string };
    const body = req.body as { reason: string };
    if (!body.reason) {
      return reply.code(400).send({ error: "reason required" });
    }

    const order = await db.paymentOrder.findUnique({ where: { id } });
    if (!order || order.tenantId !== req.tenant!.tenantId) {
      return reply.code(404).send({ error: "Not found" });
    }
    if (order.type !== "WITHDRAWAL" || order.status !== "PENDING") {
      return reply.code(409).send({ error: "Not a pending withdrawal" });
    }

    await db.paymentOrder.update({
      where: { id },
      data: {
        status: "REJECTED",
        reviewedById: req.user!.userId,
        reviewedAt: new Date(),
        rejectionReason: body.reason,
      },
    });

    return { ok: true, status: "REJECTED" };
  });
}