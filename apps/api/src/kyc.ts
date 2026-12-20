import type { FastifyInstance } from "fastify";
import { PrismaClient } from "@prisma/client";
import { makeAuthGuard } from "./tenant.js";

export async function kycRoutes(app: FastifyInstance, db: PrismaClient): Promise<void> {
  const requireAuth = makeAuthGuard(db);

  /** Player submits KYC documents */
  app.post("/kyc/submit", { preHandler: requireAuth }, async (req, reply) => {
    const body = req.body as { documentType: string; documentNumber: string; selfieUrl?: string };
    if (!body.documentType || !body.documentNumber) {
      return reply.code(400).send({ error: "documentType and documentNumber required" });
    }

    // Hash document number for duplicate detection (never store plaintext)
    const crypto = await import("crypto");
    const documentHash = crypto.createHash("sha256").update(body.documentNumber).digest("hex");

    // Check for duplicate document
    const existing = await db.kycVerification.findFirst({
      where: { tenantId: req.tenant!.tenantId, documentHash },
    });
    if (existing) {
      return reply.code(409).send({ error: "Document already submitted" });
    }

    // Check if user already has a pending/verified verification
    const userKyc = await db.kycVerification.findUnique({
      where: { userId: req.user!.userId },
    });
    if (userKyc && userKyc.status === "PENDING") {
      return reply.code(409).send({ error: "KYC already pending" });
    }
    if (userKyc && userKyc.status === "VERIFIED") {
      return reply.code(409).send({ error: "KYC already verified" });
    }

    const verification = await db.kycVerification.create({
      data: {
        tenantId: req.tenant!.tenantId,
        userId: req.user!.userId,
        status: "PENDING",
        documentType: body.documentType,
        documentNumber: body.documentNumber, // TODO: encrypt at rest in production
        documentHash,
        selfieUrl: body.selfieUrl,
      },
    });

    // Update user status to PENDING_VERIFICATION
    await db.user.update({
      where: { id: req.user!.userId },
      data: { status: "PENDING_VERIFICATION" },
    });

    return { id: verification.id, status: verification.status };
  });

  /** Player checks their KYC status */
  app.get("/kyc/status", { preHandler: requireAuth }, async (req, reply) => {
    const verification = await db.kycVerification.findUnique({
      where: { userId: req.user!.userId },
    });
    if (!verification) {
      return reply.code(404).send({ error: "KYC not started" });
    }
    return {
      id: verification.id,
      status: verification.status,
      documentType: verification.documentType,
      reviewedAt: verification.reviewedAt,
      rejectionReason: verification.rejectionReason,
      expiresAt: verification.expiresAt,
    };
  });

  /** Admin lists pending KYC verifications */
  app.get("/admin/kyc/pending", { preHandler: requireAuth }, async (req, reply) => {
    if (req.user!.role !== "ADMIN" && req.user!.role !== "MODERATOR") {
      return reply.code(403).send({ error: "Admin access required" });
    }
    const limit = Math.min(parseInt((req.query as any).limit ?? "50"), 200);
    const offset = parseInt((req.query as any).offset ?? "0");
    const [items, total] = await Promise.all([
      db.kycVerification.findMany({
        where: { tenantId: req.tenant!.tenantId, status: "PENDING" },
        include: { user: { select: { id: true, username: true, email: true } } },
        take: limit,
        skip: offset,
        orderBy: { createdAt: "asc" },
      }),
      db.kycVerification.count({ where: { tenantId: req.tenant!.tenantId, status: "PENDING" } }),
    ]);
    return { items, total };
  });

  /** Admin approves KYC */
  app.patch("/admin/kyc/:id/approve", { preHandler: requireAuth }, async (req, reply) => {
    if (req.user!.role !== "ADMIN" && req.user!.role !== "MODERATOR") {
      return reply.code(403).send({ error: "Admin access required" });
    }
    const { id } = req.params as { id: string };
    const verification = await db.kycVerification.findUnique({ where: { id } });
    if (!verification || verification.tenantId !== req.tenant!.tenantId) {
      return reply.code(404).send({ error: "Not found" });
    }
    if (verification.status !== "PENDING") {
      return reply.code(409).send({ error: "Not pending" });
    }

    const expiresAt = new Date();
    expiresAt.setFullYear(expiresAt.getFullYear() + 2); // 2-year validity

    await db.kycVerification.update({
      where: { id },
      data: {
        status: "VERIFIED",
        reviewedById: req.user!.userId,
        reviewedAt: new Date(),
        expiresAt,
      },
    });

    // Update user status to ACTIVE
    await db.user.update({
      where: { id: verification.userId },
      data: { status: "ACTIVE" },
    });

    return { ok: true };
  });

  /** Admin rejects KYC */
  app.patch("/admin/kyc/:id/reject", { preHandler: requireAuth }, async (req, reply) => {
    if (req.user!.role !== "ADMIN" && req.user!.role !== "MODERATOR") {
      return reply.code(403).send({ error: "Admin access required" });
    }
    const { id } = req.params as { id: string };
    const body = req.body as { reason: string };
    if (!body.reason) {
      return reply.code(400).send({ error: "reason required" });
    }

    const verification = await db.kycVerification.findUnique({ where: { id } });
    if (!verification || verification.tenantId !== req.tenant!.tenantId) {
      return reply.code(404).send({ error: "Not found" });
    }
    if (verification.status !== "PENDING") {
      return reply.code(409).send({ error: "Not pending" });
    }

    await db.kycVerification.update({
      where: { id },
      data: {
        status: "REJECTED",
        reviewedById: req.user!.userId,
        reviewedAt: new Date(),
        rejectionReason: body.reason,
      },
    });

    return { ok: true };
  });

  /** Run AML check for a user (called internally on deposit, withdrawal, bet) */
  app.post("/admin/aml/check", { preHandler: requireAuth }, async (req, reply) => {
    if (req.user!.role !== "ADMIN" && req.user!.role !== "MODERATOR") {
      return reply.code(403).send({ error: "Admin access required" });
    }
    const body = req.body as { userId: string; checkType: string };
    if (!body.userId || !body.checkType) {
      return reply.code(400).send({ error: "userId and checkType required" });
    }

    // Mock AML check (sandbox); production would call external provider
    const riskScore = Math.floor(Math.random() * 30); // 0-30 = low risk
    const status = riskScore > 70 ? "FLAGGED" : "CLEAN";

    const check = await db.amlCheck.create({
      data: {
        tenantId: req.tenant!.tenantId,
        userId: body.userId,
        checkType: body.checkType,
        status,
        riskScore,
        details: { checkedAt: new Date().toISOString() },
      },
    });

    return { id: check.id, status: check.status, riskScore: check.riskScore };
  });

  /** Admin lists AML checks */
  app.get("/admin/aml/checks", { preHandler: requireAuth }, async (req, reply) => {
    if (req.user!.role !== "ADMIN" && req.user!.role !== "MODERATOR") {
      return reply.code(403).send({ error: "Admin access required" });
    }
    const limit = Math.min(parseInt((req.query as any).limit ?? "50"), 200);
    const offset = parseInt((req.query as any).offset ?? "0");
    const statusFilter = (req.query as any).status;

    const where: any = { tenantId: req.tenant!.tenantId };
    if (statusFilter) where.status = statusFilter;

    const [items, total] = await Promise.all([
      db.amlCheck.findMany({
        where,
        include: { user: { select: { id: true, username: true } } },
        take: limit,
        skip: offset,
        orderBy: { createdAt: "desc" },
      }),
      db.amlCheck.count({ where }),
    ]);
    return { items, total };
  });
}