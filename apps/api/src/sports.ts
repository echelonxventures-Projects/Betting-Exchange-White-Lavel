import type { FastifyInstance } from "fastify";
import type { PrismaClient } from "@prisma/client";
import { makeAuthGuard } from "./tenant.js";
import { makeRoleGuard } from "./roles.js";

/**
 * Sportsbook surface: read-only catalog (sports, events, markets, selections)
 * for players; staff can create events and markets.
 */
export async function sportsRoutes(app: FastifyInstance, db: PrismaClient): Promise<void> {
  const requireAuth = makeAuthGuard(db);

  // ---- Public catalog (player session required so every read is tenant-scoped) ----

  app.get("/sports", { preHandler: requireAuth }, async (_req, reply) => {
    const sports = await db.sport.findMany({ orderBy: { sortOrder: "asc" } });
    return reply.send({ sports });
  });

  app.get<{ Querystring: { sport?: string; status?: string; limit?: string } }>(
    "/events",
    { preHandler: requireAuth },
    async (req, reply) => {
      const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 200);
      const sport = req.query.sport
        ? await db.sport.findUnique({ where: { slug: req.query.sport } })
        : null;
      if (req.query.sport && !sport) {
        return reply.status(404).send({ error: { code: "NOT_FOUND", message: "Unknown sport" } });
      }
      const events = await db.event.findMany({
        where: {
          tenantId: req.tenant!.tenantId,
          ...(sport ? { sportId: sport.id } : {}),
          ...(req.query.status ? { status: req.query.status as never } : {}),
        },
        include: {
          sport: { select: { slug: true, name: true } },
          markets: {
            where: { status: "OPEN" },
            include: { selections: { orderBy: { id: "asc" } } },
            orderBy: { createdAt: "asc" },
          },
        },
        orderBy: { startsAt: "asc" },
        take: limit,
      });
      return reply.send({ events });
    },
  );

  app.get<{ Params: { id: string } }>(
    "/markets/:id",
    { preHandler: requireAuth },
    async (req, reply) => {
      const market = await db.market.findFirst({
        where: { id: req.params.id, tenantId: req.tenant!.tenantId },
        include: {
          event: { select: { id: true, name: true, startsAt: true, status: true } },
          selections: true,
        },
      });
      if (!market) return reply.status(404).send({ error: { code: "NOT_FOUND", message: "Market not found" } });
      return reply.send(market);
    },
  );

  // ---- Order book snapshot ----

  app.get<{ Params: { marketId: string } }>(
    "/markets/:marketId/book",
    { preHandler: requireAuth },
    async (req, reply) => {
      const market = await db.market.findFirst({
        where: { id: req.params.marketId, tenantId: req.tenant!.tenantId },
        include: { selections: true },
      });
      if (!market) return reply.status(404).send({ error: { code: "NOT_FOUND", message: "Market not found" } });

      const book = await Promise.all(
        market.selections.map(async (sel) => {
          const [back, lay] = await Promise.all([
            db.order.aggregate({
              where: { marketId: market.id, selectionId: sel.id, side: "BACK", status: { in: ["PENDING", "PARTIAL"] } },
              _sum: { unmatchedStake: true },
            }),
            db.order.aggregate({
              where: { marketId: market.id, selectionId: sel.id, side: "LAY", status: { in: ["PENDING", "PARTIAL"] } },
              _sum: { unmatchedStake: true },
            }),
          ]);
          return {
            selectionId: sel.id,
            name: sel.name,
            backAvailable: (back._sum.unmatchedStake ?? 0n).toString(),
            layAvailable: (lay._sum.unmatchedStake ?? 0n).toString(),
          };
        }),
      );
      return reply.send({ marketId: market.id, book });
    },
  );

  // ---- Staff: create events & markets ----

  const requireStaff = makeRoleGuard(db, ["ADMIN", "MODERATOR"]);

  app.post<{
    Body: {
      sportSlug?: string;
      name?: string;
      homeTeam?: string;
      awayTeam?: string;
      startsAt?: string;
      externalId?: string;
    };
  }>("/admin/events", { preHandler: requireStaff }, async (req, reply) => {
    const { sportSlug, name, homeTeam, awayTeam, startsAt, externalId } = req.body ?? {};
    if (!sportSlug || !name || !homeTeam || !awayTeam || !startsAt) {
      return reply.status(400).send({ error: { code: "VALIDATION", message: "sportSlug, name, homeTeam, awayTeam, startsAt required" } });
    }
    const sport = await db.sport.findUnique({ where: { slug: sportSlug } });
    if (!sport) return reply.status(404).send({ error: { code: "NOT_FOUND", message: "Unknown sport" } });
    const starts = new Date(startsAt);
    if (Number.isNaN(starts.getTime())) {
      return reply.status(400).send({ error: { code: "VALIDATION", message: "startsAt must be an ISO date" } });
    }
    const event = await db.event.create({
      data: {
        tenantId: req.tenant!.tenantId,
        sportId: sport.id,
        externalId: externalId ?? null,
        name,
        homeTeam,
        awayTeam,
        startsAt: starts,
      },
    });
    return reply.status(201).send(event);
  });

  app.post<{
    Body: {
      eventId?: string;
      name?: string;
      matchType?: string;
      selections?: { name: string; odds: number; line?: number }[];
    };
  }>("/admin/markets", { preHandler: requireStaff }, async (req, reply) => {
    const { eventId, name, matchType, selections } = req.body ?? {};
    if (!eventId || !name || !selections || selections.length < 2) {
      return reply.status(400).send({ error: { code: "VALIDATION", message: "eventId, name and >=2 selections required" } });
    }
    const event = await db.event.findFirst({ where: { id: eventId, tenantId: req.tenant!.tenantId } });
    if (!event) return reply.status(404).send({ error: { code: "NOT_FOUND", message: "Event not found" } });
    for (const s of selections) {
      if (!s.name || typeof s.odds !== "number" || s.odds <= 1) {
        return reply.status(400).send({ error: { code: "VALIDATION", message: "Each selection needs name and odds > 1" } });
      }
    }
    const market = await db.market.create({
      data: {
        tenantId: req.tenant!.tenantId,
        eventId: event.id,
        name,
        matchType: (matchType as "PRE_MATCH" | "IN_PLAY" | "OUTRIGHT") ?? "PRE_MATCH",
        selections: {
          create: selections.map((s) => ({ name: s.name, odds: s.odds, line: s.line })),
        },
      },
      include: { selections: true },
    });
    return reply.status(201).send(market);
  });
}