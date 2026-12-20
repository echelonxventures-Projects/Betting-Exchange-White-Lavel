import type { FastifyInstance } from "fastify";
import { PrismaClient } from "@prisma/client";
import { makeAuthGuard } from "./tenant.js";
import { applyLedgerCommand, DuplicateCommandError } from "@betx/db/ledger";

export async function casinoRoutes(app: FastifyInstance, db: PrismaClient): Promise<void> {
  const requireAuth = makeAuthGuard(db);

  /** Player lists available games */
  app.get("/casino/games", { preHandler: requireAuth }, async (req, reply) => {
    const category = (req.query as any).category;
    const where: any = { tenantId: req.tenant!.tenantId, isActive: true };
    if (category) where.category = category;

    const games = await db.gameCatalog.findMany({
      where,
      select: {
        id: true,
        name: true,
        provider: true,
        category: true,
        rtp: true,
        minBet: true,
        maxBet: true,
      },
      orderBy: { name: "asc" },
    });
    return { games };
  });

  /** Player starts a game session */
  app.post("/casino/session/start", { preHandler: requireAuth }, async (req, reply) => {
    const body = req.body as { gameId: string; betAmount: string };
    if (!body.gameId || !body.betAmount) {
      return reply.code(400).send({ error: "gameId and betAmount required" });
    }

    const game = await db.gameCatalog.findUnique({ where: { id: body.gameId } });
    if (!game || game.tenantId !== req.tenant!.tenantId || !game.isActive) {
      return reply.code(404).send({ error: "Game not found" });
    }

    const betAmount = BigInt(body.betAmount);
    if (betAmount < game.minBet || betAmount > game.maxBet) {
      return reply.code(400).send({ error: `Bet must be between ${game.minBet} and ${game.maxBet}` });
    }

    // Debit wallet via ledger
    const wallet = await db.wallet.findFirstOrThrow({
      where: { userId: req.user!.userId, tenantId: req.tenant!.tenantId },
    });

    try {
      await applyLedgerCommand(db, req.tenant!.tenantId, req.user!.userId, {
        walletId: wallet.id,
        type: "BET_PLACED",
        amount: betAmount,
        referenceType: "GAME_SESSION",
        idempotencyKey: `game_${Date.now()}_${Math.random().toString(36).slice(2)}`,
        description: `Casino bet: ${game.name}`,
      });
    } catch (err) {
      if (err instanceof DuplicateCommandError) {
        return reply.code(409).send({ error: "Session already started" });
      }
      throw err;
    }

    // Mock game session (sandbox); production would call external provider
    const session = await db.gameSession.create({
      data: {
        tenantId: req.tenant!.tenantId,
        userId: req.user!.userId,
        gameId: body.gameId,
        status: "ACTIVE",
        betAmount,
        roundId: `round_${Date.now()}_${Math.random().toString(36).slice(2)}`,
      },
    });

    return {
      sessionId: session.id,
      gameId: game.id,
      gameName: game.name,
      betAmount: session.betAmount.toString(),
      status: session.status,
      startedAt: session.startedAt,
    };
  });

  /** Player settles a game session (mock outcome; production calls provider webhook) */
  app.post("/casino/session/:id/settle", { preHandler: requireAuth }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const session = await db.gameSession.findUnique({ where: { id } });
    if (!session || session.tenantId !== req.tenant!.tenantId || session.userId !== req.user!.userId) {
      return reply.code(404).send({ error: "Session not found" });
    }
    if (session.status !== "ACTIVE") {
      return reply.code(409).send({ error: "Session already settled" });
    }

    // Mock outcome: 50% chance to win (sandbox); production calls provider
    const won = Math.random() < 0.5;
    const winAmount = won ? session.betAmount * 2n : 0n;

    if (won) {
      // Credit wallet via ledger
      await applyLedgerCommand(db, req.tenant!.tenantId, req.user!.userId, {
        walletId: (await db.wallet.findFirstOrThrow({ where: { userId: req.user!.userId, tenantId: req.tenant!.tenantId } })).id,
        type: "BET_WON",
        amount: winAmount,
        referenceId: id,
        referenceType: "GAME_SESSION",
        idempotencyKey: `game_win_${id}`,
        description: "Casino win",
      });
    }

    await db.gameSession.update({
      where: { id },
      data: {
        status: won ? "WON" : "LOST",
        winAmount,
        endedAt: new Date(),
        settledAt: new Date(),
      },
    });

    return {
      sessionId: id,
      status: won ? "WON" : "LOST",
      betAmount: session.betAmount.toString(),
      winAmount: winAmount.toString(),
    };
  });

  /** Player views session history */
  app.get("/casino/sessions", { preHandler: requireAuth }, async (req, reply) => {
    const limit = Math.min(parseInt((req.query as any).limit ?? "50"), 200);
    const offset = parseInt((req.query as any).offset ?? "0");

    const [items, total] = await Promise.all([
      db.gameSession.findMany({
        where: { tenantId: req.tenant!.tenantId, userId: req.user!.userId },
        include: { game: { select: { name: true, provider: true } } },
        take: limit,
        skip: offset,
        orderBy: { startedAt: "desc" },
      }),
      db.gameSession.count({
        where: { tenantId: req.tenant!.tenantId, userId: req.user!.userId },
      }),
    ]);
    return { items, total };
  });

  /** Admin adds a game to the catalog */
  app.post("/admin/casino/games", { preHandler: requireAuth }, async (req, reply) => {
    if (req.user!.role !== "ADMIN" && req.user!.role !== "MODERATOR") {
      return reply.code(403).send({ error: "Admin access required" });
    }

    const body = req.body as {
      name: string;
      provider: string;
      category: string;
      rtp: number;
      minBet: string;
      maxBet: string;
    };
    if (!body.name || !body.provider || !body.category || !body.minBet || !body.maxBet) {
      return reply.code(400).send({ error: "name, provider, category, minBet, maxBet required" });
    }

    const existing = await db.gameCatalog.findFirst({
      where: { tenantId: req.tenant!.tenantId, provider: body.provider, name: body.name },
    });
    if (existing) {
      return reply.code(409).send({ error: "Game already exists" });
    }

    const game = await db.gameCatalog.create({
      data: {
        tenantId: req.tenant!.tenantId,
        name: body.name,
        provider: body.provider,
        category: body.category,
        rtp: body.rtp ?? 9600,
        minBet: BigInt(body.minBet),
        maxBet: BigInt(body.maxBet),
      },
    });

    return { id: game.id, name: game.name };
  });
}