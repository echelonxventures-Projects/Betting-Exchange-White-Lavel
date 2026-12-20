# BetX — White-Label Betting Exchange Platform

> Multi-tenant betting exchange with sportsbook, back/lay exchange, double-entry wallet, responsible-gaming enforcement, and a React white-label frontend. Built and verified — see [`docs/planning/BUILD_TRACKER.md`](docs/planning/BUILD_TRACKER.md) for the live status of every layer.

---

## What is built

| Layer | Scope |
|-------|-------|
| Monorepo | npm workspaces: `apps/api`, `apps/web`, `packages/contracts`, `packages/db` |
| Database | Prisma 6 + PostgreSQL, 25 models, tenant-scoped uniques, ledger tables |
| Contracts | zod request/response schemas (auth, wallet, exchange, RG) |
| Ledger engine | Double-entry, idempotency keys, optimistic locking, insufficient-funds protection |
| API | Fastify 5 — tenant guard (Host header), auth, wallet, tenant admin, roles, audit log |
| Sportsbook & exchange | Events, markets, order book, matching engine (price-time priority, BigInt minor-unit money, liability reservation) |
| Web app | Vite + React 19 — login, events, market order book with bet slip, wallet, RG limits, admin RG dashboard |
| Responsible gaming | Player/admin limit endpoints; deposit-limit and wager-limit enforcement at the wallet and exchange; cool-off and self-exclusion checks |
| KYC/AML + payments + casino | Verification workflow with AML checks, payment orders with gateway callbacks, game catalog and session lifecycle |
| Providers (unlimited) | Single unified provider registry: add unlimited provider **types** (PAYMENT, KYC, GAME, SMS — or any new category) and unlimited providers within each type, entirely through the UI (web Admin → Providers). Config-only providers need no code; typed adapters (sandbox built-ins) plug in via `registerAdapterFactory`. |
| Mobile app | Expo + React Navigation (login, wallet, events, casino) |
| Infra | Dockerfiles (API + web/nginx), docker-compose (db + api + web), GitHub Actions CI |

Real provider integrations (Stripe/Razorpay, HyperVerge/Identitas, Evolution/Pragmatic) plug into the same registry — configure them per tenant in the UI.

---

## Tech stack

| Layer | Technology |
|-------|-----------|
| Runtime | Node.js ≥ 22, TypeScript 5.7 |
| API | Fastify 5, zod, argon2 password hashing |
| Database | PostgreSQL 16, Prisma 6 ORM |
| Money | BigInt minor units, serialised as strings on the wire — no floating point |
| Web | React 19, Vite 8, react-router-dom 7, plain CSS |
| Infra | Docker, nginx (SPA + API proxy), GitHub Actions |
| Testing | `node:test` via tsx — 28 integration tests against a real PostgreSQL |

---

## Quick start

```bash
npm install

# PostgreSQL: local instance with role/db `betx`, or adjust DATABASE_URL
cp .env.example .env          # then edit values
npm run db:migrate -w @betx/db
npm test                      # 28 integration tests (needs betx_test database)

# Demo seed: two tenants (alpha/beta) with admin + 2 players each
npx tsx apps/api/src/scripts/seed-demo.ts

# Run API on :4000
npx tsx apps/api/src/server.ts
```

Add to `/etc/hosts` for tenant routing (the API resolves tenants by `Host` header):

```
127.0.0.1 alpha.localhost beta.localhost
```

### Demo credentials (after seed)

| Host | Admin | Players | Password |
|------|-------|---------|----------|
| `alpha.localhost:4000` | `admin_alpha` | `player_alpha`, `player2_alpha` | `demo-password-123` |
| `beta.localhost:4000` | `admin_beta` | `player_beta`, `player2_beta` | `demo-password-123` |

### Web frontend

```bash
npm run dev -w web            # Vite dev server on :5173, /api proxied to :4000
```

---

## Docker

```bash
export POSTGRES_PASSWORD=...   # required; compose refuses to start without it
docker compose up --build      # db + api + web (nginx on :8080)
```

- `Dockerfile` — API image (multi-stage, non-root user, tsx runtime)
- `Dockerfile.web` — builds the Vite app, serves it via nginx with `/api/` proxied to the api service
- Production migrations: `npm run db:deploy -w @betx/db` (`prisma migrate deploy`, no dev prompts)

---

## Project structure

```
├── apps/
│   ├── api/                # Fastify API + scripts (seed-demo, bootstrap-admin) + integration tests
│   └── web/                # Vite + React frontend
├── packages/
│   ├── contracts/          # zod schemas shared by api and web
│   └── db/                 # Prisma schema, migrations, ledger engine, password hashing
├── docs/planning/          # build tracker (live status)
├── infra/                  # nginx.conf for the web container
├── .github/workflows/      # CI: build + 28 tests on push/PR
├── Dockerfile              # API
├── Dockerfile.web          # web + nginx
└── docker-compose.yml      # db + api + web
```

## API surface (tenant-scoped)

| Area | Endpoints |
|------|-----------|
| Auth | `POST /auth/register`, `POST /auth/login`, `POST /auth/logout`, `GET /auth/me` |
| Wallet | `GET /wallet`, `POST /wallet/deposit`, `POST /wallet/withdraw`, `GET /wallet/transactions` |
| Sports | `GET /sports`, `GET /events`, `GET /events/:id` |
| Exchange | `GET /markets/:id/orderbook`, `POST /exchange/orders`, `GET /exchange/orders`, `DELETE /exchange/orders/:id` |
| RG | `GET/PUT /rg/limits` (player), `GET /admin/rg/limits`, `PUT /admin/rg/limits/:userId` (staff) |
| Platform | tenant management, tenant admin bootstrap |

---

## Documentation

| Document | Purpose |
|----------|---------|
| [`docs/planning/BUILD_TRACKER.md`](docs/planning/BUILD_TRACKER.md) | Live build status — verified, not planned |

---

## License

Proprietary — all rights reserved.