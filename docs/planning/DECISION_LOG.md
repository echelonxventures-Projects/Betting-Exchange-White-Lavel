# Architecture Decision Records (ADRs) — White-Label Betting Exchange

**Version:** 1.0
**Status:** Draft — Decisions Pending Review
**Last Updated:** 2026-12-11

---

## ADR Template

Each ADR follows this structure:
- **Status**: Proposed | Accepted | Superseded | Rejected
- **Context**: What problem are we solving?
- **Decision**: What did we decide?
- **Consequences**: Trade-offs, risks, follow-up work
- **Alternatives Considered**: Other options evaluated

---

## ADR-001: Matching Engine Implementation Language

**Status:** Proposed  
**Date:** 2026-12-11  
**Owner:** Backend Lead

### Context
The betting exchange requires a high-performance, deterministic matching engine for back/lay order matching with price-time priority. Requirements:
- Sub-millisecond matching latency
- Formal verification capability
- No GC pauses during matching
- Horizontal scalability per market
- Audit trail for every match

### Decision
**Implement matching engine in Rust as a separate gRPC service.**

- Core matching logic: Rust (zero-cost abstractions, no GC, fearless concurrency)
- gRPC interface: `tonic` + `prost` (Protocol Buffers)
- Deployment: Dedicated node pool, horizontal scaling by market partition
- API communicates via gRPC (not REST) for latency

### Consequences
| Positive | Negative |
|----------|----------|
| Deterministic latency, no GC pauses | Additional language in stack (Rust expertise needed) |
| Formal verification feasible (Kani, Prusti) | gRPC adds operational complexity vs in-process |
| Memory safety, no data races | Separate deployment, monitoring, debugging |
| High throughput (100k+ orders/sec/core) | Serialization overhead (minimal with protobuf) |
| Can embed in other services later | Team learning curve |

### Alternatives Considered
| Option | Verdict | Reason |
|--------|---------|--------|
| TypeScript (Node.js) | ❌ Rejected | GC pauses, non-deterministic latency, no formal verification |
| Go | ❌ Rejected | GC pauses (though tuned), less formal verification tooling |
| C++ | ❌ Rejected | Memory safety risks, longer dev cycle |
| In-process (NestJS) | ❌ Rejected | Shares event loop, GC, harder to verify, scales poorly |

### Follow-up
- [ ] Proof-of-concept: Rust matching engine with gRPC (Week 1-2)
- [ ] Benchmark: Target < 1ms P99 matching latency
- [ ] Formal verification: Model core matching logic in TLA+

---

## ADR-002: Database — PostgreSQL with Row-Level Security

**Status:** Proposed  
**Date:** 2026-12-11  
**Owner:** Backend Lead / DevOps

### Context
Multi-tenant platform requiring:
- Strong data isolation between tenants
- ACID transactions for wallet/betting
- JSON flexibility for config, metadata
- Time-series data (odds, bets, transactions)
- Operational simplicity (single DB engine)

### Decision
**PostgreSQL 15+ with Row-Level Security (RLS) for tenant isolation.**

- Single database, shared schema, `tenant_id` on every table
- RLS policies enforce `tenant_id = current_setting('app.current_tenant')`
- Prisma middleware automatically sets tenant context
- Read replicas for query scaling
- TimescaleDB extension NOT used initially (plain PG partitions for time-series)

### Consequences
| Positive | Negative |
|----------|----------|
| Strong isolation at DB level (defense in depth) | RLS adds query planning overhead (~1-2%) |
| Single engine, mature tooling | Cross-tenant queries require `SET LOCAL` (admin only) |
| JSONB for flexible config/metadata | Partition maintenance for large tables |
| ACID for wallet/ledger | Connection pooling critical (PgBouncer) |
| Rich ecosystem, hiring ease | |

### Alternatives Considered
| Option | Verdict | Reason |
|--------|---------|--------|
| CockroachDB | ❌ Rejected | Overkill for single-region, higher latency, cost |
| MySQL + Vitess | ❌ Rejected | No native RLS, complex sharding |
| MongoDB | ❌ Rejected | No ACID for multi-document wallet ops, no RLS |
| Separate DB per tenant | ❌ Rejected | Operational nightmare (migrations, backups, connections) |

### Follow-up
- [ ] Implement RLS policies for all tenant tables
- [ ] Load test with 100 tenants, 10k users each
- [ ] Define partitioning strategy for `Bet`, `Transaction`, `AuditLog`

---

## ADR-003: Message Broker — Redis Streams (Phase 1), Kafka (Phase 2)

**Status:** Proposed  
**Date:** 2026-12-11  
**Owner:** Backend Lead / DevOps

### Context
Need async messaging for:
- Bet settlement jobs
- Odds ingestion from feeds
- Notifications (email, push, SMS)
- Audit log streaming
- Inter-service communication

### Decision
**Phase 1: Redis Streams. Phase 2: Migrate to Kafka if needed.**

- Redis Streams: Built into Redis, consumer groups, blocking reads, TTL
- Simpler ops: Single Redis cluster already needed for cache/sessions
- Sufficient for < 10k msg/sec, < 10 consumers
- Migration path: Same consumer group pattern, Kafka Connect for CDC

### Consequences
| Positive | Negative |
|----------|----------|
| Zero additional infrastructure | No built-in replay (offsets only) |
| Low latency, in-memory | Retention limited by memory |
| Consumer groups native | No schema registry |
| Simpler debugging | Partition rebalancing less flexible |

### Alternatives Considered
| Option | Verdict | Reason |
|--------|---------|--------|
| Kafka (Day 1) | ❌ Rejected | Operational complexity, ZooKeeper/KRaft, overkill for MVP |
| RabbitMQ | ❌ Rejected | Additional cluster, less suited for event streaming |
| NATS | ❌ Rejected | JetStream adds complexity, smaller ecosystem |
| PostgreSQL LISTEN/NOTIFY | ❌ Rejected | No persistence, no consumer groups, limited throughput |

### Follow-up
- [ ] Define stream naming convention: `tenant.{tenantId}.{domain}.{event}`
- [ ] Implement dead letter handling
- [ ] Benchmark: 50k msg/sec sustained

---

## ADR-004: Frontend Styling — UnoCSS

**Status:** Proposed  
**Date:** 2026-12-11  
**Owner:** Frontend Lead

### Context
White-label platform needs:
- Runtime theme switching per tenant
- Tiny bundle size (mobile critical)
- CSS variables for theming
- Utility-first for speed
- No runtime overhead

### Decision
**UnoCSS (attributify + preset-uno + preset-icons + transformer-variant-group)**

- On-demand atomic CSS: only used utilities in bundle
- CSS variable integration: `--color-primary`, `--space-4` etc.
- Preset-icons: 100k+ icons, tree-shaken
- Attributify mode: `<div bg="primary" p="4">` (optional)
- Vite plugin: zero-config, instant HMR

### Consequences
| Positive | Negative |
|----------|----------|
| ~3-5KB CSS (vs 50KB+ Tailwind) | Less community examples than Tailwind |
| Full CSS variable support | Attributify mode can conflict with Vue |
| No purge needed (on-demand) | Team may know Tailwind better |
| Icon sets built-in | |

### Alternatives Considered
| Option | Verdict | Reason |
|--------|---------|--------|
| Tailwind CSS | ❌ Rejected | Larger bundle, purge needed, JIT slower in CI |
| CSS Modules + CSS Variables | ❌ Rejected | Verbose, no utility system, slower dev |
| Styled Components / Emotion | ❌ Rejected | Runtime overhead, larger bundles |
| Plain CSS + PostCSS | ❌ Rejected | No design token system, manual maintenance |

### Follow-up
- [ ] Create design token preset for UnoCSS
- [ ] Document theme variable mapping
- [ ] Migration guide from Tailwind (if any team members)

---

## ADR-005: State Management — Pinia

**Status:** Proposed  
**Date:** 2026-12-11  
**Owner:** Frontend Lead

### Context
Vue 3 application needing:
- Type-safe stores
- SSR support (future)
- DevTools integration
- Modular stores per feature
- Composables compatibility

### Decision
**Pinia (official Vue store)**

- Lightweight (~1KB), type-safe by default
- Composition API native
- Multiple stores (no single state tree)
- Hot module replacement
- SSR-ready

### Consequences
| Positive | Negative |
|----------|----------|
| Official, maintained by Vue core team | Newer than Vuex (less legacy knowledge) |
| No mutations (simpler mental model) | |
| Store-to-store composition | |
| Testing utilities built-in | |

### Alternatives Considered
| Option | Verdict | Reason |
|--------|---------|--------|
| Vuex 4 | ❌ Rejected | Mutations boilerplate, single tree, less TypeScript-friendly |
| Zustand | ❌ Rejected | React-centric, less Vue integration |
| VueUse + refs | ❌ Rejected | No devtools, no structure for large app |

### Follow-up
- [ ] Define store pattern: `use{Feature}Store` per feature
- [ ] Shared stores: `useTenantStore`, `useAuthStore`, `useWalletStore`

---

## ADR-006: Real-Time Communication — Native WebSocket + uWebSockets.js

**Status:** Proposed  
**Date:** 2026-12-11  
**Owner:** Backend Lead

### Context
Real-time requirements:
- Odds updates (high frequency, ~10-50/sec per event)
- Bet placement confirmation
- Balance updates
- Order book depth (exchange)
- Notifications
- Presence (users in market)

### Decision
**Native WebSocket (ws library) + uWebSockets.js for high-performance server**

- `uWebSockets.js`: 10x faster than `ws`, native C++ core
- Redis Pub/Sub for horizontal scaling
- Custom binary protocol (Protocol Buffers) for odds stream
- Fallback: REST long-polling for restricted networks

### Consequences
| Positive | Negative |
|----------|----------|
| Lowest latency, highest throughput | No automatic reconnection (client handles) |
| Binary protocol: 50% smaller messages | No built-in rooms/namespaces (custom) |
| Direct control over backpressure | More boilerplate than Socket.io |
| No dependency on Node.js event loop | |

### Alternatives Considered
| Option | Verdict | Reason |
|--------|---------|--------|
| Socket.io | ❌ Rejected | HTTP long-polling fallback adds latency, larger client |
| Ably / Pusher | ❌ Rejected | Cost at scale, vendor lock-in, data egress |
| GraphQL Subscriptions | ❌ Rejected | Overhead, not needed for high-frequency streams |
| Server-Sent Events | ❌ Rejected | Unidirectional, no binary, connection limits |

### Follow-up
- [ ] Implement WebSocket gateway in NestJS with uWebSockets.js
- [ ] Define binary protocol (protobuf) for odds/bets
- [ ] Load test: 50k concurrent connections

---

## ADR-007: Authentication — Custom JWT + Keycloak (SSO)

**Status:** Proposed  
**Date:** 2026-12-11  
**Owner:** Backend Lead

### Context
Auth requirements:
- Multi-tenant (each tenant = separate user pool)
- Demo mode (anonymous, limited)
- 2FA (TOTP, SMS)
- Social login (Google, Apple)
- Admin impersonation
- SSO for operator staff (Keycloak)

### Decision
**Custom JWT for players + Keycloak for operator/admin SSO**

- Players: Short-lived access tokens (15min) + rotating refresh tokens (HttpOnly cookie)
- Demo mode: Separate token type, claims `{ demo: true, expires: timestamp }`
- Keycloak: Operator staff login, realm per tenant, SAML/OIDC for enterprise
- Token validation: JWKS rotation, audience = tenant API subdomain

### Consequences
| Positive | Negative |
|----------|----------|
| Full control over player auth flow | Custom implementation = more code to maintain |
| Keycloak handles enterprise SSO | Two auth systems to operate |
| Demo mode isolation | Token revocation requires Redis check |

### Alternatives Considered
| Option | Verdict | Reason |
|--------|---------|--------|
| Auth0 / Firebase Auth | ❌ Rejected | Cost at scale, less control, multi-tenant complexity |
| Keycloak only | ❌ Rejected | Heavy for player auth, custom flows difficult |
| SuperTokens | ❌ Rejected | Newer, smaller community |

### Follow-up
- [ ] Define token payload schema per type
- [ ] Implement refresh token rotation with reuse detection
- [ ] Keycloak realm setup automation per tenant

---

## ADR-008: KYC Provider — Configurable Adapter (Start with Veriff)

**Status:** Proposed  
**Date:** 2026-12-11  
**Owner:** Backend Eng

### Context
KYC requirements:
- Document verification (ID, passport, address)
- Liveness check
- AML screening (PEP, sanctions, adverse media)
- Configurable per jurisdiction
- Fallback providers

### Decision
**Adapter pattern with Veriff as primary, Onfido/Jumio as backup**

- `KycProvider` interface: `verify(DocumentInput): KycResult`
- Tenant config selects provider + config
- Webhook handlers normalized to internal `KycEvent`
- Manual review queue for edge cases

### Consequences
| Positive | Negative |
|----------|----------|
| Swap providers without code changes | Adapter maintenance per provider |
| Jurisdiction-specific provider selection | Webhook format differences |
| Negotiate pricing per provider | |

### Alternatives Considered
| Option | Verdict | Reason |
|--------|---------|--------|
| Single provider hardcoded | ❌ Rejected | Vendor lock-in, no fallback |
| Build own KYC | ❌ Rejected | Regulatory complexity, not core competency |

### Follow-up
- [ ] Define `KycProvider` interface
- [ ] Implement Veriff adapter
- [ ] Add Onfido adapter (Phase 2)

---

## ADR-009: Payment Gateway — Adapter Pattern (Multiple per Tenant)

**Status:** Proposed  
**Date:** 2026-12-11  
**Owner:** Backend Eng

### Context
Payment requirements:
- UPI, Cards, Wallets, Bank Transfer, Crypto
- Multiple gateways per tenant (redundancy)
- Jurisdiction-specific methods
- Automatic failover
- Reconciliation

### Decision
**Adapter pattern: `PaymentGateway` interface, tenant config enables multiple**

- Interface: `deposit()`, `withdraw()`, `refund()`, `webhook()`
- Tenant config: ordered list of gateways per method/currency
- Circuit breaker per gateway
- Automatic failover to next gateway
- Unified reconciliation job

### Consequences
| Positive | Negative |
|----------|----------|
| Zero-downtime gateway switching | Adapter per gateway |
| Jurisdiction optimization | Webhook normalization |
| Cost optimization (route to cheapest) | |

### Follow-up
- [ ] Define `PaymentGateway` interface
- [ ] Implement Razorpay, Cashfree adapters
- [ ] Circuit breaker + failover logic

---

## ADR-010: Sports Feed — Adapter Pattern (Betradar Primary, Sportradar Backup)

**Status:** Proposed  
**Date:** 2026-12-11  
**Owner:** Backend Eng

### Context
Sports data requirements:
- Pre-match & in-play odds
- Live scores, statistics
- Event metadata (participants, venue)
- Settlement data
- < 500ms latency

### Decision
**Adapter pattern with Kafka Connect source connectors**

- `SportsFeedAdapter`: `normalize(RawEvent): InternalEvent`
- Kafka Connect: Betradar connector → `raw-odds.{tenantId}`
- Normalizer worker → `normalized-odds.{tenantId}`
- Automatic failover: health check + lag monitoring

### Consequences
| Positive | Negative |
|----------|----------|
| Provider independence | Connector development/maintenance |
| Replay capability (Kafka) | Schema evolution management |
| Dual-feed redundancy | Cost: two feed contracts |

### Follow-up
- [ ] Define internal event schema (Protobuf)
- [ ] Build Betradar Kafka Connect connector
- [ ] Build normalizer worker

---

## Decision Status Summary

| ADR | Title | Status | Decision Date |
|-----|-------|--------|---------------|
| ADR-001 | Matching Engine Language | Proposed | 2026-12-11 |
| ADR-002 | Database (PostgreSQL + RLS) | Proposed | 2026-12-11 |
| ADR-003 | Message Broker (Redis Streams → Kafka) | Proposed | 2026-12-11 |
| ADR-004 | Frontend Styling (UnoCSS) | Proposed | 2026-12-11 |
| ADR-005 | State Management (Pinia) | Proposed | 2026-12-11 |
| ADR-006 | Real-Time (Native WS + uWebSockets.js) | Proposed | 2026-12-11 |
| ADR-007 | Authentication (Custom JWT + Keycloak) | Proposed | 2026-12-11 |
| ADR-008 | KYC Provider (Adapter + Veriff) | Proposed | 2026-12-11 |
| ADR-009 | Payment Gateway (Adapter Pattern) | Proposed | 2026-12-11 |
| ADR-010 | Sports Feed (Adapter + Betradar) | Proposed | 2026-12-11 |

---

## Next Steps

1. **Review each ADR** — Accept, reject, or request changes
2. **Assign owners** for accepted decisions
3. **Create follow-up tickets** for implementation tasks
4. **Schedule ADR review meeting** (bi-weekly)

---

*End of DECISION_LOG.md v1.0*