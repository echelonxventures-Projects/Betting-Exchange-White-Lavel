/**
 * Seed local demo data for testing the full flow:
 *   DATABASE_URL=postgresql://... npx tsx src/scripts/seed-demo.ts
 *
 * Creates two tenants (alpha/beta) with domains, sports, events, markets,
 * demo ADMIN + PLAYER users, and funds player wallets via the ledger.
 * Safe to re-run: skips anything that already exists.
 */
import { connect } from "@betx/db";
import { hashPassword } from "@betx/db/password";
import { applyLedgerCommand, DuplicateCommandError } from "@betx/db/ledger";

const DEMO_PASSWORD = "demo-password-123";

const TENANTS = [
  { slug: "alpha", name: "Alpha Play", displayName: "Alpha Play", domains: ["alpha.localhost"] },
  { slug: "beta", name: "Beta Bet", displayName: "Beta Bet", domains: ["beta.localhost"] },
];

const SPORTS = [
  { slug: "cricket", name: "Cricket", sortOrder: 1 },
  { slug: "football", name: "Football", sortOrder: 2 },
  { slug: "tennis", name: "Tennis", sortOrder: 3 },
];

async function main(): Promise<void> {
  const db = connect(process.env.DATABASE_URL ?? "");

  // Tenants + domains
  for (const t of TENANTS) {
    let tenant = await db.tenant.findUnique({ where: { slug: t.slug } });
    if (!tenant) {
      tenant = await db.tenant.create({ data: { slug: t.slug, name: t.name, displayName: t.displayName } });
    }
    for (let i = 0; i < t.domains.length; i++) {
      await db.tenantDomain.upsert({
        where: { domain: t.domains[i]! },
        create: { tenantId: tenant.id, domain: t.domains[i]!, isPrimary: i === 0 },
        update: {},
      });
    }
  }

  // Sports (global)
  for (const s of SPORTS) {
    await db.sport.upsert({ where: { slug: s.slug }, create: s, update: {} });
  }

  // Demo users per tenant
  const passwordHash = await hashPassword(DEMO_PASSWORD);
  for (const t of TENANTS) {
    const tenant = await db.tenant.findUniqueOrThrow({ where: { slug: t.slug } });

    for (const [username, role] of [
      ["admin", "ADMIN"],
      ["player", "PLAYER"],
      ["player2", "PLAYER"],
    ] as const) {
      const uname = `${username}_${t.slug}`;
      let user = await db.user.findUnique({
        where: { tenantId_username: { tenantId: tenant.id, username: uname } },
      });
      if (!user) {
        user = await db.user.create({
          data: {
            tenantId: tenant.id,
            username: uname,
            passwordHash,
            role,
            status: "ACTIVE",
            referralCode: `${username}-${t.slug}`,
            wallets: { create: { tenantId: tenant.id, currency: "INR" } },
            rgProfile: { create: {} },
          },
        });
      }
      // Fund player wallets (idempotent by command id)
      if (role === "PLAYER") {
        const wallet = await db.wallet.findFirstOrThrow({ where: { userId: user.id } });
        await applyLedgerCommand(db, tenant.id, user.id, {
          walletId: wallet.id,
          type: "DEPOSIT",
          amount: 100_000_00n, // 100.00 INR in minor units (paise)
          idempotencyKey: `seed-demo:${t.slug}:${uname}:deposit`,
          description: "Demo seed deposit",
        }).catch((err: unknown) => {
          if (!(err instanceof DuplicateCommandError)) throw err;
        });
      }
    }

    // Events + markets per tenant
    const cricket = await db.sport.findUniqueOrThrow({ where: { slug: "cricket" } });
    let event = await db.event.findFirst({
      where: { tenantId: tenant.id, name: "India vs Australia — T20" },
    });
    if (!event) {
      event = await db.event.create({
        data: {
          tenantId: tenant.id,
          sportId: cricket.id,
          name: "India vs Australia — T20",
          homeTeam: "India",
          awayTeam: "Australia",
          startsAt: new Date(Date.now() + 24 * 3600_000),
          status: "SCHEDULED",
        },
      });
      await db.market.create({
        data: {
          tenantId: tenant.id,
          eventId: event.id,
          name: "Match Winner",
          matchType: "PRE_MATCH",
          selections: {
            create: [
              { name: "India", odds: 1.85 },
              { name: "Australia", odds: 2.0 },
            ],
          },
        },
      });
    }

    const football = await db.sport.findUniqueOrThrow({ where: { slug: "football" } });
    event = await db.event.findFirst({
      where: { tenantId: tenant.id, name: "Arsenal vs Chelsea — Premier League" },
    });
    if (!event) {
      event = await db.event.create({
        data: {
          tenantId: tenant.id,
          sportId: football.id,
          name: "Arsenal vs Chelsea — Premier League",
          homeTeam: "Arsenal",
          awayTeam: "Chelsea",
          startsAt: new Date(Date.now() + 48 * 3600_000),
          status: "SCHEDULED",
        },
      });
      await db.market.create({
        data: {
          tenantId: tenant.id,
          eventId: event.id,
          name: "Match Result (3-Way)",
          matchType: "PRE_MATCH",
          selections: {
            create: [
              { name: "Arsenal", odds: 2.1 },
              { name: "Draw", odds: 3.3 },
              { name: "Chelsea", odds: 3.4 },
            ],
          },
        },
      });
    }
  }

  await db.$disconnect();
  console.log("Demo seed complete.");
  console.log(`Password for all demo users: ${DEMO_PASSWORD}`);
  for (const t of TENANTS) {
    console.log(`  tenant ${t.slug}: http://${t.domains[0]}:4000  (admin_${t.slug} / player_${t.slug} / player2_${t.slug})`);
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});