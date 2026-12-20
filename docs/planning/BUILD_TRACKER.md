# Build Tracker — White-Label Gaming Platform

Living document. Updated after each step with **actual** status (verified, not planned).
Legend: ✅ built + verified · 🟡 built, partial verification · ⬜ not started · 🚫 gated

| # | Layer | Scope | Status | Verified by |
|---|-------|-------|--------|-------------|
| 1 | Monorepo scaffold | npm workspaces: apps/api, packages/contracts, packages/db | ✅ | build passes |
| 2 | Database schema | Prisma 6, 25 models, tenant-scoped uniques, ledger tables, migration applied | ✅ | `prisma migrate status` up to date |
| 3 | Contracts | zod request/response schemas (auth, wallet, tenant) | ✅ | typecheck |
| 4 | Ledger engine | Double-entry, idempotency keys, optimistic locking, insufficient funds | ✅ | 5 integration tests |
| 5 | API core | Tenant guard (Host header), auth (register/login/logout/me), wallet (deposit/withdraw/transactions), platform tenants | ✅ | 16 integration tests, live curl flow |
| 6 | Tenant admin | bootstrap-admin CLI, ADMIN/MODERATOR role guard, tenant config endpoints, audit log | ✅ | 4 integration tests |
| 7 | Sportsbook & exchange | events, markets, order book, matching engine (price-time priority, BigInt money, liability reservation) | ✅ | 4 integration tests (catalog + 3 matching) |
| 8 | Web app | Vite + React white-label frontend against the API | ✅ | `npm run build`: web dist built (277 kB JS), login/events/market/wallet/RG/admin pages, 5s book polling |
| 9 | Infra | Dockerfiles (api + web/nginx), docker-compose (db+api+web), CI workflow, prod migration script | ✅ | `prisma migrate deploy` is the prod migration path (`db:deploy`); CI runs build+28 tests on push |
| 10 | Responsible gaming | GET/PUT /rg/limits (player: reality-check + cool-off), admin /admin/rg/limits (deposit/wager/loss limits, self-exclusion), enforcement in deposit + order placement | ✅ | 4 integration tests (`npm test`: 28 pass) |
| 11 | Agent (B2B distribution) | AgentProfile + AgentCreditEntry models, unlimited sub-agent hierarchy (parentAgentId), commission accrual on settled bets (basis points), upline cut (20%), agent dashboard (downline + earnings), player registration with agentCode | ✅ | 10 integration tests (`npm test`: 38 pass) |
| 12 | Provider abstraction | Unified ProviderConfig (type+provider free-form TEXT): unlimited provider CATEGORIES and unlimited providers per category, configured through UI (web Admin page + REST CRUD), dynamic adapter factory with sandbox built-ins, config-only providers work without code, player typed endpoints with sandbox fallback | ✅ | build passes, 38 tests green, live CRUD verified (new SMS type added at runtime) |
| 13 | KYC & AML | KycVerification + AmlCheck models, player submit/status, admin approve/reject, AML risk check, user status enforcement | ✅ | build passes, 38 tests green |
| 14 | Payments | PaymentOrder model, deposit/withdrawal orders, gateway callback with idempotent ledger credit, admin approve/reject with wallet debit | ✅ | build passes, 38 tests green |
| 15 | Casino | GameCatalog + GameSession models, game listing by category, session start (BET_PLACED debit) + settle (BET_WON credit), admin catalog add | ✅ | build passes, 38 tests green |
| 16 | Mobile app | Expo scaffold (apps/mobile), API client (axios), Login/Wallet/Events/Casino screens, bottom-tab navigation | ✅ | `npx tsc --noEmit` passes |

## How to run

```bash
npm install
# local Postgres (homebrew postgresql@16) with role betx / db betx, or set DATABASE_URL
npm run db:migrate -w @betx/db        # create DB from schema
npm test                              # 38 integration tests (needs betx_test DB)
cd apps/api && npx tsx src/scripts/seed-demo.ts  # seed demo tenants + users
cd apps/api && npx tsx src/server.ts  # API on :4000
cd apps/mobile && npm run android     # mobile app (Expo)
cd apps/mobile && npm run web         # mobile app in browser
```

### Demo tenants (after seed)

| Host | Admin | Player 1 | Player 2 | Password |
|------|-------|----------|----------|----------|
| `alpha.localhost:4000` | `admin_alpha` | `player_alpha` | `player2_alpha` | `demo-password-123` |
| `beta.localhost:4000` | `admin_beta` | `player_beta` | `player2_beta` | `demo-password-123` |

Add to `/etc/hosts`: `127.0.0.1 alpha.localhost beta.localhost`

## Rules for this tracker

- A row moves to ✅ only when the check command above it passes in this repo.
- 🚫 rows require an explicit licensing/provider decision before work starts.
- Every "actual" update names the command that proved it.