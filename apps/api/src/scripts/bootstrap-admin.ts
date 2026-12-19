/**
 * Bootstrap an ADMIN for a tenant:
 *   npx tsx src/scripts/bootstrap-admin.ts --tenant <slug> --username <u> --password <p>
 *
 * Refuses to run if the tenant already has an ADMIN unless --force is passed.
 * Password is read from stdin (or BOOTSTRAP_PASSWORD env) — never a CLI arg,
 * so it never lands in shell history.
 */
import { connect } from "@betx/db";
import { hashPassword } from "@betx/db/password";
import { readFileSync } from "node:fs";

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function main(): Promise<void> {
  const tenantSlug = arg("tenant");
  const username = arg("username");
  const force = process.argv.includes("--force");
  const password =
    process.env.BOOTSTRAP_PASSWORD ??
    (process.stdin.isTTY ? undefined : readFileSync(0, "utf-8").trim());

  if (!tenantSlug || !username) {
    console.error("usage: bootstrap-admin --tenant <slug> --username <u> [--force]  (password via stdin or BOOTSTRAP_PASSWORD)");
    process.exit(2);
  }
  if (!password || password.length < 10) {
    console.error("password missing or shorter than 10 characters");
    process.exit(2);
  }

  const db = connect(process.env.DATABASE_URL ?? "");
  const tenant = await db.tenant.findUnique({ where: { slug: tenantSlug } });
  if (!tenant) {
    console.error(`tenant "${tenantSlug}" not found`);
    process.exit(1);
  }

  const existingAdmins = await db.user.count({ where: { tenantId: tenant.id, role: "ADMIN" } });
  if (existingAdmins > 0 && !force) {
    console.error(`tenant already has ${existingAdmins} ADMIN(s); pass --force to add another`);
    process.exit(1);
  }

  const existing = await db.user.findUnique({
    where: { tenantId_username: { tenantId: tenant.id, username: username.toLowerCase() } },
  });
  const passwordHash = await hashPassword(password);

  if (existing) {
    await db.user.update({ where: { id: existing.id }, data: { role: "ADMIN", passwordHash } });
    console.log(`reset password and promoted ${username} to ADMIN on tenant ${tenantSlug}`);
  } else {
    const user = await db.user.create({
      data: {
        tenantId: tenant.id,
        username: username.toLowerCase(),
        passwordHash,
        role: "ADMIN",
        status: "ACTIVE",
        referralCode: `${username.toLowerCase()}-${Date.now().toString(36)}`,
        wallets: { create: { tenantId: tenant.id, currency: "INR" } },
        rgProfile: { create: {} },
      },
    });
    console.log(`created ADMIN ${user.id} (${username}) on tenant ${tenantSlug}`);
  }

  await db.auditLog.create({
    data: {
      tenantId: tenant.id,
      action: "ADMIN_BOOTSTRAPPED",
      targetType: "User",
      targetId: username.toLowerCase(),
    },
  });
  await db.$disconnect();
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});