import type { FastifyInstance } from "fastify";
import type { PrismaClient } from "@prisma/client";
import { makeAuthGuard } from "./tenant.js";
import { placeOrder, cancelOrder, EngineError, type PlaceOrderInput } from "./engine.js";
import { checkRgLimits } from "./rg.js";

/**
 * Exchange surface: place/cancel back-lay orders, view own open orders.
 */
export async function exchangeRoutes(app: FastifyInstance, db: PrismaClient): Promise<void> {
  const requireAuth = makeAuthGuard(db);

  const errorStatus: Record<string, number> = {
    MARKET_NOT_FOUND: 404,
    SELECTION_NOT_FOUND: 404,
    MARKET_NOT_OPEN: 409,
    INSUFFICIENT_FUNDS: 422,
    INVALID_STAKE: 422,
    ODDS_REQUIRED: 422,
    ODDS_OUT_OF_RANGE: 422,
    NO_MATCHING_ORDERS: 409,
    ORDER_NOT_FOUND: 404,
    ORDER_ALREADY_FILLED: 409,
  };

  app.post<{
    Body: {
      marketId?: string;
      selectionId?: string;
      side?: "BACK" | "LAY";
      orderType?: "LIMIT" | "MARKET";
      odds?: number;
      stake?: string;
    };
  }>("/exchange/orders", { preHandler: requireAuth }, async (req, reply) => {
    const { marketId, selectionId, side, orderType, odds, stake } = req.body ?? {};
    if (!marketId || !selectionId || !stake) {
      return reply.status(400).send({ error: { code: "VALIDATION", message: "marketId, selectionId and stake required" } });
    }
    if (side !== "BACK" && side !== "LAY") {
      return reply.status(400).send({ error: { code: "VALIDATION", message: "side must be BACK or LAY" } });
    }
    const type = orderType ?? "LIMIT";
    if (type !== "LIMIT" && type !== "MARKET") {
      return reply.status(400).send({ error: { code: "VALIDATION", message: "orderType must be LIMIT or MARKET" } });
    }
    let stakeBig: bigint;
    try {
      stakeBig = BigInt(stake);
    } catch {
      return reply.status(400).send({ error: { code: "VALIDATION", message: "stake must be an integer string" } });
    }
    if (stakeBig <= 0n) {
      return reply.status(400).send({ error: { code: "VALIDATION", message: "stake must be positive" } });
    }

    // Check responsible-gaming wager limit before proceeding.
    const rgError = await checkRgLimits(db, req.userId!, {
      type: "WAGER",
      amount: stakeBig,
    });
    if (rgError) {
      return reply.status(403).send({ error: { code: rgError.code, message: rgError.message } });
    }

    const input: PlaceOrderInput = {
      tenantId: req.tenant!.tenantId,
      userId: req.userId!,
      marketId,
      selectionId,
      side,
      orderType: type,
      ...(odds !== undefined ? { odds } : {}),
      stake: stakeBig,
    };

    try {
      const result = await placeOrder(db, input);
      return reply.status(201).send({
        orderId: result.orderId,
        status: result.status,
        matchedStake: result.matchedStake.toString(),
        unmatchedStake: result.unmatchedStake.toString(),
        liability: result.liability.toString(),
        matchedLiability: result.matchedLiability.toString(),
        matches: result.matches,
      });
    } catch (err) {
      if (err instanceof EngineError) {
        return reply
          .status(errorStatus[err.code] ?? 500)
          .send({ error: { code: err.code, message: err.code } });
      }
      throw err;
    }
  });

  app.delete<{ Params: { orderId: string } }>(
    "/exchange/orders/:orderId",
    { preHandler: requireAuth },
    async (req, reply) => {
      try {
        await cancelOrder(db, {
          tenantId: req.tenant!.tenantId,
          userId: req.userId!,
          orderId: req.params.orderId,
        });
        return reply.status(204).send();
      } catch (err) {
        if (err instanceof EngineError) {
          return reply
            .status(errorStatus[err.code] ?? 500)
            .send({ error: { code: err.code, message: err.code } });
        }
        throw err;
      }
    },
  );

  app.get("/exchange/orders", { preHandler: requireAuth }, async (req, reply) => {
    const orders = await db.order.findMany({
      where: {
        tenantId: req.tenant!.tenantId,
        userId: req.userId!,
        status: { in: ["PENDING", "PARTIAL"] },
      },
      include: { market: { select: { id: true, name: true } } },
      orderBy: { createdAt: "desc" },
    });
    return reply.send({
      orders: orders.map((o) => ({
        id: o.id,
        marketId: o.marketId,
        marketName: o.market.name,
        selectionId: o.selectionId,
        side: o.side,
        odds: o.odds.toString(),
        stake: o.stake.toString(),
        matchedStake: o.matchedStake.toString(),
        unmatchedStake: o.unmatchedStake.toString(),
        liability: o.liability.toString(),
        status: o.status,
        createdAt: o.createdAt,
      })),
    });
  });
}