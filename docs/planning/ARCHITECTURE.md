# System Architecture — White-Label Betting Exchange

**Version:** 1.0
**Status:** Draft
**Related:** `PLAN.md`, `TENANT_CONFIG_SCHEMA.json`, `DATABASE_SCHEMA.prisma`

---

## 1. High-Level Architecture

```
┌─────────────────────────────────────────────────────────────────────────────────────┐
│                                    EXTERNAL TRAFFIC                                  │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐             │
│  │   Web App    │  │  Mobile App  │  │  Admin Panel │  │  API Clients │             │
│  │  (Vue 3 PWA) │  │ (React Native)│  │   (Vue 3)    │  │   (SDK/REST) │             │
│  └──────┬───────┘  └──────┬───────┘  └──────┬───────┘  └──────┬───────┘             │
└─────────┼─────────────────┼─────────────────┼─────────────────┼──────────────────────┘
          │                 │                 │                 │
          ▼                 ▼                 ▼                 ▼
┌─────────────────────────────────────────────────────────────────────────────────────┐
│                              API GATEWAY (Kong / Traefik)                            │
│  ┌─────────────────────────────────────────────────────────────────────────────┐    │
│  │  TLS Termination │ Rate Limiting │ Tenant Resolution │ Request Routing │ WAF  │    │
│  └─────────────────────────────────────────────────────────────────────────────┘    │
└─────────────────────────────────────┬───────────────────────────────────────────────┘
                                      │
          ┌───────────────────────────┼───────────────────────────┐
          ▼                           ▼                           ▼
┌─────────────────────┐   ┌─────────────────────┐   ┌─────────────────────┐
│   API CLUSTER       │   │  WEBSOCKET CLUSTER  │   │  MATCHING ENGINE    │
│   (NestJS × N)      │   │  (uWebSockets.js)   │   │  (Rust gRPC × N)    │
│  ┌───────────────┐  │   │  ┌───────────────┐  │   │  ┌───────────────┐  │
│  │ Auth Module   │  │   │  │ Odds Stream   │  │   │  │ Order Book    │  │
│  │ User Module   │  │   │  │ Bet Stream    │  │   │  │ Matching Logic│  │
│  │ Wallet Module │  │   │  │ Balance Stream│  │   │  │ Risk Checks   │  │
│  │ Sportsbook    │  │   │  │ Notifications │  │   │  │ Settlement    │  │
│  │ Casino Module │  │   │  │ Presence      │  │   │  │ gRPC Server   │  │
│  │ Bet Module    │  │   │  └───────────────┘  │   │  └───────────────┘  │
│  │ Compliance    │  │   └─────────────────────┘   └─────────────────────┘
│  │ Admin Module  │  │
│  │ Tenant Module │  │
│  └───────────────┘  │
└─────────────────────┘   ┌─────────────────────┐   ┌─────────────────────┐
                          │  WORKER CLUSTER     │   │  EVENT FEED INGEST  │
                          │  (BullMQ × N)       │   │  (Kafka Connect)    │
                          │  ┌───────────────┐  │   │  ┌───────────────┐  │
                          │  │ Settlement    │  │   │  │ Betradar      │  │
                          │  │ Odds Update   │  │   │  │ Sportradar    │  │
                          │  │ Risk Mgmt     │  │   │  │ Custom        │  │
                          │  │ Notifications │  │   │  └───────────────┘  │
                          │  │ Reports       │  │   └─────────────────────┘
                          │  │ KYC/AML       │  │
                          │  └───────────────┘  │
                          └─────────────────────┘
                                      │
          ┌───────────────────────────┼───────────────────────────┐
          ▼                           ▼                           ▼
┌─────────────────────┐   ┌─────────────────────┐   ┌─────────────────────┐
│  POSTGRESQL         │   │  REDIS CLUSTER      │   │  KAFKA / REDIS      │
│  (Primary + Reads)  │   │  (Cache, Sessions,  │   │  STREAMS            │
│  ┌───────────────┐  │   │   Pub/Sub, Streams) │   │  ┌───────────────┐  │
│  │ Tenants       │  │   │  ┌───────────────┐  │   │  │ Odds Events   │  │
│  │ Users         │  │   │  │ Sessions      │  │   │  │ Bet Events    │  │
│  │ Wallets       │  │   │  │ Rate Limits   │  │   │  │ Settlement    │  │
│  │ Events        │  │   │  │ Pub/Sub       │  │   │  │ Audit Log     │  │
│  │ Markets       │  │   │  │ Streams       │  │   │  │ Notifications │  │
│  │ Orders        │  │   │  └───────────────┘  │   │  └───────────────┘  │
│  │ Bets          │  │   └─────────────────────┘   └─────────────────────┘
│  │ Casino        │  │
│  │ Audit Log     │  │
│  └───────────────┘  │
└─────────────────────┘
```

---

## 2. Multi-Tenant Data Isolation Strategy

### 2.1 Database Level (Primary)
- **Shared schema, shared tables** — `tenant_id` column on every table
- **Row-Level Security (RLS)** policies enforced at PostgreSQL level
- **Unique constraints** include `tenant_id` (e.g., `UNIQUE(tenant_id, username)`)
- **Indexes** lead with `tenant_id` for query performance

```sql
-- Example RLS Policy
CREATE POLICY tenant_isolation ON bets
  USING (tenant_id = current_setting('app.current_tenant')::uuid);

-- Application sets tenant context per request
SET LOCAL app.current_tenant = 'operator_alpha';
```

### 2.2 Application Level
- **Tenant Guard** (NestJS) resolves tenant from host/subdomain → attaches to request
- **Prisma Middleware** automatically adds `tenant_id` to all queries
- **Repository Pattern** — all data access goes through tenant-scoped repositories

### 2.3 Cache Level (Redis)
- **Key prefixing**: `tenant:{tenantId}:user:{userId}:balance`
- **Separate Redis DBs** per tenant (optional, for strict isolation)
- **Pub/Sub channels**: `tenant:{tenantId}:odds`, `tenant:{tenantId}:bets`

### 2.4 Message Queue Level
- **Kafka topics**: `tenant.{tenantId}.odds`, `tenant.{tenantId}.settlement`
- **Consumer groups** per tenant for independent scaling

---

## 3. Core Domain Models

### 3.1 Tenant & Configuration
```
Tenant
├── id, slug, name, displayName
├── isActive, isSuspended
├── domains[] (primary, aliases, API, CDN)
├── config (JSON: theme, ui, features, sports, casino, wallet, compliance, i18n, integrations, seo, mobile)
└── createdAt, updatedAt
```

### 3.2 User & Auth
```
User
├── tenantId, username, email, phone
├── passwordHash, salt, status, role
├── kycStatus, kycData, referralCode, referredBy
├── lastLoginAt, lastLoginIp, loginAttempts, lockedUntil
└── Relations: wallets, bets, sessions, devices, bonuses, affiliate, responsibleGaming
```

### 3.3 Wallet & Ledger (Event-Sourced)
```
Wallet (Current State)
├── tenantId, userId, currency
├── balance, lockedBalance, exposure
├── version (optimistic locking)

LedgerEntry (Immutable Events)
├── walletId, transactionId
├── accountCode (e.g., "REVENUE:SPORTSBOOK:COMMISSION")
├── type (DEBIT/CREDIT), amount, balanceAfter
├── description, metadata

Transaction (Business Events)
├── tenantId, userId, walletId
├── type (DEPOSIT, WITHDRAWAL, BET_PLACED, BET_WON, BET_LOST, BONUS, COMMISSION...)
├── status, amount, fee, currency
├── referenceId, referenceType (bet, bonus, withdrawal)
```

### 3.4 Sports & Events
```
Sport → Event → Market → Selection
    │        │         │
    │        │         └── Odds, handicap, line, status
    │        └── startTime, status (SCHEDULED/LIVE/ENDED), scores, participants
    └── config (min/max stake, markets, commission)
```

### 3.5 Exchange Order Book
```
Order (User Intent)
├── tenantId, userId, marketId, selectionId
├── side (BACK/LAY), type (LIMIT/MARKET)
├── odds, stake, matchedStake, unmatchedStake, liability
├── status (PENDING/PARTIAL/MATCHED/CANCELLED/EXPIRED)
└── version (optimistic locking)

OrderMatch (Executed Trade)
├── makerOrderId, takerOrderId
├── odds, stake, commission
└── matchedAt
```

### 3.6 Bets (Settled Positions)
```
Bet
├── tenantId, userId, eventId, marketId, selectionId, orderId?
├── betType (SINGLE/MULTIPLE/SYSTEM/EXCHANGE_BACK/EXCHANGE_LAY)
├── side, stake, odds, potentialReturn, commission
├── status (PENDING/WON/LOST/VOIDED/HALF_WON/HALF_LOST/CASHED_OUT)
├── settledAt, settledOdds, actualReturn, profitLoss
├── cashOutValue, cashedOutAt
```

### 3.7 Casino
```
CasinoProvider → CasinoGame → CasinoSession
    │              │              │
    │              │              └── externalSessionId, launchUrl, balance, totalBet/Win
    │              └── externalId, category, RTP, volatility, min/max bet
    └── apiKey, apiSecret, baseUrl, config
```

---

## 4. API Contracts (REST + WebSocket)

### 4.1 REST Endpoints (Tenant-Scoped)

| Module | Endpoints |
|--------|-----------|
| **Auth** | `POST /auth/login`, `POST /auth/register`, `POST /auth/refresh`, `POST /auth/demo`, `POST /auth/forgot-password`, `POST /auth/reset-password`, `POST /auth/2fa/enable`, `POST /auth/2fa/verify` |
| **User** | `GET /user/profile`, `PATCH /user/profile`, `GET /user/sessions`, `DELETE /user/sessions/:id`, `POST /user/kyc`, `GET /user/kyc/status` |
| **Wallet** | `GET /wallet/balance`, `GET /wallet/transactions`, `POST /wallet/deposit/initiate`, `POST /wallet/withdraw/request`, `GET /wallet/statement` |
| **Sportsbook** | `GET /sports`, `GET /sports/:sportId/events`, `GET /events/:eventId`, `GET /events/:eventId/markets`, `GET /markets/:marketId/selections` |
| **Exchange** | `GET /exchange/:eventId/orderbook`, `POST /exchange/orders`, `PATCH /exchange/orders/:id/cancel`, `GET /exchange/orders/my` |
| **Betting** | `POST /bets/validate`, `POST /bets/place`, `GET /bets/history`, `GET /bets/:id`, `POST /bets/:id/cashout`, `GET /bets/pnl` |
| **Casino** | `GET /casino/providers`, `GET /casino/games`, `GET /casino/games/:id/launch`, `POST /casino/session/callback`, `GET /casino/sessions` |
| **Responsible Gaming** | `GET /rg/limits`, `PATCH /rg/limits`, `POST /rg/self-exclude`, `POST /rg/cool-off`, `GET /rg/status` |
| **Referral** | `GET /referral/code`, `GET /referral/stats`, `GET /referral/referrals` |
| **Admin** | `GET /admin/tenants`, `POST /admin/tenants`, `PATCH /admin/tenants/:id`, `GET /admin/users`, `GET /admin/bets`, `GET /admin/finance`, `GET /admin/compliance` |

### 4.2 WebSocket Events

**Client → Server:**
```typescript
// Subscribe to real-time updates
{ type: 'SUBSCRIBE', channels: ['odds:event:123', 'bets:user:456', 'balance:user:456'] }
{ type: 'UNSUBSCRIBE', channels: ['odds:event:123'] }
{ type: 'PLACE_BET', payload: { ... } }
{ type: 'CANCEL_ORDER', payload: { orderId: '...' } }
```

**Server → Client:**
```typescript
// Odds update (throttled ~500ms)
{ type: 'ODDS_UPDATE', channel: 'odds:event:123', payload: { selectionId: '...', odds: 2.50, change: 'UP' } }

// Bet placement confirmation
{ type: 'BET_PLACED', payload: { betId: '...', status: 'PENDING', ... } }

// Bet settlement
{ type: 'BET_SETTLED', payload: { betId: '...', status: 'WON', actualReturn: 250.00, profitLoss: 150.00 } }

// Balance change
{ type: 'BALANCE_UPDATE', payload: { currency: 'INR', balance: 10000.00, locked: 500.00 } }

// Order book update (exchange)
{ type: 'ORDERBOOK_UPDATE', payload: { marketId: '...', bids: [...], asks: [...], trades: [...] } }

// Notification
{ type: 'NOTIFICATION', payload: { id: '...', title: '...', body: '...', actionUrl: '...' } }

// Presence (other users in same market)
{ type: 'PRESENCE_JOIN', payload: { userId: '...', marketId: '...' } }
{ type: 'PRESENCE_LEAVE', payload: { userId: '...', marketId: '...' } }
```

### 4.3 gRPC (Matching Engine ↔ API)

```protobuf
// packages/matching-engine/proto/matching.proto
syntax = "proto3";

package matching;

service MatchingEngine {
  // Submit order, returns order ID + initial matches
  rpc SubmitOrder(SubmitOrderRequest) returns (SubmitOrderResponse);
  
  // Cancel order by ID
  rpc CancelOrder(CancelOrderRequest) returns (CancelOrderResponse);
  
  // Get order book snapshot (depth N)
  rpc GetOrderBook(GetOrderBookRequest) returns (OrderBookSnapshot);
  
  // Stream order book updates
  rpc StreamOrderBook(StreamOrderBookRequest) returns (stream OrderBookUpdate);
  
  // Get user's open orders
  rpc GetUserOrders(GetUserOrdersRequest) returns (UserOrdersResponse);
}

message SubmitOrderRequest {
  string tenant_id = 1;
  string user_id = 2;
  string market_id = 3;
  string selection_id = 4;
  OrderSide side = 5;
  OrderType type = 6;
  string odds = 7;        // Decimal as string
  string stake = 8;       // Decimal as string
  int64 expires_at = 9;   // Unix millis
}

message SubmitOrderResponse {
  string order_id = 1;
  OrderStatus status = 2;
  repeated OrderMatch matches = 3;
  string unmatched_stake = 4;
  string liability = 5;
}

message OrderBookSnapshot {
  string market_id = 1;
  repeated PriceLevel bids = 2;
  repeated PriceLevel asks = 3;
  int64 sequence = 4;
  int64 timestamp = 5;
}

message PriceLevel {
  string odds = 1;
  string total_stake = 2;
  int32 order_count = 3;
}
```

---

## 5. Data Flows

### 5.1 Bet Placement (Sportsbook)
```
User → WebSocket/API: POST /bets/place
    │
    ▼
API: Validate bet (stake limits, odds validity, market status, user balance)
    │
    ▼
API: Reserve funds (Wallet: DEBIT lockedBalance, CREDIT exposure)
    │
    ▼
IF Exchange Bet:
    │   API → gRPC: SubmitOrder to Matching Engine
    │   Matching Engine: Match against order book
    │   Matching Engine → API: OrderMatch[] + OrderStatus
    │   API: Create Bet records (PENDING)
    │   API → WebSocket: BET_PLACED + ORDERBOOK_UPDATE
ELSE Sportsbook Bet:
    API: Create Bet record (PENDING)
    API → WebSocket: BET_PLACED
    │
    ▼
API → Kafka: BetPlacedEvent (for settlement worker)
    │
    ▼
WebSocket: BALANCE_UPDATE (lockedBalance changed)
```

### 5.2 Event Settlement
```
External Feed / Manual → API: POST /admin/events/:id/settle
    │
    ▼
API: Validate (event ended, market closed, selections have results)
    │
    ▼
API → Kafka: SettlementJob { eventId, marketResults[] }
    │
    ▼
Worker (Settlement): Consume job
    │
    ├─► For each Bet on settled markets:
    │     Calculate result (WON/LOST/VOIDED/HALF_WON/HALF_LOST)
    │     Compute actualReturn, profitLoss
    │
    ├─► Wallet: Release lockedBalance, Credit/Debit actualReturn
    │         (LedgerEntry: DEBIT exposure, CREDIT balance OR DEBIT balance)
    │
    ├─► Bet: Update status, settledAt, settledOdds, actualReturn, profitLoss
    │
    ├─► Kafka: BetSettledEvent { betId, status, profitLoss, ... }
    │
    └─► WebSocket: BET_SETTLED + BALANCE_UPDATE (per user)
```

### 5.3 Real-Time Odds Ingestion
```
Feed Provider (Betradar/Sportradar) → Kafka Connect → Kafka: raw-odds.{tenantId}
    │
    ▼
Worker (Odds Normalizer): Consume raw, normalize to internal schema
    │
    ▼
Worker → Redis Pub/Sub: tenant:{tenantId}:odds:{eventId}
    │
    ├─► WebSocket Server: Broadcast to subscribed clients
    │
    ├─► Matching Engine (if exchange market): Update internal odds reference
    │
    └─► Kafka: normalized-odds.{tenantId} (for audit, analytics)
```

### 5.4 Casino Game Launch
```
User → Web: GET /casino/games/:id/launch
    │
    ▼
API: Validate game enabled for tenant, user has balance
    │
    ▼
API → Provider SDK: Create session (auth token, currency, return URLs)
    │
    ▼
Provider → API: Launch URL + Session ID
    │
    ▼
API → DB: Create CasinoSession (ACTIVE, externalSessionId)
    │
    ▼
Web: Redirect to launch URL (iframe or new tab)
    │
    ▼
[User plays game...]
    │
    ▼
Provider → API: Callback (session end, win/loss, balance)
    │
    ▼
API: Update CasinoSession (ENDED, totalBet, totalWin)
    │
    ▼
API: Wallet: Credit/Debut based on result (LedgerEntry)
    │
    ▼
API → WebSocket: BALANCE_UPDATE + NOTIFICATION
```

---

## 6. Infrastructure Architecture

### 6.1 Kubernetes Deployment (Per Tenant Namespace)

```yaml
# infrastructure/kubernetes/tenants/operator-alpha/kustomization.yaml
apiVersion: kustomize.config.k8s/v1beta1
kind: Kustomization

namespace: operator-alpha

resources:
  - ../../base/namespace.yaml
  - deployment-api.yaml
  - deployment-websocket.yaml
  - deployment-matching-engine.yaml
  - deployment-worker.yaml
  - deployment-web.yaml
  - deployment-admin.yaml
  - ingress.yaml
  - configmap.yaml
  - secret.yaml
  - servicemonitor.yaml

configMapGenerator:
  - name: tenant-config
    files:
      - config.json=../../../../packages/config/tenants/operator_alpha/config.json
      - theme.css=../../../../packages/config/tenants/operator_alpha/theme.css

secretGenerator:
  - name: tenant-secrets
    envs:
      - ../../../../packages/config/tenants/operator_alpha/.env.secrets

patches:
  - target:
      kind: Deployment
      name: api
    patch: |-
      - op: add
        path: /spec/template/spec/containers/0/env/-
        value:
          name: TENANT_ID
          value: "operator_alpha"
```

### 6.2 Shared Services (Cluster-Level)

| Service | Deployment | Scaling |
|---------|------------|---------|
| PostgreSQL | Cloud SQL / RDS / Self-managed (Patroni) | Read replicas per region |
| Redis Cluster | Redis Enterprise / ElastiCache / Self-managed | Sharded, 3+ masters |
| Kafka | Confluent Cloud / Strimzi / Self-managed | 3+ brokers, topic per tenant |
| Matching Engine | Dedicated node pool (Rust, low latency) | HPA: CPU < 50%, latency P99 < 10ms |
| API Gateway | Kong / Traefik (DaemonSet or Deployment) | HPA: RPS, latency |
| Object Storage | S3 / GCS / MinIO | Multi-region replication |
| Monitoring | Prometheus + Grafana + Alertmanager | Centralized, tenant labels |

### 6.3 Network Policies

```yaml
# Tenant namespace network policy
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: tenant-isolation
  namespace: operator-alpha
spec:
  podSelector: {}
  policyTypes:
    - Ingress
    - Egress
  ingress:
    - from:
        - namespaceSelector:
            matchLabels:
              name: ingress-nginx
        - podSelector:
            matchLabels:
              app: api-gateway
      ports:
        - protocol: TCP
          port: 3000
  egress:
    - to:
        - namespaceSelector:
            matchLabels:
              name: shared-services
      ports:
        - protocol: TCP
          port: 5432   # PostgreSQL
        - protocol: TCP
          port: 6379   # Redis
        - protocol: TCP
          port: 9092   # Kafka
        - protocol: TCP
          port: 50051  # Matching Engine gRPC
    - to: []  # DNS, external APIs
      ports:
        - protocol: UDP
          port: 53
```

---

## 7. Security Architecture

### 7.1 Authentication & Authorization
```
┌─────────────┐     ┌─────────────┐     ┌─────────────┐
│   Client    │────►│ API Gateway │────►│   API       │
│  (JWT/SSO)  │     │  (Validate, │     │  (Guards:   │
└─────────────┘     │  Tenant ID) │     │   Auth,     │
                    └─────────────┘     │   Role,     │
                                        │   Tenant)   │
                                        └─────────────┘
```

- **Access Tokens**: Short-lived (15min), RS256, JWKS rotation
- **Refresh Tokens**: HttpOnly cookie, rotating, revocable
- **Demo Mode**: Separate token type, limited scope, auto-expire
- **Impersonation**: Admin-only, audit-logged, time-boxed

### 7.2 Data Protection
- **Encryption at Rest**: AES-256 (database, Redis, S3)
- **Encryption in Transit**: TLS 1.3 everywhere
- **PII Handling**: Field-level encryption for KYC data, tokenization
- **Secrets**: HashiCorp Vault / AWS Secrets Manager / Kubernetes Secrets (sealed)

### 7.3 Rate Limiting & DDoS
| Layer | Limits |
|-------|--------|
| API Gateway | 1000 req/min per IP, 5000 req/min per user |
| Auth Endpoints | 10 req/min per IP (login, register, forgot) |
| Bet Placement | 30 req/min per user |
| WebSocket | 100 msg/sec per connection |
| Matching Engine | 10000 orders/sec per tenant |

### 7.4 Audit & Compliance
- **Immutable Audit Log**: Every state change → `AuditLog` table + Kafka
- **Data Retention**: Configurable per jurisdiction (default 7 years)
- **Right to Erasure**: Soft delete + anonymization pipeline
- **Regulatory Reports**: Automated generation (UKGC, MGA, Curacao, Indian states)

---

## 8. Observability

### 8.1 Metrics (Prometheus)
| Category | Key Metrics |
|----------|-------------|
| **API** | `http_requests_total`, `http_request_duration_seconds`, `http_request_size_bytes` |
| **WebSocket** | `ws_connections_active`, `ws_messages_total`, `ws_message_latency` |
| **Matching Engine** | `orders_submitted_total`, `orders_matched_total`, `matching_latency_seconds`, `orderbook_depth` |
| **Wallet** | `wallet_balance`, `wallet_locked_balance`, `transactions_total`, `transaction_latency` |
| **Settlement** | `bets_settled_total`, `settlement_duration_seconds`, `settlement_errors_total` |
| **Business** | `ggr_total`, `ngr_total`, `active_users`, `bets_per_user`, `avg_stake` |

### 8.2 Distributed Tracing (Jaeger/Tempo)
- **Trace Context**: W3C TraceContext headers across all services
- **Key Spans**: Bet placement, Order matching, Settlement, Casino launch, Wallet transaction
- **Sampling**: 100% for errors, 10% for success, 100% for compliance-critical paths

### 8.3 Logging (Structured JSON)
```json
{
  "timestamp": "2026-12-11T10:30:00.123Z",
  "level": "INFO",
  "service": "api",
  "tenantId": "operator_alpha",
  "userId": "user_123",
  "traceId": "abc123",
  "spanId": "def456",
  "action": "bet.place",
  "entityType": "bet",
  "entityId": "bet_789",
  "metadata": { "stake": 100, "odds": 2.5, "marketId": "mkt_456" },
  "durationMs": 45
}
```

### 8.4 Alerting Rules (Critical)
| Alert | Condition | Severity | Runbook |
|-------|-----------|----------|---------|
| `APIHighErrorRate` | `rate(http_requests_total{status=~"5.."}[5m]) > 0.05` | Critical | `runbooks/api-errors.md` |
| `MatchingEngineLatency` | `histogram_quantile(0.99, matching_latency_seconds) > 0.1` | Critical | `runbooks/matching-latency.md` |
| `SettlementLag` | `time() - max(bet_settled_timestamp) > 300` | Critical | `runbooks/settlement-lag.md` |
| `WalletBalanceNegative` | `wallet_balance < 0` | Critical | `runbooks/negative-balance.md` |
| `TenantInactive` | `no active users for 1h` | Warning | `runbooks/tenant-inactive.md` |

---

## 9. Disaster Recovery

| Component | RPO | RTO | Strategy |
|-----------|-----|-----|----------|
| PostgreSQL | < 1s | < 15min | Synchronous replica + PITR (Point-in-Time Recovery) |
| Redis | < 1min | < 5min | AOF + RDB snapshots, cross-region replica |
| Kafka | 0 | < 10min | ISR (In-Sync Replicas), multi-AZ |
| Matching Engine | 0 | < 5min | Stateless, redeploy from image, replay from Kafka |
| Object Storage | 0 | < 5min | Cross-region replication (CRR) |
| Config/Secrets | 0 | < 5min | Vault/GitOps, sealed secrets |

---

## 10. Related Documents

| Document | Purpose |
|----------|---------|
| `PLAN.md` | Implementation phases, timeline, team |
| `TENANT_CONFIG_SCHEMA.json` | Tenant configuration validation |
| `DATABASE_SCHEMA.prisma` | Complete Prisma schema |
| `API_CONTRACTS.yaml` | OpenAPI 3.1 specification |
| `DECISION_LOG.md` | Architecture Decision Records (ADRs) |
| `RISK_REGISTER.md` | Risk assessment and mitigation |

---

*End of ARCHITECTURE.md v1.0*