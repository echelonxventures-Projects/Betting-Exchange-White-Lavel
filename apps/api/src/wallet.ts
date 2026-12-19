import type { FastifyInstance } from "fastify";
import type { PrismaClient } from "@prisma/client";
import {
  depositRequestSchema,
  withdrawalRequestSchema,
  walletSchema,
  type WalletDto,
  type TransactionDto,
} from "@betx/contracts";
import { applyLedgerCommand, InsufficientFundsError, DuplicateCommandError } from "@betx/db/ledger";
import { makeAuthGuard } from "./tenant.js";
import { checkRgLimits } from "./rg.js";

function toWalletDto(w: {
  id: string;
  currency: string;
  balance: bigint;
  lockedBalance: bigint;
  exposure: bigint;
}): WalletDto {
  return {
    id: w.id,
    currency: w.currency,
    balance: w.balance.toString(),
    lockedBalance: w.lockedBalance.toString(),
    exposure: w.exposure.toString(),
  };
}

export async function walletRoutes(app: FastifyInstance, db: PrismaClient): Promise<void> {
  const requireAuth = makeAuthGuard(db);

  app.get("/wallet", { preHandler: requireAuth }, async (req, reply) => {
    const wallets = await db.wallet.findMany({
      where: { userId: req.userId!, tenantId: req.tenant!.tenantId },
    });
    return reply.send({ wallets: wallets.map(toWalletDto) });
  });

  app.post<{ Body: unknown }>("/wallet/deposit", { preHandler: requireAuth }, async (req, reply) => {
    const parsed = depositRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.status(400).send({
        error: { code: "VALIDATION", message: parsed.error.issues[0]?.message ?? "Invalid request" },
      });
    }
    // Check responsible-gaming deposit limit before proceeding.
    const rgError = await checkRgLimits(db, req.userId!, {
      type: "DEPOSIT",
      amount: parsed.data.amount,
    });
    if (rgError) {
      return reply.status(403).send({ error: { code: rgError.code, message: rgError.message } });
    }

    const wallet = await db.wallet.findFirstOrThrow({
      where: { userId: req.userId!, tenantId: req.tenant!.tenantId },
    });
    try {
      const result = await applyLedgerCommand(db, req.tenant!.tenantId, req.userId!, {
        walletId: wallet.id,
        type: "DEPOSIT",
        amount: parsed.data.amount,
        referenceId: parsed.data.reference,
        referenceType: "DEPOSIT_GATEWAY",
        idempotencyKey: parsed.data.idempotencyKey,
        description: "Deposit",
      });
      return reply.status(201).send({ transactionId: result.transactionId, balanceAfter: result.balanceAfter.toString() });
    } catch (err) {
      if (err instanceof DuplicateCommandError) {
        return reply.status(409).send({ error: { code: "DUPLICATE", message: "This idempotency key was already used" } });
      }
      throw err;
    }
  });

  app.post<{ Body: unknown }>("/wallet/withdraw", { preHandler: requireAuth }, async (req, reply) => {
    const parsed = withdrawalRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.status(400).send({
        error: { code: "VALIDATION", message: parsed.error.issues[0]?.message ?? "Invalid request" },
      });
    }
    const wallet = await db.wallet.findFirstOrThrow({
      where: { userId: req.userId!, tenantId: req.tenant!.tenantId },
    });
    try {
      const result = await applyLedgerCommand(db, req.tenant!.tenantId, req.userId!, {
        walletId: wallet.id,
        type: "WITHDRAWAL",
        amount: parsed.data.amount,
        referenceId: parsed.data.reference,
        referenceType: "WITHDRAWAL_GATEWAY",
        idempotencyKey: parsed.data.idempotencyKey,
        description: "Withdrawal",
      });
      return reply.status(201).send({ transactionId: result.transactionId, balanceAfter: result.balanceAfter.toString() });
    } catch (err) {
      if (err instanceof InsufficientFundsError) {
        return reply.status(422).send({
          error: { code: "INSUFFICIENT_FUNDS", message: `Balance ${err.available} is less than required ${err.required}` },
        });
      }
      if (err instanceof DuplicateCommandError) {
        return reply.status(409).send({ error: { code: "DUPLICATE", message: "This idempotency key was already used" } });
      }
      throw err;
    }
  });

  app.get<{ Querystring: { limit?: string } }>(
    "/wallet/transactions",
    { preHandler: requireAuth },
    async (req, reply) => {
      const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 200);
      const txs = await db.transaction.findMany({
        where: { userId: req.userId!, tenantId: req.tenant!.tenantId },
        orderBy: { createdAt: "desc" },
        take: limit,
      });
      const body: TransactionDto[] = txs.map((t) => ({
        id: t.id,
        type: t.type,
        status: t.status,
        amount: t.amount.toString(),
        fee: t.fee.toString(),
        currency: t.currency,
        createdAt: t.createdAt.toISOString(),
      }));
      return reply.send({ transactions: body });
    },
  );
}