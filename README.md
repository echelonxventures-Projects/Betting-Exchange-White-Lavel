# White-Label Betting Exchange Platform

> A production-ready, multi-tenant betting exchange platform with sportsbook, exchange (back/lay), live casino, traditional games, and full white-label operator tooling.

---

## 📋 Documentation

| Document | Description | Status |
|----------|-------------|--------|
| [`docs/planning/PLAN.md`](docs/planning/PLAN.md) | Implementation plan, phases, timeline, team | ✅ v1.0 |
| [`docs/planning/ARCHITECTURE.md`](docs/planning/ARCHITECTURE.md) | System architecture, data flows, API contracts | ✅ v1.0 |
| [`docs/planning/TENANT_CONFIG_SCHEMA.json`](docs/planning/TENANT_CONFIG_SCHEMA.json) | JSON Schema for tenant configuration validation | ✅ v1.0 |
| [`docs/planning/TENANT_EXAMPLE_CONFIG.json`](docs/planning/TENANT_EXAMPLE_CONFIG.json) | Example tenant configuration (AlphaBet) | ✅ v1.0 |
| [`docs/planning/DATABASE_SCHEMA.prisma`](docs/planning/DATABASE_SCHEMA.prisma) | Complete Prisma schema with RLS policies | ✅ v1.0 |
| [`docs/planning/RISK_REGISTER.md`](docs/planning/RISK_REGISTER.md) | Risk assessment, mitigation, tracking | ✅ v1.0 |
| [`docs/planning/DECISION_LOG.md`](docs/planning/DECISION_LOG.md) | Architecture Decision Records (ADRs) | ✅ v1.0 |
| [`docs/planning/SPRINT_BREAKDOWN.md`](docs/planning/SPRINT_BREAKDOWN.md) | 22 sprints, 128 pts/sprint, dependencies | ✅ v1.0 |

---

## 🏗️ Architecture Overview

```
┌─────────────┐     ┌─────────────┐     ┌─────────────────┐
│   Web App   │     │ Mobile App  │     │   Admin Panel   │
│  (Vue 3)    │     │ (React Native)│   │   (Vue 3)       │
└──────┬──────┘     └──────┬──────┘     └────────┬────────┘
       │                   │                      │
       └───────────────────┼──────────────────────┘
                           ▼
              ┌─────────────────────────┐
              │     API Gateway         │
              │  (Kong / Traefik)       │
              │  TLS │ Rate Limit │ RLS │
              └───────────┬─────────────┘
                          │
        ┌─────────────────┼─────────────────┐
        ▼                 ▼                 ▼
┌───────────────┐ ┌───────────────┐ ┌───────────────┐
│  API Cluster  │ │ WS Cluster    │ │ Matching      │
│  (NestJS)     │ │ (uWS.js)      │ │ Engine (Rust) │
│  Auth, User,  │ │ Odds, Bets,   │ │ Order Book,   │
│  Wallet, Bet, │ │ Balance,      │ │ Matching,     │
│  Sports,      │ │ Notifications │ │ Settlement    │
│  Casino, Admin│ │               │ │ gRPC          │
└───────────────┘ └───────────────┘ └───────────────┘
        │                 │                 │
        └─────────────────┼─────────────────┘
                          ▼
         ┌────────────────────────────────┐
         │  PostgreSQL + Redis + Kafka    │
         │  RLS per tenant │ Pub/Sub │    │
         │  Streams        │ Events  │    │
         └────────────────────────────────┘
```

---

## ✨ Key Features

| Category | Features |
|----------|----------|
| **Sportsbook** | Pre-match & In-play, 20+ sports, 50+ markets/event, Cash-out |
| **Exchange** | Back/Lay matching, Price-time priority, Partial fills, Order book ladder |
| **Casino** | Live dealer (Evolution, Pragmatic, Playtech), Slots, Jackpots, Game shows |
| **Traditional** | Matka/Satta markets, Virtual sports, Fantasy sports, Crash games |
| **Wallet** | Multi-currency, Double-entry ledger, Event-sourced, Instant reconciliation |
| **Compliance** | KYC/AML (Veriff/Onfido), RG limits, Self-exclusion, Jurisdictional config |
| **White-Label** | Per-tenant theme, features, domains, payments, providers, compliance |
| **Operator Portal** | Self-serve config, Theme builder, Domain SSL, Analytics, User mgmt |

---

## 🛠️ Tech Stack

| Layer | Technology |
|-------|------------|
| **Monorepo** | Turborepo, pnpm, TypeScript |
| **API** | NestJS, Prisma, PostgreSQL, Redis, Kafka |
| **Matching Engine** | Rust, tonic (gRPC), prost (Protobuf) |
| **Real-Time** | uWebSockets.js, Redis Pub/Sub, Protobuf |
| **Web** | Vue 3, Vite, Pinia, Vue Router, UnoCSS |
| **Mobile** | Expo, React Native, Expo Router |
| **Admin** | Vue 3, PrimeVue, UnoCSS |
| **Design System** | Shared package (tokens, components, hooks) |
| **Infrastructure** | Kubernetes, Helm/Kustomize, Prometheus, Grafana |
| **CI/CD** | GitHub Actions, Docker, EAS Build |

---

## 🚀 Quick Start (Planned)

```bash
# Clone & install
git clone https://github.com/echelonx-ventures/betting-exchange-white-label
cd betting-exchange-white-label
pnpm install

# Start infrastructure
docker-compose -f infrastructure/docker/docker-compose.yml up -d

# Run migrations
pnpm --filter=api prisma migrate dev

# Seed demo tenant
pnpm --filter=api prisma db seed

# Start development servers
pnpm dev
```

---

## 📦 Project Structure (Planned)

```
betting-exchange-white-label/
├── docs/planning/                 # All planning documents
├── packages/
│   ├── config/                    # Tenant schema, validators, theme tokens
│   ├── core/                      # Domain models, betting math, ledger
│   ├── design-system/             # Shared UI tokens, components, hooks
│   ├── api/                       # NestJS backend
│   │   ├── prisma/                # Database schema & migrations
│   │   └── src/modules/           # Feature modules
│   ├── matching-engine/           # Rust gRPC service
│   ├── web/                       # Vue 3 frontend
│   ├── mobile/                    # React Native / Expo
│   ├── admin/                     # Admin panel
│   ├── worker/                    # Background workers (BullMQ)
│   └── sdk/                       # TypeScript SDK
├── infrastructure/
│   ├── docker/                    # Docker Compose
│   ├── kubernetes/                # K8s manifests (base + tenant overlays)
│   ├── terraform/                 # Cloud infrastructure
│   └── scripts/                   # Operational scripts
└── .github/workflows/             # CI/CD pipelines
```

---

## 🎯 Phase 0 — Immediate Next Steps

1. **Review & approve planning documents** — Confirm scope, timeline, decisions
2. **Finalize ADRs** — Resolve 10 key technical decisions (see `DECISION_LOG.md`)
3. **Initialize monorepo** — Turborepo + pnpm + TypeScript config
4. **Create `packages/config`** — Zod tenant schema validator
5. **Create `packages/core`** — Domain primitives, betting math, ledger
6. **Generate Prisma schema** — From `DATABASE_SCHEMA.prisma`
7. **Set up CI/CD** — GitHub Actions for lint, test, build, Docker

---

## 📊 Timeline Overview

| Phase | Weeks | Focus |
|-------|-------|-------|
| **0: Foundation** | 1-2 | Monorepo, Core, DB, CI/CD |
| **1: Platform Core** | 3-6 | API, Auth, Wallet, Sportsbook, Exchange (Rust), Betting, WebSocket |
| **2: Casino & Games** | 7-9 | Providers, Matka, Virtual, Fantasy, Compliance, Admin API |
| **3: Web Frontend** | 10-14 | Design System, Theme, Sportsbook, Exchange, Casino, Account, Admin |
| **4: Mobile Apps** | 15-18 | React Native, Native UI, Push, Build Pipeline |
| **5: Hardening** | 19-20 | Load Test, Security, Compliance, DR, Docs |
| **6: Pilot Launch** | 21-22 | Bug Bash, Pilot Tenant, Hypercare |

**Total: 24 weeks (6 months) to pilot tenant live**

---

## 🤝 Contributing

This is a private repository for **echelonx-ventures**. Internal contributors only.

---

## 📄 License

Proprietary — All rights reserved.

---

## 🔗 Related Repositories

- `echelonx-ventures/betting-exchange-docs` — Extended documentation
- `echelonx-ventures/betting-exchange-infra` — Terraform modules
- `echelonx-ventures/betting-exchange-sdk` — Public SDK (planned)

---

*Generated from planning documents v1.0 — 2026-12-11*