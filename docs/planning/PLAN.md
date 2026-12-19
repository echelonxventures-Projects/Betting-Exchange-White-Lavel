# White-Label Betting Exchange Platform — Implementation Plan v1.0

**Status:** Draft — Ready for Review
**Created:** 2026-12-11
**Version:** 1.0
**Author:** Bipin Kumar / Claude Fable 5.2

---

## 1. Executive Summary

Build a **multi-tenant, white-label betting exchange platform** supporting:
- Sportsbook (pre-match & in-play)
- Betting Exchange (back/lay matching)
- Live Casino & Slots (provider aggregation)
- Traditional Indian games (Matka/Satta)
- Full wallet, compliance, admin, and operator self-serve tooling

**Target:** Pilot tenant live in **24 weeks** with production-grade architecture.

---

## 2. Enhanced MVP Scope (Upgraded from Baseline)

| Upgrade | Included in MVP | Rationale |
|---------|-----------------|-----------|
| Rust matching engine (gRPC service) | ✅ | Deterministic latency, formal verification |
| Event-sourced wallet & bets | ✅ | Full audit trail, regulatory compliance |
| Operator self-serve portal | ✅ | Core white-label value prop |
| Design system package | ✅ | Consistency across web/mobile/admin |
| Fraud/AML rules engine | ✅ | License protection, configurable |
| GraphQL federation | ⏭️ Phase 2 | Defer — REST + WebSocket sufficient |
| Crypto payments | ⏭️ Phase 2 | Jurisdiction-dependent |
| Copy trading / Social | ⏭️ Phase 2 | Retention feature, not launch blocker |
| Edge betting (Cloudflare Workers) | ⏭️ Phase 2 | Scale trigger |
| Advanced ML (odds optimization, churn) | ⏭️ Phase 2 | Data needed first |

---

## 3. Phase Breakdown

### Phase 0: Foundation (Weeks 1-2)
| ID | Task | Deliverable |
|----|------|-------------|
| 0.1 | Monorepo setup (Turborepo, pnpm, TypeScript, ESLint, Prettier, Husky) | `package.json`, `turbo.json`, `tsconfig.base.json` |
| 0.2 | Shared `config` package: tenant schema (Zod), validators, theme tokens, feature flags | `packages/config` |
| 0.3 | Shared `core` package: domain models, betting math, wallet ledger, event feed interfaces | `packages/core` |
| 0.4 | Database schema (Prisma) + migration strategy for multi-tenant | `packages/api/prisma/schema.prisma` |
| 0.5 | CI/CD pipeline: lint, typecheck, test, build, Docker image per package | `.github/workflows/` |

### Phase 1: Platform Core (Weeks 3-6) — *Extended for Rust engine*
| ID | Task | Deliverable |
|----|------|-------------|
| 1.1 | API scaffold (NestJS): tenant resolution, auth (JWT + refresh), health, config | `packages/api` |
| 1.2 | User module: registration, login, demo ID, KYC, profile, sessions, devices | `packages/api/src/modules/user` |
| 1.3 | Wallet module: **event-sourced** double-entry ledger, balances, transactions, locking, audit | `packages/api/src/modules/wallet` |
| 1.4 | Event/Market feed ingestion: provider adapters (Betradar/Sportradar), normalization | `packages/api/src/modules/events` |
| 1.5 | Sportsbook module: events, markets, selections, odds snapshots, settlement | `packages/api/src/modules/sportsbook` |
| 1.6 | **Exchange matching engine (Rust)**: order book, back/lay, price-time priority, partial fills, gRPC | `packages/matching-engine` |
| 1.7 | Bet module: placement, validation, cash-out, settlement, history, P&L | `packages/api/src/modules/bet` |
| 1.8 | WebSocket gateway: real-time odds, bets, balances, notifications | `packages/api/src/websocket` |
| 1.9 | Fraud/AML rules engine: configurable rules, webhook actions, case management | `packages/api/src/modules/compliance` |

### Phase 2: Casino & Games (Weeks 7-9)
| ID | Task | Deliverable |
|----|------|-------------|
| 2.1 | Casino aggregator abstraction: provider interface (launch, balance, callback) | `packages/core/src/casino/providers` |
| 2.2 | Provider integrations: Evolution, Pragmatic Play, Playtech (sandbox first) | `packages/api/src/modules/casino/providers` |
| 2.3 | Game lobby: categories, search, filters, favorites, new/popular/jackpot badges | `packages/api/src/modules/casino/lobby` |
| 2.4 | Game session management: launch URL, iframe/SSO, balance sync, result handling | `packages/api/src/modules/casino/session` |
| 2.5 | Traditional games: Matka engine, Satta markets, draw scheduling, results | `packages/core/src/games/matka` |
| 2.6 | Virtual sports: race/card generators, RNG certification prep | `packages/core/src/games/virtual` |

### Phase 3: Frontend — Web (Weeks 10-14)
| ID | Task | Deliverable |
|----|------|-------------|
| 3.1 | Web scaffold: Vue 3 + Vite + Pinia + Vue Router + UnoCSS + VueUse | `packages/web` |
| 3.2 | Design system package: tokens, components, hooks, theme builder | `packages/design-system` |
| 3.3 | Theme system: CSS variables, runtime tenant theme injection, dark/light, RTL | `packages/web/src/plugins/theme.ts` |
| 3.4 | Tenant plugin: config fetch, feature flags, route guards, i18n, analytics | `packages/web/src/plugins/tenant.ts` |
| 3.5 | Layouts: Main (authenticated), Auth, Admin, Embed (iframe for games) | `packages/web/src/layouts` |
| 3.6 | Auth flow: login, register, demo, forgot password, 2FA, KYC upload | `packages/web/src/features/auth` |
| 3.7 | Dashboard: balance, quick actions, open bets, promotions, responsible gaming | `packages/web/src/features/dashboard` |
| 3.8 | Sportsbook: sport list → event list → event view → betslip → confirmation | `packages/web/src/features/sportsbook` |
| 3.9 | Exchange view: order book ladder, depth chart, back/lay buttons, my orders | `packages/web/src/features/exchange` |
| 3.10 | Bet slip: singles, multiples, system, stake input, odds lock, cash-out preview | `packages/web/src/features/betslip` |
| 3.11 | Casino lobby: provider tabs, game cards, launch modal, session management | `packages/web/src/features/casino` |
| 3.12 | Account: bet history (filters, export), P&L, statement, limits, referral | `packages/web/src/features/account` |
| 3.13 | Responsible Gaming: limits UI, self-exclusion, reality check, cool-off | `packages/web/src/features/responsible-gaming` |
| 3.14 | PWA: manifest, service worker, offline betting slip cache, push notifications | `packages/web/public/` |

### Phase 4: Admin Panel (Weeks 15-17)
| ID | Task | Deliverable |
|----|------|-------------|
| 4.1 | Admin scaffold: Vue 3 + PrimeVue + UnoCSS + role-based access | `packages/admin` |
| 4.2 | **Operator self-serve portal**: tenant CRUD, config editor (JSON + form), theme builder, domain SSL | `packages/admin/src/modules/tenant-portal` |
| 4.3 | User management: search, impersonate, KYC review, limits, suspension, audit log | `packages/admin/src/modules/users` |
| 4.4 | Betting ops: event/market management, odds override, settlement control, void bets | `packages/admin/src/modules/betting` |
| 4.5 | Exchange ops: order book monitor, liquidity provider tools, commission config | `packages/admin/src/modules/exchange` |
| 4.6 | Casino ops: provider config, game enable/disable, jackpot monitoring | `packages/admin/src/modules/casino` |
| 4.7 | Finance: wallet overview, transaction search, manual adjustments, payouts, reports | `packages/admin/src/modules/finance` |
| 4.8 | Compliance: AML alerts, responsible gaming overview, regulatory reports | `packages/admin/src/modules/compliance` |
| 4.9 | Content: banners, promotions, bonuses, CMS for static pages | `packages/admin/src/modules/content` |
| 4.10 | Analytics: dashboards (GGR, NGR, ARPU, retention, churn, sports/market breakdown) | `packages/admin/src/modules/analytics` |

### Phase 5: Mobile Apps (Weeks 18-22)
| ID | Task | Deliverable |
|----|------|-------------|
| 5.1 | Expo/React Native scaffold: shared code with web (features, hooks, types) | `packages/mobile` |
| 5.2 | Native navigation: Expo Router, deep linking, universal links | `packages/mobile/src/app` |
| 5.3 | Native UI Kit: adapt design system, gesture handling, haptics | `packages/mobile/src/shared/ui` |
| 5.4 | Auth flow: biometric, PIN, secure storage, push token registration | `packages/mobile/src/features/auth` |
| 5.5 | Sportsbook/Exchange: native betslip, swipe actions, pull-to-refresh | `packages/mobile/src/features/sportsbook` |
| 5.6 | Casino: WebView launcher with bridge, native wallet balance sync | `packages/mobile/src/features/casino` |
| 5.7 | Background: push notifications (FCM/APNs), background fetch, app clips | `packages/mobile/src/background` |
| 5.8 | Build pipeline: EAS Build, CodePush, TestFlight/Play Console automation | `packages/mobile/eas.json` |
| 5.9 | PWA fallback: ensure web works as installable PWA on mobile | `packages/web` |

### Phase 6: Hardening & Launch (Weeks 23-24)
| ID | Task | Deliverable |
|----|------|-------------|
| 6.1 | Load testing: k6 scripts for API, WebSocket, matching engine | `packages/e2e/load` |
| 6.2 | Security audit: OWASP, penetration test, dependency scan, secrets audit | `docs/security/audit-report.md` |
| 6.3 | Compliance verification: jurisdictional requirements, RNG cert, responsible gaming | `docs/compliance/verification.md` |
| 6.4 | Disaster recovery: backup/restore drills, multi-region failover, RPO/RTO | `infrastructure/scripts/dr-drill.sh` |
| 6.5 | Documentation: API docs (OpenAPI), SDK, operator runbook, developer guide | `docs/` |
| 6.6 | Pilot tenant onboarding: config, DNS, SSL, test bets, go-live checklist | `docs/operations/onboarding-checklist.md` |
| 6.7 | Monitoring: Grafana dashboards, alerting rules, SLO definitions, on-call runbook | `infrastructure/kubernetes/monitoring` |

---

## 4. Critical Path & Risks

| Risk | Impact | Likelihood | Mitigation | Owner |
|------|--------|------------|------------|-------|
| Exchange matching engine correctness | Financial loss, regulatory | High | Formal verification, property-based testing, chaos testing | Backend Lead |
| Multi-tenant data isolation | Data leakage, compliance | High | Row-level security, integration tests per tenant, audit logs | Backend Lead |
| Real-time odds latency | UX, arbitrage risk | Medium | WebSocket + Redis pub/sub, edge caching, <100ms SLA | Backend Eng |
| Casino provider integration complexity | Delays, revenue loss | Medium | Sandbox first, contract tests, fallback providers | Backend Eng |
| Regulatory compliance per jurisdiction | License revocation | High | Legal review per market, configurable compliance engine | Product/Compliance |
| Mobile app store approval (gambling) | Distribution blocked | High | PWA first, progressive enhancement, alternative distribution | Mobile Eng |

---

## 5. Team Structure (Suggested)

| Role | Count | Focus |
|------|-------|-------|
| Backend Lead | 1 | API, matching engine, wallet, infrastructure |
| Backend Engineers | 3 | Sportsbook, exchange, casino, workers |
| Frontend Lead | 1 | Web architecture, theme system, performance |
| Frontend Engineers | 3 | Sportsbook, casino, account, admin |
| Mobile Engineer | 1 | React Native, native bridges, build pipeline |
| DevOps/Platform | 1 | K8s, CI/CD, monitoring, security, multi-tenant ops |
| QA/Automation | 1 | E2E tests, contract tests, load tests, compliance |
| Product/Compliance | 1 | Requirements, jurisdictional config, operator onboarding |

---

## 6. Key Technical Decisions (ADRs Pending)

| # | Decision | Options | Leaning | Status |
|---|----------|---------|---------|--------|
| 1 | Matching engine language | TypeScript, **Rust**, Go | **Rust** (separate gRPC service) | Pending |
| 2 | Database | PostgreSQL, CockroachDB, TimescaleDB | **PostgreSQL** + read replicas | Pending |
| 3 | Message broker | Redis Streams, **Kafka**, NATS | **Redis Streams** (simpler), Kafka later | Pending |
| 4 | Frontend styling | Tailwind, **UnoCSS**, CSS Modules | **UnoCSS** (smaller, configurable) | Pending |
| 5 | State management | **Pinia**, Zustand, VueUse | **Pinia** (official, SSR-ready) | Pending |
| 6 | Real-time | Socket.io, **native WS + uWebSockets.js**, Ably | **Native WS** + Redis adapter | Pending |
| 7 | Auth provider | Custom JWT, **Keycloak**, Auth0 | **Custom JWT** + Keycloak (SSO) | Pending |
| 8 | KYC provider | Jumio, Onfido, **Veriff**, Sumsub | Configurable adapter, start with one | Pending |
| 9 | Payment gateway | Razorpay, Cashfree, Stripe, custom | Adapter pattern, multiple per tenant | Pending |
| 10 | Sports feed | Betradar, Sportradar, Betgenius, LSports | Adapter pattern, primary + backup | Pending |

---

## 7. Deliverables for This Planning Phase

| File | Description | Status |
|------|-------------|--------|
| `PLAN.md` | This document | ✅ Done |
| `ARCHITECTURE.md` | System diagrams, data flows, API contracts | ⏳ Next |
| `TENANT_CONFIG_SCHEMA.json` | JSON Schema for tenant config validation | ⏳ Next |
| `API_CONTRACTS.yaml` | OpenAPI 3.1 spec (generated from code later) | ⏳ Later |
| `DATABASE_SCHEMA.prisma` | Prisma schema (drafted in plan) | ⏳ Next |
| `SPRINT_BREAKDOWN.xlsx` | 2-week sprints with story points, dependencies | ⏳ Next |
| `RISK_REGISTER.md` | Risks, mitigation, owners, status | ⏳ Next |
| `DECISION_LOG.md` | ADRs for each decision above | ⏳ Next |

---

## 8. Next Steps

1. **Review this plan** — Confirm, adjust, or request changes
2. **Generate remaining planning docs** — `ARCHITECTURE.md`, `TENANT_CONFIG_SCHEMA.json`, `DATABASE_SCHEMA.prisma`, `RISK_REGISTER.md`, `DECISION_LOG.md`
3. **Finalize ADRs** — Resolve 10 key technical decisions
4. **Begin Phase 0 implementation** — Monorepo scaffold

---

## 9. Approval

| Role | Name | Status | Date |
|------|------|--------|------|
| Product Owner | | ⬜ Pending | |
| Technical Lead | | ⬜ Pending | |
| Compliance Lead | | ⬜ Pending | |
| DevOps Lead | | ⬜ Pending | |

---

*End of PLAN.md v1.0*