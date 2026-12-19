# Sprint Breakdown — White-Label Betting Exchange

**Version:** 1.0
**Status:** Draft
**Sprint Length:** 2 weeks
**Total Sprints:** 12 (24 weeks)
**Team Velocity Estimate:** 80 story points/sprint (5 engineers × 16 pts)

---

## Sprint Capacity Model

| Role | Count | Points/Sprint | Total |
|------|-------|---------------|-------|
| Backend Lead | 1 | 16 | 16 |
| Backend Engineers | 3 | 16 | 48 |
| Frontend Lead | 1 | 16 | 16 |
| Frontend Engineers | 3 | 16 | 48 |
| Mobile Engineer | 1 | 16 | 16 |
| DevOps | 1 | 8 | 8 |
| QA/Automation | 1 | 8 | 8 |
| **Total** | **11** | | **160** |

**Buffer:** 20% (32 pts) for unknowns, bugs, meetings
**Committed Capacity:** 128 pts/sprint

---

## Sprint 1-2: Foundation (Phase 0)

### Sprint 1 (Weeks 1-2) — Target: 120 pts

| ID | Story | Points | Owner | Dependencies |
|----|-------|--------|-------|--------------|
| F-01 | Initialize Turborepo monorepo with pnpm workspaces | 8 | DevOps | — |
| F-02 | Configure TypeScript base config, ESLint, Prettier, Husky | 5 | DevOps | F-01 |
| F-03 | Create `packages/config` with Zod tenant schema validator | 13 | Backend Lead | F-01 |
| F-04 | Create `packages/core` with domain primitives (Money, Odds, Stake, Probability) | 21 | Backend Lead | F-01 |
| F-05 | Implement betting math: implied probability, margin, payout, commission | 13 | Backend Eng | F-04 |
| F-06 | Implement wallet ledger: double-entry, account codes, balance projection | 21 | Backend Eng | F-04 |
| F-07 | Define event feed interfaces: RawEvent, NormalizedEvent, MarketUpdate | 8 | Backend Eng | F-04 |
| F-08 | Prisma schema: Tenant, TenantDomain, TenantConfig, User, Session | 13 | Backend Lead | F-03 |
| F-09 | Prisma schema: Wallet, Transaction, LedgerEntry (event-sourced) | 13 | Backend Eng | F-06 |
| F-10 | Prisma schema: Sport, Event, Market, Selection, Order, OrderMatch, Bet | 21 | Backend Lead | F-08 |
| F-11 | GitHub Actions: lint, typecheck, test, build, Docker | 13 | DevOps | F-01 |
| F-12 | Docker Compose: Postgres, Redis, Kafka, API, Web, Admin | 8 | DevOps | F-01 |

**Sprint 1 Total: ~157 pts** (over capacity — trim F-06/F-07 to Sprint 2)

### Sprint 2 (Weeks 3-4) — Target: 128 pts

| ID | Story | Points | Owner | Dependencies |
|----|-------|--------|-------|--------------|
| F-13 | Complete wallet ledger implementation + tests | 13 | Backend Eng | F-06 |
| F-14 | Complete event feed interfaces + normalization types | 8 | Backend Eng | F-07 |
| F-15 | Prisma schema: Casino, Virtual Sports, Matka, Fantasy | 13 | Backend Lead | F-10 |
| F-16 | Prisma schema: Bonus, UserBonus, ResponsibleGaming, Affiliate, Referral | 13 | Backend Eng | F-10 |
| F-17 | Prisma schema: AuditLog, Notification, ContentPage, Banner | 8 | Backend Eng | F-10 |
| F-18 | RLS policies migration + test harness | 21 | Backend Lead | F-08..F-17 |
| F-19 | Database seeding: demo tenant, sports, markets, casino providers | 8 | Backend Eng | F-18 |
| F-20 | CI: Prisma migrate deploy, seed, integration test | 13 | DevOps | F-11 |
| F-21 | ADR review meeting + decisions documented | 5 | Tech Lead | All ADRs |
| F-22 | Architecture diagram (Mermaid) + documentation | 8 | Tech Lead | — |

**Sprint 2 Total: ~120 pts**

---

## Sprint 3-6: Platform Core (Phase 1)

### Sprint 3 (Weeks 5-6) — API Scaffold & Auth

| ID | Story | Points | Owner | Dependencies |
|----|-------|--------|-------|--------------|
| C-01 | NestJS API scaffold: modules, guards, interceptors, pipes | 13 | Backend Lead | F-01..F-22 |
| C-02 | Tenant resolution guard (host/subdomain → tenant_id) | 8 | Backend Eng | C-01 |
| C-03 | Auth module: JWT access/refresh, RS256, JWKS rotation | 21 | Backend Lead | C-01 |
| C-04 | Auth: Login, Register, Demo mode, Forgot/Reset password | 13 | Backend Eng | C-03 |
| C-05 | Auth: 2FA (TOTP), device tracking, session management | 13 | Backend Eng | C-03 |
| C-06 | KYC module: adapter interface, Veriff integration | 21 | Backend Eng | C-01 |
| C-07 | User module: profile, sessions, devices, KYC status | 8 | Backend Eng | C-03 |
| C-08 | Health checks, metrics (Prometheus), structured logging | 8 | DevOps | C-01 |
| C-09 | OpenAPI/Swagger generation + CI validation | 5 | Backend Eng | C-01 |

**Sprint 3 Total: ~118 pts**

### Sprint 4 (Weeks 7-8) — Wallet & Sportsbook

| ID | Story | Points | Owner | Dependencies |
|----|-------|--------|-------|--------------|
| C-10 | Wallet module: balance, transactions, deposit/withdraw initiation | 21 | Backend Eng | C-01, F-06 |
| C-11 | Wallet: double-entry ledger, optimistic locking, reconciliation | 21 | Backend Lead | C-10 |
| C-12 | Sports feed: Betradar Kafka Connect connector (dev) | 21 | Backend Eng | F-10 |
| C-13 | Sports feed: Normalizer worker (raw → internal schema) | 13 | Backend Eng | C-12 |
| C-14 | Sportsbook: Event/Market/Selection CRUD + feed sync | 21 | Backend Lead | C-01 |
| C-15 | Sportsbook: Odds snapshot, market status transitions | 13 | Backend Eng | C-14 |
| C-16 | Sportsbook: Settlement criteria engine | 13 | Backend Eng | C-14 |

**Sprint 4 Total: ~123 pts**

### Sprint 5 (Weeks 9-10) — Exchange Matching Engine (Rust)

| ID | Story | Points | Owner | Dependencies |
|----|-------|--------|-------|--------------|
| C-17 | Rust project setup: Cargo workspace, tonic, prost, tokio | 8 | Backend Lead | F-01 |
| C-18 | Order book data structure: price-time priority, levels, orders | 21 | Backend Lead | C-17 |
| C-19 | Matching logic: back/lay, partial fills, price improvement | 21 | Backend Lead | C-18 |
| C-20 | gRPC service: SubmitOrder, CancelOrder, GetOrderBook, StreamOrderBook | 13 | Backend Lead | C-19 |
| C-21 | Risk checks: max stake, exposure, liability, commission | 13 | Backend Eng | C-19 |
| C-22 | Unit tests: property-based (proptest), 10k random scenarios | 21 | Backend Lead | C-19 |
| C-23 | Benchmark: 100k orders/sec, P99 < 1ms | 8 | Backend Lead | C-22 |
| C-24 | Dockerfile + K8s deployment for matching engine | 5 | DevOps | C-20 |

**Sprint 5 Total: ~110 pts** (heavy R&D — may spill to Sprint 6)

### Sprint 6 (Weeks 11-12) — Exchange Integration & Bet Module

| ID | Story | Points | Owner | Dependencies |
|----|-------|--------|-------|--------------|
| C-25 | API ↔ Matching Engine gRPC client (tonic) | 13 | Backend Eng | C-20 |
| C-26 | Exchange API: place order, cancel, my orders, order book | 13 | Backend Eng | C-25 |
| C-27 | Bet module: validate, place (sportsbook + exchange) | 21 | Backend Lead | C-10, C-26 |
| C-28 | Bet: cash-out calculation, partial cash-out | 13 | Backend Eng | C-27 |
| C-29 | Settlement worker: consume jobs, settle bets, update wallet | 21 | Backend Lead | C-11, C-16 |
| C-30 | Settlement: exchange order match → bet creation | 13 | Backend Eng | C-26, C-29 |
| C-31 | WebSocket gateway: odds, bets, balance, notifications | 21 | Backend Lead | C-01 |
| C-32 | WebSocket: auth, channels, presence, backpressure | 13 | Backend Eng | C-31 |

**Sprint 6 Total: ~128 pts**

---

## Sprint 7-9: Casino & Games (Phase 2)

### Sprint 7 (Weeks 13-14) — Casino Aggregator

| ID | Story | Points | Owner | Dependencies |
|----|-------|--------|-------|--------------|
| G-01 | Casino provider interface: launch, balance, callback, session | 13 | Backend Eng | C-01 |
| G-02 | Evolution adapter: sandbox integration | 21 | Backend Eng | G-01 |
| G-03 | Pragmatic Play adapter: sandbox integration | 21 | Backend Eng | G-01 |
| G-04 | Playtech adapter: sandbox integration | 13 | Backend Eng | G-01 |
| G-05 | Game lobby service: categories, search, filters, RTP | 13 | Backend Eng | G-01 |
| G-06 | Session management: launch URL, iframe, balance sync | 13 | Backend Eng | G-02 |
| G-07 | Casino webhook handler: bet, win, session end | 13 | Backend Eng | G-02 |

**Sprint 7 Total: ~107 pts**

### Sprint 8 (Weeks 15-16) — Traditional & Virtual Games

| ID | Story | Points | Owner | Dependencies |
|----|-------|--------|-------|--------------|
| G-08 | Matka engine: markets, draws, scheduling, settlement | 21 | Backend Lead | F-15 |
| G-09 | Virtual sports: race generator, card generator, RNG | 21 | Backend Eng | F-15 |
| G-10 | Fantasy sports: contest, entry, scoring, prize distribution | 21 | Backend Eng | F-15 |
| G-11 | Provably fair RNG for virtual (commit-reveal) | 13 | Backend Lead | G-09 |
| G-12 | Game launch tracking, session analytics | 8 | Backend Eng | G-06 |

**Sprint 8 Total: ~84 pts** (lighter — buffer for casino integration issues)

### Sprint 9 (Weeks 17-18) — Compliance, Fraud, Admin API

| ID | Story | Points | Owner | Dependencies |
|----|-------|--------|-------|--------------|
| G-13 | Fraud/AML rules engine: velocity, device, geo, custom rules | 21 | Backend Lead | C-06 |
| G-14 | Responsible gaming: limits enforcement, self-exclusion, reality check | 13 | Backend Eng | C-01 |
| G-15 | Affiliate/Referral: tracking, commission calculation, payout | 13 | Backend Eng | F-16 |
| G-16 | Bonus engine: wagering, expiry, liability tracking | 13 | Backend Eng | F-16 |
| G-17 | Admin API: tenant config, user management, betting ops | 21 | Backend Lead | C-01 |
| G-18 | Admin API: finance, compliance, content, analytics | 13 | Backend Eng | G-17 |
| G-19 | Audit log: immutable, query API, export | 8 | Backend Eng | C-01 |

**Sprint 9 Total: ~102 pts**

---

## Sprint 10-14: Frontend Web (Phase 3)

### Sprint 10 (Weeks 19-20) — Web Scaffold & Design System

| ID | Story | Points | Owner | Dependencies |
|----|-------|--------|-------|--------------|
| W-01 | Vite + Vue 3 + Pinia + Vue Router + UnoCSS scaffold | 13 | Frontend Lead | F-01 |
| W-02 | Design system package: tokens, theme builder, component primitives | 21 | Frontend Lead | W-01 |
| W-03 | UnoCSS preset: design tokens → CSS variables | 13 | Frontend Lead | W-02 |
| W-04 | Theme plugin: runtime tenant theme injection, dark/light/RTL | 13 | Frontend Eng | W-02 |
| W-05 | Tenant plugin: config fetch, feature flags, route guards, i18n | 13 | Frontend Eng | W-01 |
| W-06 | Layouts: Main, Auth, Admin, Embed | 13 | Frontend Eng | W-01 |
| W-07 | UI Kit: Button, Input, Card, Modal, Dropdown, Tabs, Table, Badge | 21 | Frontend Eng | W-02 |

**Sprint 10 Total: ~107 pts**

### Sprint 11 (Weeks 21-22) — Auth, Dashboard, Sportsbook

| ID | Story | Points | Owner | Dependencies |
|----|-------|--------|-------|--------------|
| W-08 | Auth flow: Login, Register, Demo, 2FA, KYC upload | 21 | Frontend Eng | W-05, C-04 |
| W-09 | Dashboard: balance, quick actions, open bets, promotions, RG | 13 | Frontend Eng | W-05, C-10 |
| W-10 | Sportsbook: Sport list → Event list → Event view | 21 | Frontend Lead | W-05, C-14 |
| W-11 | Sportsbook: Market tabs, Selection odds, Odds animation | 13 | Frontend Eng | W-10 |
| W-12 | Bet slip: Singles, Multiples, System, Stake input, Quick stakes | 21 | Frontend Lead | W-10 |
| W-13 | Bet slip: Odds lock, Max payout, Cash-out preview | 13 | Frontend Eng | W-12 |

**Sprint 11 Total: ~102 pts**

### Sprint 12 (Weeks 23-24) — Exchange, Casino, Account

| ID | Story | Points | Owner | Dependencies |
|----|-------|--------|-------|--------------|
| W-14 | Exchange view: Order book ladder, Depth chart, Back/Lay buttons | 21 | Frontend Lead | W-02, C-26 |
| W-15 | Exchange: My orders, Order history, Partial fill display | 13 | Frontend Eng | W-14 |
| W-16 | Casino lobby: Provider tabs, Game cards, Launch modal | 21 | Frontend Lead | W-02, G-05 |
| W-17 | Casino: Session management, Balance sync, Game history | 13 | Frontend Eng | W-16, G-06 |
| W-18 | Account: Bet history (filters, export), P&L charts, Statement | 21 | Frontend Eng | W-05, C-27 |
| W-19 | Account: Limits UI, Self-exclusion, Reality check, Cool-off | 13 | Frontend Eng | W-05, G-14 |
| W-20 | Referral: Code, Stats, Referral list | 8 | Frontend Eng | W-05, G-15 |

**Sprint 12 Total: ~103 pts**

### Sprint 13 (Weeks 25-26) — PWA, Polish, Admin Web

| ID | Story | Points | Owner | Dependencies |
|----|-------|--------|-------|--------------|
| W-21 | PWA: Manifest, Service Worker, Offline betslip, Push | 21 | Frontend Lead | W-01 |
| W-22 | Performance: Code splitting, Lazy loading, Bundle analysis | 13 | Frontend Eng | W-01 |
| W-23 | Accessibility: ARIA, Keyboard nav, Screen reader, Contrast | 13 | Frontend Eng | W-02 |
| W-24 | E2E tests: Critical paths (auth, bet, deposit, withdraw) | 21 | QA | W-08..W-19 |
| W-25 | Admin Web scaffold: Vue 3 + PrimeVue + RBAC | 13 | Frontend Lead | W-01 |
| W-26 | Admin: Tenant portal (config editor, theme builder, domain SSL) | 21 | Frontend Lead | W-25, G-17 |

**Sprint 13 Total: ~102 pts**

### Sprint 14 (Weeks 27-28) — Admin Modules

| ID | Story | Points | Owner | Dependencies |
|----|-------|--------|-------|--------------|
| W-27 | Admin: User management (search, impersonate, KYC, limits) | 21 | Frontend Eng | W-25, G-17 |
| W-28 | Admin: Betting ops (events, markets, odds override, settlement) | 21 | Frontend Eng | W-25, G-17 |
| W-29 | Admin: Exchange ops (order book, liquidity, commission) | 13 | Frontend Eng | W-25, G-17 |
| W-30 | Admin: Casino ops (providers, games, jackpots) | 13 | Frontend Eng | W-25, G-17 |
| W-31 | Admin: Finance (wallets, transactions, adjustments, payouts) | 13 | Frontend Eng | W-25, G-17 |
| W-32 | Admin: Compliance (AML alerts, RG overview, reports) | 13 | Frontend Eng | W-25, G-17 |
| W-33 | Admin: Analytics (GGR, NGR, ARPU, retention, churn) | 13 | Frontend Eng | W-25, G-17 |

**Sprint 14 Total: ~107 pts**

---

## Sprint 15-18: Mobile Apps (Phase 4)

### Sprint 15 (Weeks 29-30) — Mobile Scaffold

| ID | Story | Points | Owner | Dependencies |
|----|-------|--------|-------|--------------|
| M-01 | Expo + React Native + TypeScript + Expo Router scaffold | 13 | Mobile Eng | F-01 |
| M-02 | Shared code strategy: features/hooks/types from web | 13 | Mobile Eng | W-01 |
| M-03 | Native navigation: Stack, Tabs, Deep linking, Universal links | 13 | Mobile Eng | M-01 |
| M-04 | Design system port: Native UI Kit (gesture, haptics, reanimated) | 21 | Mobile Eng | W-02 |
| M-05 | Auth flow: Biometric, PIN, Secure storage, Push token | 13 | Mobile Eng | W-08 |

**Sprint 15 Total: ~73 pts**

### Sprint 16 (Weeks 31-32) — Sportsbook & Exchange Mobile

| ID | Story | Points | Owner | Dependencies |
|----|-------|--------|-------|--------------|
| M-06 | Sportsbook: Sport/Event list, Pull-to-refresh, Infinite scroll | 13 | Mobile Eng | M-04, W-10 |
| M-07 | Event view: Markets, Selections, Native odds animation | 13 | Mobile Eng | M-06 |
| M-08 | Bet slip: Native, Swipe actions, Quick stakes, Haptics | 21 | Mobile Eng | W-12 |
| M-09 | Exchange: Order book ladder, Depth chart, Back/Lay gestures | 21 | Mobile Eng | W-14 |

**Sprint 16 Total: ~68 pts**

### Sprint 17 (Weeks 33-34) — Casino & Account Mobile

| ID | Story | Points | Owner | Dependencies |
|----|-------|--------|-------|--------------|
| M-10 | Casino: WebView launcher, Bridge (balance, close, result) | 21 | Mobile Eng | W-16 |
| M-11 | Account: Bet history, P&L, Statement, Limits, RG | 13 | Mobile Eng | W-18 |
| M-12 | Push notifications: FCM/APNs, Background fetch, Deep links | 13 | Mobile Eng | M-05 |
| M-13 | Offline support: Betslip cache, Sync on reconnect | 13 | Mobile Eng | M-02 |

**Sprint 17 Total: ~60 pts**

### Sprint 18 (Weeks 35-36) — Build Pipeline & Polish

| ID | Story | Points | Owner | Dependencies |
|----|-------|--------|-------|--------------|
| M-14 | EAS Build config: iOS/Android, Profiles, Secrets | 13 | Mobile Eng | M-01 |
| M-15 | CodePush: OTA updates, Rollout, Rollback | 13 | Mobile Eng | M-14 |
| M-16 | TestFlight / Play Console automation | 13 | Mobile Eng | M-14 |
| M-17 | PWA fallback verification | 8 | Mobile Eng | W-21 |
| M-18 | Mobile E2E: Detox critical paths | 13 | QA | M-06..M-11 |

**Sprint 18 Total: ~60 pts**

---

## Sprint 19-20: Hardening & Launch (Phase 5)

### Sprint 19 (Weeks 37-38) — Load Testing & Security

| ID | Story | Points | Owner | Dependencies |
|----|-------|--------|-------|--------------|
| H-01 | k6 scripts: API, WebSocket, Matching engine, Settlement | 21 | QA | All |
| H-02 | Load test: 2x peak, 48h soak, Spike 3x 10min | 13 | QA | H-01 |
| H-03 | Chaos engineering: Pod kill, Network latency, DB failover | 13 | DevOps | H-02 |
| H-04 | Security audit: OWASP ZAP, Dependency scan, Secrets scan | 13 | DevOps | All |
| H-05 | Penetration test (external) coordination | 8 | DevOps | H-04 |
| H-06 | Performance benchmarks: Latency, Throughput, Error rate | 8 | QA | H-02 |

**Sprint 19 Total: ~76 pts**

### Sprint 20 (Weeks 39-40) — Compliance, DR, Documentation

| ID | Story | Points | Owner | Dependencies |
|----|-------|--------|-------|--------------|
| H-07 | Compliance verification: Jurisdictional checklists, RNG cert | 13 | Product | G-14, G-11 |
| H-08 | Disaster recovery: Backup/restore drill, RPO/RTO validation | 13 | DevOps | All |
| H-09 | API docs: OpenAPI spec, Postman collection, SDK | 13 | Backend Lead | C-09 |
| H-10 | Operator runbook: Onboarding, Config, Troubleshooting | 13 | Product | G-17 |
| H-11 | Developer guide: Architecture, Contributing, Deployment | 8 | Tech Lead | All |
| H-12 | Pilot tenant onboarding: DNS, SSL, Config, Test bets, Go-live | 21 | Product | G-17, W-26 |

**Sprint 20 Total: ~81 pts**

---

## Sprint 21-22: Buffer & Pilot Launch

### Sprint 21 (Weeks 41-42) — Buffer Sprint

| ID | Story | Points | Owner | Dependencies |
|----|-------|--------|-------|--------------|
| B-01 | Bug bash: Critical/High bugs from load test | 21 | All | H-02 |
| B-02 | Performance tuning: DB indexes, Query optimization | 13 | Backend Lead | H-02 |
| B-03 | Mobile polish: Animations, Transitions, Edge cases | 13 | Mobile Eng | M-18 |
| B-04 | Admin polish: Bulk actions, Export, Filters | 13 | Frontend Eng | W-33 |
| B-05 | Documentation finalization | 8 | Tech Lead | H-09..H-11 |

**Sprint 21 Total: ~68 pts**

### Sprint 22 (Weeks 43-44) — Pilot Launch & Hypercare

| ID | Story | Points | Owner | Dependencies |
|----|-------|--------|-------|--------------|
| L-01 | Pilot tenant: Production deploy, Smoke tests | 13 | DevOps | H-12 |
| L-02 | Pilot tenant: Real bets, Settlement verification | 13 | Backend Lead | L-01 |
| L-03 | Hypercare: 2-week intensive monitoring, On-call | 21 | All | L-02 |
| L-04 | Post-launch retrospective | 8 | PM | L-03 |
| L-05 | Phase 2 planning: Crypto, GraphQL, ML, Copy trading | 13 | PM | L-04 |

**Sprint 22 Total: ~68 pts**

---

## Milestone Summary

| Milestone | Target Sprint | Target Week | Criteria |
|-----------|---------------|-------------|----------|
| **M1: Foundation Complete** | Sprint 2 | Week 4 | Monorepo, CI/CD, DB schema, Core domain models |
| **M2: API + Auth + Wallet** | Sprint 4 | Week 8 | Tenant API, JWT auth, Wallet ledger, Deposit/Withdraw |
| **M3: Sportsbook Functional** | Sprint 6 | Week 12 | Events, Markets, Odds, Bet placement, Settlement |
| **M4: Exchange Live** | Sprint 6 | Week 12 | Matching engine, Order book, Back/Lay, gRPC |
| **M5: Casino Integrated** | Sprint 9 | Week 18 | 3 providers, Lobby, Session, Webhooks |
| **M6: Web App Feature Complete** | Sprint 14 | Week 28 | All user flows, PWA, Admin portal |
| **M7: Mobile App Feature Complete** | Sprint 18 | Week 36 | iOS/Android builds, Push, Offline |
| **M8: Load Test Passed** | Sprint 19 | Week 38 | 2x peak, <100ms P99 API, <1ms matching |
| **M9: Security Audit Passed** | Sprint 19 | Week 38 | No Critical/High findings |
| **M10: Compliance Verified** | Sprint 20 | Week 40 | Jurisdictional checklists, RG audit |
| **M11: Pilot Tenant Live** | Sprint 22 | Week 44 | Real money bets, Settled, Monitored |
| **M12: Phase 1 Complete** | Sprint 22 | Week 44 | Retrospective, Phase 2 plan |

---

## Dependency Graph (Critical Path)

```
F-01 → F-03 → F-04 → F-05/F-06 → F-08 → F-10 → F-18 → C-01 → C-02 → C-03 → C-10 → C-14 → C-27 → C-29
                                                        ↘ F-11 → C-08
                                    ↘ F-07 → C-12 → C-13 → C-14
C-17 → C-18 → C-19 → C-20 → C-22 → C-25 → C-26 → C-27
W-01 → W-02 → W-03 → W-04/W-05 → W-08 → W-10 → W-12 → W-14
M-01 → M-02 → M-04 → M-06 → M-08
```

---

## Capacity vs Commitment Tracker

| Sprint | Committed (pts) | Completed (pts) | Velocity | Carryover |
|--------|-----------------|-----------------|----------|-----------|
| 1 | 128 | — | — | — |
| 2 | 120 | — | — | — |
| 3 | 118 | — | — | — |
| 4 | 123 | — | — | — |
| 5 | 110 | — | — | — |
| 6 | 128 | — | — | — |
| 7 | 107 | — | — | — |
| 8 | 84 | — | — | — |
| 9 | 102 | — | — | — |
| 10 | 107 | — | — | — |
| 11 | 102 | — | — | — |
| 12 | 103 | — | — | — |
| 13 | 102 | — | — | — |
| 14 | 107 | — | — | — |
| 15 | 73 | — | — | — |
| 16 | 68 | — | — | — |
| 17 | 60 | — | — | — |
| 18 | 60 | — | — | — |
| 19 | 76 | — | — | — |
| 20 | 81 | — | — | — |
| 21 | 68 | — | — | — |
| 22 | 68 | — | — | — |

---

*End of SPRINT_BREAKDOWN.md v1.0*