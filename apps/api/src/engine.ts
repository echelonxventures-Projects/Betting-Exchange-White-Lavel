import type { PrismaClient } from "@prisma/client";
import { Prisma } from "@prisma/client";

/**
 * Exchange matching engine — price-time priority, no float money.
 *
 * Conventions (documented in docs/planning/DECISION_LOG.md):
 * - Odds are Decimal(10,3); stake/liability are BigInt minor units.
 * - BACK stake = amount risked. BACK liability = stake * (odds - 1).
 * - LAY stake = the amount offered at the selection; LAY liability =
 *   stake * (odds - 1) — what the layer pays if the selection loses.
 * - A BACK taker matches LAY makers with odds >= taker odds, and vice versa.
 * - The trade price is the MAKER's odds (resting order wins price priority).
 * - No funds move at match time: liability is reserved on the wallets
 *   (lockedBalance += liability for both sides) and settled when the market is
 *   settled. This keeps the exchange books reconcilable with applyLedgerCommand.
 * - Matching runs inside one DB transaction per taker order; makers and the
 *   market row are locked with SELECT ... FOR UPDATE to serialise concurrent
 *   takers on a market.
 */

export interface PlaceOrderInput {
  tenantId: string;
  userId: string;
  marketId: string;
  selectionId: string;
  side: "BACK" | "LAY";
  orderType: "LIMIT" | "MARKET";
  odds?: number; // required for LIMIT
  stake: bigint; // integer minor units (BACK: stake; LAY: liability cap)
  minFillStake?: bigint; // MARKET orders: fill at least this much or cancel+release
}

export interface PlaceOrderResult {
  orderId: string;
  status: "PENDING" | "PARTIAL" | "MATCHED" | "CANCELLED";
  matchedStake: bigint;
  unmatchedStake: bigint;
  liability: bigint; // full reservation locked on the wallet
  matchedLiability: bigint; // portion locked for the matched stake
  matches: { makerOrderId: string; odds: string; stake: string }[];
}

export class EngineError extends Error {
  constructor(public code: string) {
    super(code);
    this.name = "EngineError";
  }
}

/** Liability for an order: stake * (odds - 1), floored to minor units. */
export function computeLiability(side: "BACK" | "LAY", stake: bigint, odds: Prisma.Decimal): bigint {
  const raw = new Prisma.Decimal(stake.toString()).mul(odds.minus(1));
  return BigInt(raw.toFixed(0, Prisma.Decimal.ROUND_FLOOR));
}

/** Return = stake + profit if a BACK bet wins. */
export function computeReturn(stake: bigint, odds: Prisma.Decimal): bigint {
  return stake + computeLiability("BACK", stake, odds);
}

export async function placeOrder(db: PrismaClient, input: PlaceOrderInput): Promise<PlaceOrderResult> {
  return db.$transaction(async (tx) => {
    if (input.stake <= 0n) throw new EngineError("INVALID_STAKE");

    // Lock the market row to serialise matching on it.
    const market = await tx.$queryRaw<{ id: string; status: string }[]>`
      SELECT id, status FROM markets WHERE id = ${input.marketId} FOR UPDATE
    `;
    if (market.length === 0) throw new EngineError("MARKET_NOT_FOUND");
    if (market[0]!.status !== "OPEN") throw new EngineError("MARKET_NOT_OPEN");

    const selection = await tx.selection.findFirst({
      where: { id: input.selectionId, marketId: input.marketId },
    });
    if (!selection) throw new EngineError("SELECTION_NOT_FOUND");

    // MARKET orders price at the best opposite price in the book.
    const limitPrice =
      input.orderType === "LIMIT"
        ? requireOdds(input)
        : await bestOppositePrice(tx, input);
    if (limitPrice === null) throw new EngineError("NO_MATCHING_ORDERS");

    // Liability for both sides: stake * (odds - 1).
    // BACK: profit if the selection wins. LAY: what the layer pays if the
    // selection loses (they owe stake*(odds-1) at these odds).
    const liability = computeLiability(input.side, input.stake, limitPrice);
    if (liability <= 0n) throw new EngineError("INVALID_STAKE");

    // Lock and check the taker wallet.
    const takerWallet = await tx.wallet.findFirstOrThrow({
      where: { userId: input.userId, tenantId: input.tenantId },
    });
    const available = takerWallet.balance - takerWallet.lockedBalance;
    if (available < liability) throw new EngineError("INSUFFICIENT_FUNDS");

    // Create the taker order.
    const taker = await tx.order.create({
      data: {
        tenantId: input.tenantId,
        userId: input.userId,
        marketId: input.marketId,
        selectionId: input.selectionId,
        side: input.side,
        orderType: input.orderType,
        odds: limitPrice,
        stake: input.stake,
        matchedStake: 0n,
        unmatchedStake: input.stake,
        liability,
        status: "PENDING",
      },
    });

    // Reserve the taker's liability immediately (covers worst case even if
    // unfilled odds improve later — we reserve at limit price, the worst for BACK).
    await tx.wallet.update({
      where: { id: takerWallet.id },
      data: { lockedBalance: { increment: liability } },
    });

    // Makers: opposite side, price-crossing, price-time priority, row-locked.
    const makers = await tx.$queryRaw<
      { id: string; odds: Prisma.Decimal; unmatched: bigint; liability: bigint; user_id: string }[]
    >`
      SELECT o.id, o.odds, o."unmatchedStake" AS unmatched, o.liability, o."userId" AS user_id
      FROM orders o
      WHERE o."marketId" = ${input.marketId}
        AND o."selectionId" = ${input.selectionId}
        AND o.side = ${input.side === "BACK" ? "LAY" : "BACK"}::"OrderSide"
        AND o.status IN ('PENDING','PARTIAL')
        AND o."unmatchedStake" > 0::bigint
        AND ${input.side === "BACK"
          ? Prisma.sql`o.odds >= ${limitPrice}::numeric`
          : Prisma.sql`o.odds <= ${limitPrice}::numeric`}
      ORDER BY o.odds ${input.side === "BACK" ? Prisma.sql`DESC` : Prisma.sql`ASC`}, o."createdAt" ASC
      FOR UPDATE
    `;

    const matches: PlaceOrderResult["matches"] = [];
    let remaining = input.stake;

    for (const maker of makers) {
      if (remaining <= 0n) break;
      let fill = remaining < maker.unmatched ? remaining : maker.unmatched;
      const tradeOdds = maker.odds; // maker price wins

      // A LAY maker can only take on as much liability as they reserved:
      // trim the fill so tradeOdds-adjusted exposure stays within their
      // remaining liability. BACK makers risk their own stake (already locked).
      if (input.side === "BACK") {
        // LAY maker pays out (tradeOdds - 1) per unit of fill.
        const perUnit = new Prisma.Decimal(tradeOdds.minus(1).toString());
        if (perUnit.lte(0)) continue;
        const trimmed = BigInt(
          new Prisma.Decimal(maker.liability.toString()).div(perUnit).toFixed(0, Prisma.Decimal.ROUND_FLOOR),
        );
        if (trimmed <= 0n) continue; // maker cannot cover any of it
        if (fill > trimmed) fill = trimmed;
      }

      // Update maker.
      await tx.order.update({
        where: { id: maker.id },
        data: {
          matchedStake: { increment: fill },
          unmatchedStake: { decrement: fill },
          status: maker.unmatched === fill ? "MATCHED" : "PARTIAL",
        },
      });

      await tx.orderMatch.create({
        data: {
          tenantId: input.tenantId,
          makerOrderId: maker.id,
          takerOrderId: taker.id,
          marketId: input.marketId,
          selectionId: input.selectionId,
          odds: tradeOdds,
          stake: fill,
        },
      });

      matches.push({ makerOrderId: maker.id, odds: tradeOdds.toString(), stake: fill.toString() });
      remaining -= fill;
    }

    const matchedStake0 = input.stake - remaining;
    let matchedStake = matchedStake0;
    let status: PlaceOrderResult["status"];
    if (matchedStake === input.stake) status = "MATCHED";
    else if (matchedStake > 0n) status = "PARTIAL";
    else status = input.orderType === "MARKET" ? "CANCELLED" : "PENDING";

    // MARKET orders with insufficient fill: cancel and release the reservation.
    if (
      input.orderType === "MARKET" &&
      matchedStake < (input.minFillStake ?? input.stake) &&
      matchedStake < input.stake
    ) {
      status = "CANCELLED";
      remaining = input.stake;
      matchedStake = 0n;
    }

    // Release only what is NOT reserved by a live order:
    // - MATCHED/PARTIAL: keep liability for the matched stake (the open
    //   remainder stays reserved against the order's unmatchedStake).
    // - CANCELLED (MARKET with no fill): release everything.
    // - PENDING (LIMIT resting): keep the full reservation.
    const matchedLiability =
      matchedStake > 0n ? (liability * matchedStake) / input.stake : liability;
    let releaseLiability = 0n;
    if (status === "CANCELLED") {
      releaseLiability = liability;
    } else if (status === "MATCHED") {
      releaseLiability = liability - matchedLiability; // 0 when fully matched
    }
    if (releaseLiability > 0n) {
      await tx.wallet.update({
        where: { id: takerWallet.id },
        data: { lockedBalance: { decrement: releaseLiability } },
      });
    }
    if (status === "CANCELLED") {
      await tx.order.update({ where: { id: taker.id }, data: { liability: 0n, unmatchedStake: 0n } });
    } else if (status === "MATCHED" && matchedLiability !== liability) {
      await tx.order.update({ where: { id: taker.id }, data: { liability: matchedLiability } });
    }

    return {
      orderId: taker.id,
      status,
      matchedStake,
      unmatchedStake: remaining,
      liability, // full reservation (what was locked on the wallet)
      matchedLiability, // portion locked for the matched stake
      matches,
    };
  });
}

function requireOdds(input: PlaceOrderInput): Prisma.Decimal {
  if (input.odds === undefined) throw new EngineError("ODDS_REQUIRED");
  const odds = new Prisma.Decimal(input.odds);
  if (odds.lte(1) || odds.gt(1000)) throw new EngineError("ODDS_OUT_OF_RANGE");
  return odds;
}

/** Best opposite price resting in the book (taker's view of the market). */
async function bestOppositePrice(
  tx: Prisma.TransactionClient,
  input: PlaceOrderInput,
): Promise<Prisma.Decimal | null> {
  const rows = await tx.$queryRaw<{ odds: Prisma.Decimal }[]>`
    SELECT o.odds
    FROM orders o
    WHERE o."marketId" = ${input.marketId}
      AND o."selectionId" = ${input.selectionId}
      AND o.side = ${input.side === "BACK" ? "LAY" : "BACK"}::"OrderSide"
      AND o.status IN ('PENDING','PARTIAL')
      AND o."unmatchedStake" > 0::bigint
    ORDER BY o.odds ${input.side === "BACK" ? Prisma.sql`ASC` : Prisma.sql`DESC`}
    LIMIT 1
  `;
  return rows.length > 0 ? rows[0]!.odds : null;
}

/** Cancel a resting order and release its locked liability. */
export async function cancelOrder(
  db: PrismaClient,
  params: { tenantId: string; userId: string; orderId: string },
): Promise<void> {
  await db.$transaction(async (tx) => {
    const order = await tx.order.findFirst({
      where: { id: params.orderId, tenantId: params.tenantId, userId: params.userId },
    });
    if (!order) throw new EngineError("ORDER_NOT_FOUND");
    if (order.unmatchedStake <= 0n) throw new EngineError("ORDER_ALREADY_FILLED");
    const wallet = await tx.wallet.findFirstOrThrow({
      where: { userId: params.userId, tenantId: params.tenantId },
    });
    const release = order.liability; // full remaining reservation is released
    await tx.order.update({
      where: { id: order.id },
      data: { status: "CANCELLED", liability: 0n, unmatchedStake: 0n },
    });
    await tx.wallet.update({
      where: { id: wallet.id },
      data: { lockedBalance: { decrement: release } },
    });
  });
}