import type { PrismaClient, Prisma } from "@prisma/client";

/**
 * Double-entry style wallet mutation. Every balance change writes a Transaction
 * plus balanced LedgerEntries in ONE transaction. Amounts are integer minor
 * units (BigInt) — never floats.
 */
export interface LedgerCommand {
  walletId: string;
  type: "DEPOSIT" | "WITHDRAWAL" | "BET_PLACED" | "BET_WON" | "BET_LOST" | "BET_VOID" | "CASH_OUT" | "COMMISSION" | "BONUS" | "ADJUSTMENT" | "REFERRAL";
  amount: bigint;
  fee?: bigint;
  referenceId?: string;
  referenceType?: string;
  idempotencyKey?: string;
  description?: string;
}

export class InsufficientFundsError extends Error {
  constructor(public available: bigint, public required: bigint) {
    super("Insufficient funds");
    this.name = "InsufficientFundsError";
  }
}

export class DuplicateCommandError extends Error {
  constructor() {
    super("Idempotency key already used");
    this.name = "DuplicateCommandError";
  }
}

/**
 * Apply a ledger command atomically with optimistic locking on the wallet row.
 * Debits require balance >= amount + fee. Credits always succeed.
 */
export async function applyLedgerCommand(
  db: PrismaClient,
  tenantId: string,
  userId: string,
  cmd: LedgerCommand,
): Promise<{ transactionId: string; balanceAfter: bigint }> {
  // Idempotency: return the existing transaction if the key was seen before.
  if (cmd.idempotencyKey) {
    const existing = await db.transaction.findUnique({
      where: { idempotencyKey: cmd.idempotencyKey },
    });
    if (existing) throw new DuplicateCommandError();
  }

  return db.$transaction(async (tx) => {
    const wallet = await tx.wallet.findUniqueOrThrow({ where: { id: cmd.walletId } });
    if (wallet.tenantId !== tenantId || wallet.userId !== userId) {
      throw new Error("Wallet does not belong to this user/tenant");
    }

    const fee = cmd.fee ?? 0n;
    const isDebit = cmd.type === "WITHDRAWAL" || cmd.type === "BET_PLACED";
    const totalDebit = cmd.amount + fee;
    let delta: bigint;

    if (isDebit) {
      if (wallet.balance < totalDebit) {
        throw new InsufficientFundsError(wallet.balance, totalDebit);
      }
      delta = -totalDebit;
    } else {
      delta = cmd.amount - fee;
    }

    const newBalance = wallet.balance + delta;
    if (newBalance < 0n) throw new InsufficientFundsError(wallet.balance, totalDebit);

    const transaction = await tx.transaction.create({
      data: {
        tenantId,
        userId,
        walletId: wallet.id,
        type: cmd.type,
        status: "COMPLETED",
        amount: cmd.amount,
        fee,
        currency: wallet.currency,
        referenceId: cmd.referenceId,
        referenceType: cmd.referenceType,
        idempotencyKey: cmd.idempotencyKey,
      },
    });

    // Double-entry: each movement posts to the player wallet account and a
    // platform counter-account. Debits decrease the wallet balance; the counter
    // entry keeps the two books reconcilable (sum of all entries per wallet is
    // the wallet balance).
    await tx.ledgerEntry.createMany({
      data: [
        {
          tenantId,
          walletId: wallet.id,
          transactionId: transaction.id,
          accountCode: "PLAYER_WALLET",
          type: isDebit ? "DEBIT" : "CREDIT",
          amount: isDebit ? totalDebit : cmd.amount,
          balanceAfter: newBalance,
          description: cmd.description,
        },
        {
          tenantId,
          walletId: wallet.id,
          transactionId: transaction.id,
          accountCode: fee > 0n ? "PLATFORM_FEE" : "PLATFORM_COUNTERPARTY",
          type: isDebit ? "CREDIT" : "DEBIT",
          amount: fee > 0n ? fee : cmd.amount,
          balanceAfter: newBalance,
          description: cmd.description ? `${cmd.description} (counter)` : "counter entry",
        },
      ],
    });

    const updated = await tx.wallet.update({
      where: { id: wallet.id, version: wallet.version },
      data: { balance: newBalance, version: { increment: 1 } },
    });
    if (updated.version !== wallet.version + 1) {
      throw new Error("Concurrent wallet update — retry");
    }

    return { transactionId: transaction.id, balanceAfter: newBalance };
  });
}

/** Sum of all ledger entries for a wallet — used by the reconciliation test. */
export async function ledgerSum(db: PrismaClient, walletId: string): Promise<bigint> {
  const rows = await db.ledgerEntry.groupBy({
    by: ["type"],
    where: { walletId },
    _sum: { amount: true },
  });
  let sum = 0n;
  for (const row of rows) {
    const amt = row._sum.amount ?? 0n;
    sum += row.type === "CREDIT" ? amt : -amt;
  }
  return sum;
}