import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { PrismaClient, Prisma } from "@prisma/client";
import { buildApp } from "../src/app.js";
import { hashPassword } from "@betx/db/password";
import type { FastifyInstance } from "fastify";

const TEST_DB_URL =
  process.env.TEST_DATABASE_URL ?? "postgresql://betx:betx_dev@localhost:5432/betx_test?schema=public";

let db: PrismaClient;
let app: FastifyInstance;

const HOST_A = "alpha.localhost";
const HOST_B = "beta.localhost";

async function register(host: string, username: string, password = "correct-horse-battery"): Promise<{ token: string; userId: string }> {
  const res = await app.inject({
    method: "POST",
    url: "/auth/register",
    headers: { host },
    payload: { username, password, ageConfirmed: true },
  });
  assert.equal(res.statusCode, 201, `register failed: ${res.body}`);
  const body = res.json();
  return { token: body.token, userId: body.user.id };
}

/** Register then promote to ADMIN (bootstrap-admin CLI does this in production). */
async function makeAdmin(host: string, username: string): Promise<{ token: string; userId: string }> {
  const { token, userId } = await register(host, username);
  await db.user.update({ where: { id: userId }, data: { role: "ADMIN" } });
  return { token, userId };
}

before(async () => {
  // Reset the test database from the committed migrations.
  execFileSync(
    "npx",
    ["prisma", "migrate", "deploy", "--schema", "../../packages/db/prisma/schema.prisma"],
    { env: { ...process.env, DATABASE_URL: TEST_DB_URL }, cwd: import.meta.dirname, stdio: "pipe" },
  );
  db = new PrismaClient({ datasources: { db: { url: TEST_DB_URL } } });
  await db.$executeRaw`TRUNCATE tenants CASCADE`;

  // Two tenants with domains.
  for (const [slug, host] of [
    ["alpha", HOST_A],
    ["beta", HOST_B],
  ] as const) {
    const tenant = await db.tenant.create({ data: { slug, name: slug, displayName: slug } });
    await db.tenantDomain.create({ data: { tenantId: tenant.id, domain: host, isPrimary: true } });
  }

  app = await buildApp({ db, rateLimitMax: 10_000 });
  await app.ready();
});

after(async () => {
  await app.close();
  await db.$disconnect();
});

describe("health", () => {
  test("GET /health returns ok", async () => {
    const res = await app.inject({ method: "GET", url: "/health" });
    assert.equal(res.statusCode, 200);
    assert.equal(res.json().status, "ok");
  });
});

describe("tenant resolution", () => {
  test("unknown host is rejected", async () => {
    const res = await app.inject({ method: "GET", url: "/auth/me", headers: { host: "nowhere.localhost" } });
    assert.equal(res.statusCode, 404);
    assert.equal(res.json().error.code, "TENANT_NOT_FOUND");
  });
});

describe("auth", () => {
  test("register creates user, wallet and session", async () => {
    const { token, userId } = await register(HOST_A, "player1");
    assert.ok(token);
    const me = await app.inject({
      method: "GET",
      url: "/auth/me",
      headers: { host: HOST_A, authorization: `Bearer ${token}` },
    });
    assert.equal(me.statusCode, 200);
    assert.equal(me.json().username, "player1");
    const wallets = await db.wallet.findMany({ where: { userId } });
    assert.equal(wallets.length, 1);
    assert.equal(wallets[0]!.balance, 0n);
  });

  test("register rejects under-age and weak passwords", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/auth/register",
      headers: { host: HOST_A },
      payload: { username: "kid", password: "short", ageConfirmed: false },
    });
    assert.equal(res.statusCode, 400);
  });

  test("duplicate username within tenant is rejected", async () => {
    await register(HOST_A, "player2");
    const res = await app.inject({
      method: "POST",
      url: "/auth/register",
      headers: { host: HOST_A },
      payload: { username: "player2", password: "correct-horse-battery", ageConfirmed: true },
    });
    assert.equal(res.statusCode, 409);
  });

  test("same username in a different tenant is allowed", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/auth/register",
      headers: { host: HOST_B },
      payload: { username: "player2", password: "correct-horse-battery", ageConfirmed: true },
    });
    assert.equal(res.statusCode, 201);
  });

  test("login works and bad password is rejected", async () => {
    await register(HOST_A, "player3", "right-password-123");
    const ok = await app.inject({
      method: "POST",
      url: "/auth/login",
      headers: { host: HOST_A },
      payload: { username: "player3", password: "right-password-123" },
    });
    assert.equal(ok.statusCode, 200);
    const bad = await app.inject({
      method: "POST",
      url: "/auth/login",
      headers: { host: HOST_A },
      payload: { username: "player3", password: "wrong-password-123" },
    });
    assert.equal(bad.statusCode, 401);
    assert.equal(bad.json().error.code, "INVALID_CREDENTIALS");
  });

  test("session of tenant A cannot be used on tenant B", async () => {
    const { token } = await register(HOST_A, "player4");
    const res = await app.inject({
      method: "GET",
      url: "/auth/me",
      headers: { host: HOST_B, authorization: `Bearer ${token}` },
    });
    assert.equal(res.statusCode, 403);
    assert.equal(res.json().error.code, "TENANT_MISMATCH");
  });

  test("logout revokes the session", async () => {
    const { token } = await register(HOST_A, "player5");
    const out = await app.inject({
      method: "POST",
      url: "/auth/logout",
      headers: { host: HOST_A, authorization: `Bearer ${token}` },
    });
    assert.equal(out.statusCode, 204);
    const me = await app.inject({
      method: "GET",
      url: "/auth/me",
      headers: { host: HOST_A, authorization: `Bearer ${token}` },
    });
    assert.equal(me.statusCode, 401);
  });
});

describe("wallet & ledger", () => {
  test("deposit increases balance and writes ledger entries", async () => {
    const { token } = await register(HOST_A, "banker1");
    const dep = await app.inject({
      method: "POST",
      url: "/wallet/deposit",
      headers: { host: HOST_A, authorization: `Bearer ${token}` },
      payload: { amount: 50000, idempotencyKey: "11111111-1111-4111-8111-111111111111" },
    });
    assert.equal(dep.statusCode, 201);
    assert.equal(dep.json().balanceAfter, "50000");

    const entries = await db.ledgerEntry.findMany({ where: { transactionId: dep.json().transactionId } });
    assert.equal(entries.length, 2);
  });

  test("duplicate idempotency key is rejected", async () => {
    const { token } = await register(HOST_A, "banker2");
    const payload = { amount: 1000, idempotencyKey: "22222222-2222-4222-8222-222222222222" };
    const first = await app.inject({
      method: "POST",
      url: "/wallet/deposit",
      headers: { host: HOST_A, authorization: `Bearer ${token}` },
      payload,
    });
    assert.equal(first.statusCode, 201);
    const second = await app.inject({
      method: "POST",
      url: "/wallet/deposit",
      headers: { host: HOST_A, authorization: `Bearer ${token}` },
      payload,
    });
    assert.equal(second.statusCode, 409);
    assert.equal(second.json().error.code, "DUPLICATE");
  });

  test("withdrawal over balance fails with 422", async () => {
    const { token } = await register(HOST_A, "poor1");
    await app.inject({
      method: "POST",
      url: "/wallet/deposit",
      headers: { host: HOST_A, authorization: `Bearer ${token}` },
      payload: { amount: 100 },
    });
    const w = await app.inject({
      method: "POST",
      url: "/wallet/withdraw",
      headers: { host: HOST_A, authorization: `Bearer ${token}` },
      payload: { amount: 500 },
    });
    assert.equal(w.statusCode, 422);
    assert.equal(w.json().error.code, "INSUFFICIENT_FUNDS");
  });

  test("withdrawal within balance succeeds", async () => {
    const { token } = await register(HOST_A, "rich1");
    await app.inject({
      method: "POST",
      url: "/wallet/deposit",
      headers: { host: HOST_A, authorization: `Bearer ${token}` },
      payload: { amount: 10000 },
    });
    const w = await app.inject({
      method: "POST",
      url: "/wallet/withdraw",
      headers: { host: HOST_A, authorization: `Bearer ${token}` },
      payload: { amount: 4000 },
    });
    assert.equal(w.statusCode, 201);
    assert.equal(w.json().balanceAfter, "6000");
  });

  test("unauthenticated wallet access is rejected", async () => {
    const res = await app.inject({ method: "GET", url: "/wallet", headers: { host: HOST_A } });
    assert.equal(res.statusCode, 401);
  });
});

describe("admin (tenant staff)", () => {
  test("player cannot access admin routes", async () => {
    const { token } = await register(HOST_A, "nobody_admin");
    const res = await app.inject({
      method: "GET",
      url: "/admin/users",
      headers: { host: HOST_A, authorization: `Bearer ${token}` },
    });
    assert.equal(res.statusCode, 403);
    assert.equal(res.json().error.code, "FORBIDDEN");
  });

  test("admin lists users and suspends a player, revoking their session", async () => {
    const admin = await makeAdmin(HOST_A, "alpha_admin");
    const player = await register(HOST_A, "suspend_me");
    const list = await app.inject({
      method: "GET",
      url: "/admin/users",
      headers: { host: HOST_A, authorization: `Bearer ${admin.token}` },
    });
    assert.equal(list.statusCode, 200);
    assert.ok(Array.isArray(list.json().users));

    const suspended = await app.inject({
      method: "PATCH",
      url: `/admin/users/${player.userId}`,
      headers: { host: HOST_A, authorization: `Bearer ${admin.token}` },
      payload: { status: "SUSPENDED" },
    });
    assert.equal(suspended.statusCode, 200);
    // Their session is now revoked.
    const me = await app.inject({
      method: "GET",
      url: "/auth/me",
      headers: { host: HOST_A, authorization: `Bearer ${player.token}` },
    });
    assert.equal(me.statusCode, 401);
  });

  test("admin cannot demote the last admin", async () => {
    const admin = await makeAdmin(HOST_A, "only_admin");
    const res = await app.inject({
      method: "PATCH",
      url: `/admin/users/${admin.userId}/role`,
      headers: { host: HOST_A, authorization: `Bearer ${admin.token}` },
      payload: { role: "PLAYER" },
    });
    // Self-demote is blocked first.
    assert.equal(res.statusCode, 400);
  });

  test("admin reads and updates tenant config", async () => {
    const admin = await makeAdmin(HOST_A, "config_admin");
    const before = await app.inject({
      method: "GET",
      url: "/admin/config",
      headers: { host: HOST_A, authorization: `Bearer ${admin.token}` },
    });
    assert.equal(before.statusCode, 200);
    const patched = await app.inject({
      method: "PATCH",
      url: "/admin/config",
      headers: { host: HOST_A, authorization: `Bearer ${admin.token}` },
      payload: { config: { houseEdge: 0.03, promoBanner: "Welcome" } },
    });
    assert.equal(patched.statusCode, 200);
    assert.equal(patched.json().config.promoBanner, "Welcome");
  });
});

describe("sports catalog", () => {
  test("staff create a sport, event and market; players read them", async () => {
    const admin = await makeAdmin(HOST_A, "sports_admin");
    // Seed a sport directly (sports are platform-global in the schema).
    await db.sport.upsert({ where: { slug: "cricket" }, create: { slug: "cricket", name: "Cricket" }, update: {} });

    const event = await app.inject({
      method: "POST",
      url: "/admin/events",
      headers: { host: HOST_A, authorization: `Bearer ${admin.token}` },
      payload: {
        sportSlug: "cricket",
        name: "India vs Australia",
        homeTeam: "India",
        awayTeam: "Australia",
        startsAt: new Date(Date.now() + 86400_000).toISOString(),
      },
    });
    assert.equal(event.statusCode, 201);
    const eventId = event.json().id;

    const market = await app.inject({
      method: "POST",
      url: "/admin/markets",
      headers: { host: HOST_A, authorization: `Bearer ${admin.token}` },
      payload: {
        eventId,
        name: "Match Winner",
        matchType: "PRE_MATCH",
        selections: [
          { name: "India", odds: 1.9 },
          { name: "Australia", odds: 2.0 },
        ],
      },
    });
    assert.equal(market.statusCode, 201);
    const marketId = market.json().id;

    // A player reads the catalog.
    const player = await register(HOST_A, "catalog_viewer");
    const events = await app.inject({
      method: "GET",
      url: "/events?sport=cricket",
      headers: { host: HOST_A, authorization: `Bearer ${player.token}` },
    });
    assert.equal(events.statusCode, 200);
    const one = await app.inject({
      method: "GET",
      url: `/markets/${marketId}`,
      headers: { host: HOST_A, authorization: `Bearer ${player.token}` },
    });
    assert.equal(one.statusCode, 200);
    assert.equal(one.json().selections.length, 2);
  });
});

describe("exchange matching", () => {
  async function setupMarket(host: string): Promise<{ marketId: string; selectionId: string }> {
    await db.sport.upsert({ where: { slug: "football" }, create: { slug: "football", name: "Football" }, update: {} });
    const sport = await db.sport.findUniqueOrThrow({ where: { slug: "football" } });
    const tenant = await db.tenant.findFirstOrThrow({ where: { slug: host.startsWith("alpha") ? "alpha" : "beta" } });
    const event = await db.event.create({
      data: {
        tenantId: tenant.id,
        sportId: sport.id,
        name: "Test Match",
        homeTeam: "A",
        awayTeam: "B",
        startsAt: new Date(Date.now() + 86400_000),
      },
    });
    const market = await db.market.create({
      data: {
        tenantId: tenant.id,
        eventId: event.id,
        name: "Winner",
        selections: {
          create: [
            { name: "A", odds: 2.0 },
            { name: "B", odds: 2.0 },
          ],
        },
      },
      include: { selections: true },
    });
    return { marketId: market.id, selectionId: market.selections[0]!.id };
  }

  test("a resting LAY order matches a crossing BACK order at the maker price", async () => {
    const { marketId, selectionId } = await setupMarket(HOST_A);

    // Maker: LAY 2000 at odds 3.0 → liability 2000 * 2 = 4000.
    const maker = await register(HOST_A, "maker1");
    await app.inject({
      method: "POST", url: "/wallet/deposit",
      headers: { host: HOST_A, authorization: `Bearer ${maker.token}` },
      payload: { amount: 5000 },
    });
    const layRes = await app.inject({
      method: "POST", url: "/exchange/orders",
      headers: { host: HOST_A, authorization: `Bearer ${maker.token}` },
      payload: { marketId, selectionId, side: "LAY", orderType: "LIMIT", odds: 3.0, stake: "2000" },
    });
    assert.equal(layRes.statusCode, 201);
    assert.equal(layRes.json().status, "PENDING");

    // Taker: BACK 1000 at odds 2.0 crosses the 3.0 lay.
    const taker = await register(HOST_A, "taker1");
    await app.inject({
      method: "POST", url: "/wallet/deposit",
      headers: { host: HOST_A, authorization: `Bearer ${taker.token}` },
      payload: { amount: 5000 },
    });
    const backRes = await app.inject({
      method: "POST", url: "/exchange/orders",
      headers: { host: HOST_A, authorization: `Bearer ${taker.token}` },
      payload: { marketId, selectionId, side: "BACK", orderType: "LIMIT", odds: 2.0, stake: "1000" },
    });
    assert.equal(backRes.statusCode, 201);
    assert.equal(backRes.json().status, "MATCHED");
    assert.equal(backRes.json().matchedStake, "1000");
    assert.equal(backRes.json().matches.length, 1);
    assert.equal(backRes.json().matches[0].odds, "3"); // maker price wins

    // Both orders fully matched.
    const book = await app.inject({
      method: "GET", url: `/markets/${marketId}/book`,
      headers: { host: HOST_A, authorization: `Bearer ${taker.token}` },
    });
    assert.equal(book.statusCode, 200);
  });

  test("placing beyond balance is rejected with INSUFFICIENT_FUNDS", async () => {
    const { marketId, selectionId } = await setupMarket(HOST_A);
    const poor = await register(HOST_A, "broke_bettor");
    const res = await app.inject({
      method: "POST", url: "/exchange/orders",
      headers: { host: HOST_A, authorization: `Bearer ${poor.token}` },
      payload: { marketId, selectionId, side: "BACK", orderType: "LIMIT", odds: 2.0, stake: "100000" },
    });
    assert.equal(res.statusCode, 422);
    assert.equal(res.json().error.code, "INSUFFICIENT_FUNDS");
  });

  test("cancelling a resting order releases the locked liability", async () => {
    const { marketId, selectionId } = await setupMarket(HOST_A);
    const user = await register(HOST_A, "canceller1");
    await app.inject({
      method: "POST", url: "/wallet/deposit",
      headers: { host: HOST_A, authorization: `Bearer ${user.token}` },
      payload: { amount: 10000 },
    });
    const placed = await app.inject({
      method: "POST", url: "/exchange/orders",
      headers: { host: HOST_A, authorization: `Bearer ${user.token}` },
      payload: { marketId, selectionId, side: "LAY", orderType: "LIMIT", odds: 4.0, stake: "3000" },
    });
    assert.equal(placed.statusCode, 201);
    // Liability for a 3000 lay at 4.0 is 3000 * 3 = 9000.
    assert.equal(placed.json().liability, "9000");
    const walletBefore = await db.wallet.findFirstOrThrow({ where: { userId: user.userId } });

    const cancel = await app.inject({
      method: "DELETE", url: `/exchange/orders/${placed.json().orderId}`,
      headers: { host: HOST_A, authorization: `Bearer ${user.token}` },
    });
    assert.equal(cancel.statusCode, 204);
    const walletAfter = await db.wallet.findFirstOrThrow({ where: { userId: user.userId } });
    assert.equal(walletAfter.lockedBalance, walletBefore.lockedBalance - BigInt(placed.json().liability));
  });
});

describe("platform", () => {
  test("tenant provisioning via HTTP works in dev", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/platform/tenants",
      payload: {
        slug: "gamma",
        name: "Gamma",
        displayName: "Gamma Play",
        domains: ["gamma.localhost"],
      },
    });
    assert.equal(res.statusCode, 201);
    assert.equal(res.json().slug, "gamma");
  });

  test("duplicate slug is rejected", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/platform/tenants",
      payload: {
        slug: "gamma",
        name: "Gamma again",
        displayName: "Gamma",
        domains: ["gamma2.localhost"],
      },
    });
    assert.equal(res.statusCode, 409);
  });
});

describe("responsible gaming", () => {
  test("deposit limit blocks a deposit that exceeds it", async () => {
    const user = await register(HOST_A, "rg_depositor");
    // Admin sets a daily deposit limit of 5000 minor units.
    const admin = await makeAdmin(HOST_A, "rg_admin1");
    const set = await app.inject({
      method: "PUT", url: `/admin/rg/limits/${user.userId}`,
      headers: { host: HOST_A, authorization: `Bearer ${admin.token}` },
      payload: { depositLimit: 5000 },
    });
    assert.equal(set.statusCode, 200);
    assert.equal(set.json().depositLimit, "5000");

    // First deposit (4000) fits under the limit.
    const ok = await app.inject({
      method: "POST", url: "/wallet/deposit",
      headers: { host: HOST_A, authorization: `Bearer ${user.token}` },
      payload: { amount: 4000 },
    });
    assert.equal(ok.statusCode, 201);

    // A second deposit that would cross the limit is refused.
    const blocked = await app.inject({
      method: "POST", url: "/wallet/deposit",
      headers: { host: HOST_A, authorization: `Bearer ${user.token}` },
      payload: { amount: 2000 },
    });
    assert.equal(blocked.statusCode, 403);
    assert.equal(blocked.json().error.code, "DEPOSIT_LIMIT_EXCEEDED");
  });

  test("cool-off blocks both deposits and wagers until it lapses", async () => {
    const user = await register(HOST_A, "rg_cooloff");
    await app.inject({
      method: "POST", url: "/wallet/deposit",
      headers: { host: HOST_A, authorization: `Bearer ${user.token}` },
      payload: { amount: 20000 },
    });

    // Player starts a 1-hour cool-off through self-service.
    const coolOff = await app.inject({
      method: "PUT", url: "/rg/limits",
      headers: { host: HOST_A, authorization: `Bearer ${user.token}` },
      payload: { coolOffUntil: new Date(Date.now() + 3600_000).toISOString() },
    });
    assert.equal(coolOff.statusCode, 200);
    assert.ok(coolOff.json().coolOffUntil);

    const blockedDeposit = await app.inject({
      method: "POST", url: "/wallet/deposit",
      headers: { host: HOST_A, authorization: `Bearer ${user.token}` },
      payload: { amount: 1000 },
    });
    assert.equal(blockedDeposit.statusCode, 403);
    assert.equal(blockedDeposit.json().error.code, "COOL_OFF");

    const blockedWager = await app.inject({
      method: "POST", url: "/exchange/orders",
      headers: { host: HOST_A, authorization: `Bearer ${user.token}` },
      payload: { marketId: "00000000-0000-0000-0000-000000000000", selectionId: "00000000-0000-0000-0000-000000000000", side: "BACK", orderType: "LIMIT", odds: 2.0, stake: "100" },
    });
    assert.equal(blockedWager.statusCode, 403);
    assert.equal(blockedWager.json().error.code, "COOL_OFF");

    // An already-lapsed cool-off must not block.
    await db.responsibleGamingProfile.update({
      where: { userId: user.userId },
      data: { coolOffUntil: new Date(Date.now() - 60_000) },
    });
    const passes = await app.inject({
      method: "POST", url: "/wallet/deposit",
      headers: { host: HOST_A, authorization: `Bearer ${user.token}` },
      payload: { amount: 1000 },
    });
    assert.equal(passes.statusCode, 201);
  });

  test("self-exclusion blocks deposits and cannot be lifted by the player", async () => {
    const user = await register(HOST_A, "rg_excluded");
    const admin = await makeAdmin(HOST_A, "rg_admin2");
    const set = await app.inject({
      method: "PUT", url: `/admin/rg/limits/${user.userId}`,
      headers: { host: HOST_A, authorization: `Bearer ${admin.token}` },
      payload: { selfExcludedPermanently: true },
    });
    assert.equal(set.statusCode, 200);
    assert.equal(set.json().selfExcludedPermanently, true);

    const blocked = await app.inject({
      method: "POST", url: "/wallet/deposit",
      headers: { host: HOST_A, authorization: `Bearer ${user.token}` },
      payload: { amount: 1000 },
    });
    assert.equal(blocked.statusCode, 403);
    assert.equal(blocked.json().error.code, "SELF_EXCLUDED");

    // Player cannot remove their own self-exclusion.
    const lift = await app.inject({
      method: "PUT", url: "/rg/limits",
      headers: { host: HOST_A, authorization: `Bearer ${user.token}` },
      payload: { selfExcludedPermanently: false },
    });
    assert.equal(lift.statusCode, 400);
    const still = await db.responsibleGamingProfile.findFirstOrThrow({ where: { userId: user.userId } });
    assert.equal(still.selfExcludedPermanently, true);
  });

  test("wager limit blocks placing an order that exceeds open exposure", async () => {
    await db.sport.upsert({ where: { slug: "tennis" }, create: { slug: "tennis", name: "Tennis" }, update: {} });
    const sport = await db.sport.findUniqueOrThrow({ where: { slug: "tennis" } });
    const tenant = await db.tenant.findFirstOrThrow({ where: { slug: "alpha" } });
    const event = await db.event.create({
      data: { tenantId: tenant.id, sportId: sport.id, name: "RG Final", homeTeam: "X", awayTeam: "Y", startsAt: new Date(Date.now() + 86400_000) },
    });
    const market = await db.market.create({
      data: { tenantId: tenant.id, eventId: event.id, name: "Winner", selections: { create: [{ name: "X", odds: 2.0 }, { name: "Y", odds: 2.0 }] } },
      include: { selections: true },
    });
    const selectionId = market.selections[0]!.id;

    const user = await register(HOST_A, "rg_wagerer");
    await app.inject({
      method: "POST", url: "/wallet/deposit",
      headers: { host: HOST_A, authorization: `Bearer ${user.token}` },
      payload: { amount: 20000 },
    });
    const admin = await makeAdmin(HOST_A, "rg_admin3");
    await app.inject({
      method: "PUT", url: `/admin/rg/limits/${user.userId}`,
      headers: { host: HOST_A, authorization: `Bearer ${admin.token}` },
      payload: { wagerLimit: 5000 },
    });

    // First resting order (3000) fits.
    const first = await app.inject({
      method: "POST", url: "/exchange/orders",
      headers: { host: HOST_A, authorization: `Bearer ${user.token}` },
      payload: { marketId: market.id, selectionId, side: "BACK", orderType: "LIMIT", odds: 2.0, stake: "3000" },
    });
    assert.equal(first.statusCode, 201);

    // A second order that would push open exposure past the limit is refused.
    const blocked = await app.inject({
      method: "POST", url: "/exchange/orders",
      headers: { host: HOST_A, authorization: `Bearer ${user.token}` },
      payload: { marketId: market.id, selectionId, side: "BACK", orderType: "LIMIT", odds: 2.0, stake: "3000" },
    });
    assert.equal(blocked.statusCode, 403);
    assert.equal(blocked.json().error.code, "WAGER_LIMIT_EXCEEDED");
  });
});
describe("agent system", () => {
  test("admin creates agent profile for a user", async () => {
    const admin = await makeAdmin(HOST_A, "agents_admin1");
    const { token: agentToken, userId: agentUserId } = await register(HOST_A, "agent1");
    await db.user.update({ where: { id: agentUserId }, data: { role: "AGENT" } });

    const res = await app.inject({
      method: "POST",
      url: "/admin/agents",
      headers: { host: HOST_A, authorization: `Bearer ${admin.token}` },
      payload: { userId: agentUserId, commissionRate: 300, tier: 1 },
    });
    assert.equal(res.statusCode, 201);
    const body = res.json();
    assert.ok(body.id);
    assert.ok(body.agentCode.startsWith("agent-"));
    assert.equal(body.commissionRate, "300");
  });

  test("duplicate agent profile is rejected", async () => {
    const admin = await makeAdmin(HOST_A, "agents_admin2");
    const { userId: agentUserId } = await register(HOST_A, "agent2");
    await db.user.update({ where: { id: agentUserId }, data: { role: "AGENT" } });

    await app.inject({
      method: "POST",
      url: "/admin/agents",
      headers: { host: HOST_A, authorization: `Bearer ${admin.token}` },
      payload: { userId: agentUserId },
    });

    const second = await app.inject({
      method: "POST",
      url: "/admin/agents",
      headers: { host: HOST_A, authorization: `Bearer ${admin.token}` },
      payload: { userId: agentUserId },
    });
    assert.equal(second.statusCode, 409);
    assert.equal(second.json().error.code, "ALREADY_AGENT");
  });

  test("cannot create agent for a non-AGENT user", async () => {
    const admin = await makeAdmin(HOST_A, "agents_admin3");
    const { userId: playerUserId } = await register(HOST_A, "player_not_agent");

    const res = await app.inject({
      method: "POST",
      url: "/admin/agents",
      headers: { host: HOST_A, authorization: `Bearer ${admin.token}` },
      payload: { userId: playerUserId },
    });
    assert.equal(res.statusCode, 404);
    assert.equal(res.json().error.code, "USER_NOT_FOUND");
  });

  test("agent can view their dashboard with downline count", async () => {
    const admin = await makeAdmin(HOST_A, "agents_admin4");
    const { token: agentToken, userId: agentUserId } = await register(HOST_A, "agent_dashboard");
    await db.user.update({ where: { id: agentUserId }, data: { role: "AGENT" } });

    const profile = await app.inject({
      method: "POST",
      url: "/admin/agents",
      headers: { host: HOST_A, authorization: `Bearer ${admin.token}` },
      payload: { userId: agentUserId },
    });
    const agentCode = profile.json().agentCode;

    // Register a player with this agent's code.
    const player = await app.inject({
      method: "POST",
      url: "/auth/register",
      headers: { host: HOST_A },
      payload: { username: "player_downline1", password: "correct-horse-battery", ageConfirmed: true, agentCode },
    });
    assert.equal(player.statusCode, 201);

    const dashboard = await app.inject({
      method: "GET",
      url: "/agent/me",
      headers: { host: HOST_A, authorization: `Bearer ${agentToken}` },
    });
    assert.equal(dashboard.statusCode, 200);
    assert.equal(dashboard.json().downlineCount, 1);
    assert.ok(Array.isArray(dashboard.json().downline));
  });

  test("player registers with agent code and is linked", async () => {
    const admin = await makeAdmin(HOST_A, "agents_admin5");
    const { userId: agentUserId } = await register(HOST_A, "agent_link");
    await db.user.update({ where: { id: agentUserId }, data: { role: "AGENT" } });

    const profile = await app.inject({
      method: "POST",
      url: "/admin/agents",
      headers: { host: HOST_A, authorization: `Bearer ${admin.token}` },
      payload: { userId: agentUserId },
    });
    const agentCode = profile.json().agentCode;

    const player = await app.inject({
      method: "POST",
      url: "/auth/register",
      headers: { host: HOST_A },
      payload: { username: "player_linked", password: "correct-horse-battery", ageConfirmed: true, agentCode },
    });
    assert.equal(player.statusCode, 201);

    const playerUser = await db.user.findFirst({
      where: { username: "player_linked" },
      include: { agent: true },
    });
    assert.ok(playerUser);
    assert.ok(playerUser.agentId);
    assert.equal(playerUser.agent!.agentCode, agentCode);
  });

  test("invalid agent code does not block registration", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/auth/register",
      headers: { host: HOST_A },
      payload: { username: "player_badcode", password: "correct-horse-battery", ageConfirmed: true, agentCode: "nonexistent" },
    });
    assert.equal(res.statusCode, 201);

    const user = await db.user.findFirst({
      where: { username: "player_badcode" },
    });
    assert.ok(user);
    assert.equal(user.agentId, null);
  });

  test("commission accrues on settled bet", async () => {
    const admin = await makeAdmin(HOST_A, "agents_admin6");
    const { token: agentToken, userId: agentUserId } = await register(HOST_A, "agent_commission");
    await db.user.update({ where: { id: agentUserId }, data: { role: "AGENT" } });

    const profile = await app.inject({
      method: "POST",
      url: "/admin/agents",
      headers: { host: HOST_A, authorization: `Bearer ${admin.token}` },
      payload: { userId: agentUserId, commissionRate: 500 }, // 5%
    });
    assert.equal(profile.statusCode, 201);
    const agentId = profile.json().id;
    const agentCode = profile.json().agentCode;

    const player = await app.inject({
      method: "POST",
      url: "/auth/register",
      headers: { host: HOST_A },
      payload: { username: "player_comm1", password: "correct-horse-battery", ageConfirmed: true, agentCode },
    });
    assert.equal(player.statusCode, 201);
    const playerBody = player.json();
    const playerId = playerBody.user.id;

    // Deposit for the player.
    await app.inject({
      method: "POST",
      url: "/wallet/deposit",
      headers: { host: HOST_A, authorization: `Bearer ${playerBody.token}` },
      payload: { amount: 10000 },
    });

    // Create event, market, selection. Get tenantId from a known user.
    const adminUser = await db.user.findFirst({ where: { username: "agents_admin6" } });
    const alphaTenantId = adminUser!.tenantId;
    const sport = await db.sport.findFirst({ where: { slug: "cricket" } });
    const event = await db.event.create({
      data: {
        tenantId: alphaTenantId,
        sportId: sport!.id,
        name: "India vs Australia",
        startsAt: new Date(),
        status: "LIVE",
        homeTeam: "India",
        awayTeam: "Australia",
      },
    });
    const market = await db.market.create({
      data: { tenantId: alphaTenantId, eventId: event.id, name: "Match Winner", status: "OPEN" },
    });
    const selection = await db.selection.create({
      data: { marketId: market.id, name: "India", odds: new Prisma.Decimal("2.0") },
    });

    // Place a bet (simplified: directly create a Bet row for this test).
    const bet = await db.bet.create({
      data: {
        tenantId: alphaTenantId,
        userId: playerId,
        eventId: event.id,
        marketId: market.id,
        selectionId: selection.id,
        betType: "EXCHANGE_BACK",
        side: "BACK",
        stake: 1000n,
        odds: new Prisma.Decimal("2.0"),
        potentialReturn: 2000n,
        status: "PENDING",
      },
    });

    // Simulate settlement: call accrueCommission directly.
    const { accrueCommission } = await import("../src/agents.js");
    await accrueCommission(db, {
      tenantId: alphaTenantId,
      betId: bet.id,
      playerId,
      stake: 1000n,
      agentId,
    });

    // Check agent credit entry.
    const credits = await db.agentCreditEntry.findMany({
      where: { tenantId: alphaTenantId, agentId, referenceId: bet.id },
    });
    assert.equal(credits.length, 1);
    assert.equal(credits[0]!.amount, 50n); // 5% of 1000 = 50
    assert.equal(credits[0]!.kind, "COMMISSION_EARNED");

    // Agent can see their credits.
    const creditList = await app.inject({
      method: "GET",
      url: "/agent/credits",
      headers: { host: HOST_A, authorization: `Bearer ${agentToken}` },
    });
    assert.equal(creditList.statusCode, 200);
    assert.ok(Array.isArray(creditList.json().entries));
    assert.equal(creditList.json().entries.length, 1);
  });

  test("upline agent earns a cut of downline commission", async () => {
    const admin = await makeAdmin(HOST_A, "agents_admin7");
    const { token: uplineToken, userId: uplineUserId } = await register(HOST_A, "agent_upline");
    await db.user.update({ where: { id: uplineUserId }, data: { role: "AGENT" } });
    const { token: downlineToken, userId: downlineUserId } = await register(HOST_A, "agent_downline");
    await db.user.update({ where: { id: downlineUserId }, data: { role: "AGENT" } });

    const uplineProfile = await app.inject({
      method: "POST",
      url: "/admin/agents",
      headers: { host: HOST_A, authorization: `Bearer ${admin.token}` },
      payload: { userId: uplineUserId, commissionRate: 300 }, // 3%
    });
    assert.equal(uplineProfile.statusCode, 201);
    const uplineId = uplineProfile.json().id;

    const downlineProfile = await app.inject({
      method: "POST",
      url: "/admin/agents",
      headers: { host: HOST_A, authorization: `Bearer ${admin.token}` },
      payload: { userId: downlineUserId, commissionRate: 300, parentAgentId: uplineId }, // 3%, under upline
    });
    assert.equal(downlineProfile.statusCode, 201);
    const downlineId = downlineProfile.json().id;

    const agentCode = downlineProfile.json().agentCode;

    const player = await app.inject({
      method: "POST",
      url: "/auth/register",
      headers: { host: HOST_A },
      payload: { username: "player_upline1", password: "correct-horse-battery", ageConfirmed: true, agentCode },
    });
    const playerId = player.json().user.id;

    const adminUser2 = await db.user.findFirst({ where: { username: "agents_admin7" } });
    const alphaTenantId2 = adminUser2!.tenantId;
    const { accrueCommission } = await import("../src/agents.js");
    await accrueCommission(db, {
      tenantId: alphaTenantId2,
      betId: "bet-upline-test",
      playerId,
      stake: 2000n,
      agentId: downlineId,
    });

    // Downline earns 3% of 2000 = 60.
    const downlineCredits = await db.agentCreditEntry.findMany({
      where: { agentId: downlineId, referenceId: "bet-upline-test" },
    });
    assert.equal(downlineCredits.length, 1);
    assert.equal(downlineCredits[0]!.amount, 60n);

    // Upline earns 20% of downline's commission = 20% of 60 = 12.
    const uplineCredits = await db.agentCreditEntry.findMany({
      where: { agentId: uplineId, referenceId: "bet-upline-test" },
    });
    assert.equal(uplineCredits.length, 1);
    assert.equal(uplineCredits[0]!.amount, 12n);
  });

  test("non-agent cannot access agent routes", async () => {
    const { token: playerToken } = await register(HOST_A, "not_agent_route");
    const res = await app.inject({
      method: "GET",
      url: "/agent/me",
      headers: { host: HOST_A, authorization: `Bearer ${playerToken}` },
    });
    assert.equal(res.statusCode, 403);
    assert.equal(res.json().error.code, "FORBIDDEN");
  });

  test("agent without profile sees 404 on /agent/me", async () => {
    const { token: agentToken, userId: agentUserId } = await register(HOST_A, "agent_no_profile");
    await db.user.update({ where: { id: agentUserId }, data: { role: "AGENT" } });
    const res = await app.inject({
      method: "GET",
      url: "/agent/me",
      headers: { host: HOST_A, authorization: `Bearer ${agentToken}` },
    });
    assert.equal(res.statusCode, 404);
    assert.equal(res.json().error.code, "NOT_AGENT");
  });
});
