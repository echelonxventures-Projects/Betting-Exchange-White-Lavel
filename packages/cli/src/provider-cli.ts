#!/usr/bin/env node
/**
 * Provider management CLI — configure providers without the web UI.
 * 
 * Examples:
 *   DATABASE_URL=... betx-provider list --tenant alpha
 *   DATABASE_URL=... betx-provider add PAYMENT stripe --tenant alpha --config '{"apiKey":"sk_test_..."}'
 *   DATABASE_URL=... betx-provider update <id> --active=false
 *   DATABASE_URL=... betx-provider delete <id>
 */

import { Command } from "commander";
import { PrismaClient, type Prisma } from "@prisma/client";

const program = new Command();
program.name("betx-provider").description("Provider management CLI").version("1.0.0");

// Inline provider functions (avoid import from apps/api)
async function listProviders(db: PrismaClient, tenantId: string, type?: string) {
  return db.providerConfig.findMany({
    where: {
      tenantId,
      ...(type ? { type: type.toUpperCase() } : {}),
    },
    orderBy: [{ type: "asc" }, { provider: "asc" }],
  });
}

async function upsertProvider(
  db: PrismaClient,
  params: { tenantId: string; type: string; provider: string; config: Prisma.InputJsonValue; isActive: boolean }
) {
  const type = params.type.toUpperCase();
  const provider = params.provider;

  const existing = await db.providerConfig.findUnique({
    where: {
      tenantId_type_provider: {
        tenantId: params.tenantId,
        type,
        provider,
      },
    },
  });

  if (existing) {
    const updated = await db.providerConfig.update({
      where: { id: existing.id },
      data: {
        config: params.config,
        isActive: params.isActive,
      },
    });
    return { created: false, row: updated };
  }

  const created = await db.providerConfig.create({
    data: {
      tenantId: params.tenantId,
      type,
      provider,
      config: params.config,
      isActive: params.isActive,
    },
  });
  return { created: true, row: created };
}

async function deleteProvider(db: PrismaClient, id: string): Promise<boolean> {
  const res = await db.providerConfig.deleteMany({ where: { id } });
  return res.count > 0;
}

// Get tenant ID from name (resolve via Host mapping or slug)
async function resolveTenantId(db: PrismaClient, tenantSlug: string): Promise<string> {
  const tenant = await db.tenant.findFirst({
    where: {
      OR: [{ slug: tenantSlug }, { name: { contains: tenantSlug, mode: "insensitive" } }],
    },
  });
  if (!tenant) throw new Error(`Tenant not found: ${tenantSlug}`);
  return tenant.id;
}

// betx-provider list [--type TYPE] --tenant SLUG
program
  .command("list")
  .description("List configured providers")
  .requiredOption("--tenant <slug>", "Tenant slug or name")
  .option("--type <type>", "Filter by provider type")
  .action(async (opts) => {
    const db = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL });
    try {
      const tenantId = await resolveTenantId(db, opts.tenant);
      const items = await listProviders(db, tenantId, opts.type);
      if (items.length === 0) {
        console.log("No providers configured.");
        return;
      }
      console.log(`${items.length} provider(s):\n`);
      for (const p of items) {
        const configStr = JSON.stringify(p.config).slice(0, 60);
        console.log(`  ${p.id}`);
        console.log(`    Type:     ${p.type}`);
        console.log(`    Provider: ${p.provider}`);
        console.log(`    Active:   ${p.isActive ? "Yes" : "No"}`);
        console.log(`    Config:   ${configStr}${JSON.stringify(p.config).length > 60 ? "…" : ""}`);
        console.log();
      }
    } finally {
      await db.$disconnect();
    }
  });

// betx-provider add TYPE PROVIDER --tenant SLUG [--config JSON] [--inactive]
program
  .command("add")
  .description("Add or update a provider config")
  .argument("<type>", "Provider type (e.g. PAYMENT, KYC, SMS)")
  .argument("<provider>", "Provider name (e.g. stripe, razorpay)")
  .requiredOption("--tenant <slug>", "Tenant slug or name")
  .option("--config <json>", "Config JSON", "{}")
  .option("--inactive", "Create as inactive", false)
  .action(async (type: string, provider: string, opts: { tenant: string; config: string; inactive: boolean }) => {
    const db = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL });
    try {
      const tenantId = await resolveTenantId(db, opts.tenant);
      let config: Prisma.InputJsonValue;
      try {
        config = JSON.parse(opts.config);
      } catch {
        throw new Error("Invalid JSON in --config");
      }
      const { created, row } = await upsertProvider(db, {
        tenantId,
        type,
        provider,
        config,
        isActive: !opts.inactive,
      });
      console.log(`${created ? "Created" : "Updated"} provider ${row.type}/${row.provider} (id: ${row.id})`);
    } finally {
      await db.$disconnect();
    }
  });

// betx-provider update ID [--config JSON] [--active true|false]
program
  .command("update")
  .description("Update a provider config")
  .argument("<id>", "Provider config ID")
  .option("--config <json>", "New config JSON")
  .option("--active <bool>", "Set active status (true|false)")
  .action(async (id: string, opts: { config?: string; active?: string }) => {
    const db = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL });
    try {
      const existing = await db.providerConfig.findUnique({ where: { id } });
      if (!existing) {
        throw new Error("Provider not found");
      }
      const isActive = opts.active !== undefined ? opts.active === "true" : undefined;
      const updated = await db.providerConfig.update({
        where: { id },
        data: {
          ...(opts.config !== undefined ? { config: JSON.parse(opts.config) } : {}),
          ...(isActive !== undefined ? { isActive } : {}),
        },
      });
      console.log(`Updated provider ${updated.type}/${updated.provider} (active: ${updated.isActive})`);
    } finally {
      await db.$disconnect();
    }
  });

// betx-provider delete ID
program
  .command("delete")
  .description("Delete a provider config")
  .argument("<id>", "Provider config ID")
  .action(async (id: string) => {
    const db = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL });
    try {
      const deleted = await deleteProvider(db, id);
      if (deleted) {
        console.log("Provider deleted.");
      } else {
        throw new Error("Provider not found");
      }
    } finally {
      await db.$disconnect();
    }
  });

program.parse();