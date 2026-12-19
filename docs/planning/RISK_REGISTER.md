# Risk Register — White-Label Betting Exchange

**Version:** 1.0
**Status:** Draft
**Last Updated:** 2026-12-11
**Review Cadence:** Weekly during active development, Monthly post-launch

---

## Risk Scoring Matrix

| Probability | Impact: Critical (5) | Impact: High (4) | Impact: Medium (3) | Impact: Low (2) | Impact: Negligible (1) |
|-------------|---------------------|------------------|-------------------|-----------------|------------------------|
| **Almost Certain (5)** | 25 | 20 | 15 | 10 | 5 |
| **Likely (4)** | 20 | 16 | 12 | 8 | 4 |
| **Possible (3)** | 15 | 12 | 9 | 6 | 3 |
| **Unlikely (2)** | 10 | 8 | 6 | 4 | 2 |
| **Rare (1)** | 5 | 4 | 3 | 2 | 1 |

**Risk Rating:**
- **Critical (20-25)**: Immediate action required, executive escalation
- **High (12-16)**: Priority mitigation, weekly tracking
- **Medium (6-10)**: Planned mitigation, bi-weekly tracking
- **Low (1-5)**: Monitor, quarterly review

---

## Risk Register

| ID | Risk Title | Category | Probability | Impact | Score | Rating | Owner | Status | Mitigation Strategy | Residual Risk | Last Review |
|----|------------|----------|-------------|--------|-------|--------|-------|--------|---------------------|---------------|-------------|
| R-001 | Matching engine incorrect settlement | Technical | Likely (4) | Critical (5) | 20 | **Critical** | Backend Lead | 🔴 Open | • Formal verification of matching logic (TLA+/Alloy)<br>• Property-based testing (thousands of random scenarios)<br>• Chaos testing (network partitions, clock drift)<br>• Independent audit before launch<br>• Real-time settlement reconciliation job | Medium (9) | 2026-12-11 |
| R-002 | Multi-tenant data leakage | Security | Possible (3) | Critical (5) | 15 | **High** | Backend Lead | 🔴 Open | • PostgreSQL Row-Level Security (RLS) on ALL tenant tables<br>• Prisma middleware enforces tenant_id<br>• Integration tests: cross-tenant query attempts must fail<br>• Annual penetration test including tenant isolation<br>• Audit log immutability (append-only, WORM storage) | Low (4) | 2026-12-11 |
| R-003 | Real-time odds latency > 500ms | Technical | Likely (4) | High (4) | 16 | **High** | Backend Eng | 🔴 Open | • WebSocket + Redis Pub/Sub (not polling)<br>• Edge caching for odds snapshots<br>• Matching engine co-located with Redis<br>• Latency SLA: P50 < 50ms, P99 < 200ms<br>• Synthetic monitoring every 10s | Medium (9) | 2026-12-11 |
| R-004 | Casino provider integration delays | Vendor | Likely (4) | High (4) | 16 | **High** | Backend Eng | 🔴 Open | • Sandbox environments for all providers<br>• Contract tests (Pact) per provider<br>• Abstract provider interface — swap without code changes<br>• Minimum 3 providers at launch (redundancy)<br>• Fallback: static game catalog if API down | Medium (9) | 2026-12-11 |
| R-005 | Regulatory non-compliance (new jurisdiction) | Compliance | Possible (3) | Critical (5) | 15 | **High** | Product/Compliance | 🔴 Open | • Configurable compliance engine (rules per jurisdiction)<br>• Legal review per market before onboarding<br>• Automated regulatory report generation<br>• Compliance checklist in tenant onboarding<br>• Quarterly regulatory change monitoring | Medium (9) | 2026-12-11 |
| R-006 | Mobile app store rejection (gambling policy) | Distribution | Likely (4) | Critical (5) | 20 | **Critical** | Mobile Eng | 🔴 Open | • PWA-first strategy (installable, no store needed)<br>• Progressive enhancement: native features only when available<br>• Alternative distribution: direct APK, TestFlight, enterprise<br>• Pre-submission review with Apple/Google gambling team<br>• Geo-fencing: block app store in restricted regions | Medium (9) | 2026-12-11 |
| R-007 | Payment gateway failures / frozen funds | Financial | Possible (3) | Critical (5) | 15 | **High** | Backend Eng | 🔴 Open | • Multiple payment gateways per tenant (min 2)<br>• Circuit breaker pattern for gateway calls<br>• Automatic failover to backup gateway<br>• Reconciliation job every 15 min<br>• Escrow account monitoring | Medium (9) | 2026-12-11 |
| R-008 | KYC/AML false negatives (fraudulent users) | Compliance | Possible (3) | High (4) | 12 | **High** | Backend Eng | 🟡 In Progress | • Configurable rules engine (velocity, device, geography)<br>• Integration with Jumio/Onfido/Veriff<br>• Manual review queue for edge cases<br>• ML-based anomaly detection (Phase 2)<br>• SAR (Suspicious Activity Report) automation | Medium (6) | 2026-12-11 |
| R-009 | Database connection exhaustion under load | Infrastructure | Possible (3) | High (4) | 12 | **High** | DevOps | 🔴 Open | • PgBouncer connection pooling<br>• Read replicas for query distribution<br>• Query optimization (indexes, materialized views)<br>• Circuit breaker on DB errors<br>• Load testing with 2x expected peak | Low (4) | 2026-12-11 |
| R-010 | Redis cache stampede on odds updates | Technical | Possible (3) | High (4) | 12 | **High** | Backend Eng | 🔴 Open | • Redis Pub/Sub (not cache-invalidate-repopulate)<br>• Probabilistic early expiration<br>• Local in-memory cache (100ms TTL) in API<br>• Odds updates push, not pull | Low (4) | 2026-12-11 |
| R-011 | WebSocket connection storm (reconnect loops) | Technical | Likely (4) | High (4) | 16 | **High** | Backend Eng | 🔴 Open | • Exponential backoff + jitter on client<br>• Connection limit per IP/user at gateway<br>• Health check endpoint for load balancer<br>• Graceful degradation: REST polling fallback | Medium (9) | 2026-12-11 |
| R-012 | Bonus/wagering calculation errors | Financial | Possible (3) | High (4) | 12 | **High** | Backend Eng | 🔴 Open | • Immutable bonus ledger (event-sourced)<br>• Property-based tests for wagering math<br>• Independent reconciliation job<br>• Real-time bonus liability tracking | Low (4) | 2026-12-11 |
| R-013 | Third-party sports feed downtime | Vendor | Likely (4) | High (4) | 16 | **High** | Backend Eng | 🟡 In Progress | • Dual feed providers (primary + backup)<br>• Automatic failover with < 30s detection<br>• Cached odds served during outage (stale < 5min)<br>• Manual odds entry capability for critical events | Medium (9) | 2026-12-11 |
| R-014 | DDoS attack on API / WebSocket | Security | Possible (3) | Critical (5) | 15 | **High** | DevOps | 🔴 Open | • Cloudflare / AWS Shield Advanced<br>• Rate limiting at gateway (per IP, per user, per tenant)<br>• WebSocket connection limits<br>• Auto-scaling with pre-warmed capacity<br>• Runbook for DDoS response | Medium (9) | 2026-12-11 |
| R-015 | Secrets leakage (API keys, DB passwords) | Security | Unlikely (2) | Critical (5) | 10 | **Medium** | DevOps | 🟢 Mitigated | • HashiCorp Vault / AWS Secrets Manager<br>• No secrets in code, config, or Docker images<br>• Automatic rotation (90 days)<br>• Git secret scanning (GitLeaks, TruffleHog)<br>• Short-lived dynamic credentials | Low (2) | 2026-12-11 |
| R-016 | Insufficient logging for audit/compliance | Compliance | Possible (3) | High (4) | 12 | **High** | Backend Lead | 🔴 Open | • Structured JSON logging (mandatory fields)<br>• Immutable audit log table + Kafka<br>• Log retention: 7 years (configurable)<br>• Automated log completeness checks<br>• Integration with SIEM | Low (4) | 2026-12-11 |
| R-017 | Schema migration failure / downtime | Operations | Possible (3) | High (4) | 12 | **High** | DevOps | 🔴 Open | • Backward-compatible migrations only<br>• Blue-green deployment for DB changes<br>• Migration rehearsal on staging (prod copy)<br>• Rollback plan for every migration<br>• Zero-downtime migration patterns (expand/contract) | Low (4) | 2026-12-11 |
| R-018 | Tenant onboarding takes > 2 weeks | Business | Likely (4) | Medium (3) | 12 | **High** | Product | 🔴 Open | • Self-serve tenant portal (Phase 4)<br>• Automated DNS/SSL provisioning<br>• Config templates per jurisdiction<br>• Onboarding checklist + runbook<br>• Dedicated onboarding engineer for first 5 tenants | Medium (6) | 2026-12-11 |
| R-019 | Key person dependency (matching engine) | People | Possible (3) | High (4) | 12 | **High** | Tech Lead | 🔴 Open | • Pair programming on critical components<br>• Comprehensive documentation (ADRs, code comments)<br>• Knowledge sharing sessions (weekly)<br>• Cross-training: 2 engineers understand matching engine | Medium (6) | 2026-12-11 |
| R-020 | Scope creep / timeline slip | Project | Likely (4) | High (4) | 16 | **High** | PM | 🔴 Open | • Fixed sprint scope (no mid-sprint additions)<br>• Phase gates with go/no-go criteria<br>• Monthly steering committee review<br>• Buffer: 20% capacity reserved for unknowns<br>• Clear MVP definition, defer nice-to-haves | Medium (9) | 2026-12-11 |
| R-021 | Insufficient load testing before launch | Quality | Possible (3) | High (4) | 12 | **High** | QA | 🔴 Open | • k6 scripts for all critical paths<br>• Soak test: 48h at 1.5x expected peak<br>• Spike test: 3x peak for 10min<br>• Chaos engineering: kill pods, network latency<br>• Performance benchmarks in CI | Medium (6) | 2026-12-11 |
| R-022 | Responsible gaming tools ineffective | Compliance | Unlikely (2) | Critical (5) | 10 | **Medium** | Product | 🟡 In Progress | • Independent audit of RG tools<br>• Real-time limit enforcement (not batch)<br>• Self-exclusion: immediate, irreversible<br>• Reality check: configurable, non-dismissible<br>• Staff training on RG escalation | Low (4) | 2026-12-11 |
| R-023 | RNG certification failure (casino/virtual) | Compliance | Unlikely (2) | Critical (5) | 10 | **Medium** | Backend Eng | 🟡 In Progress | • Use certified providers only (eCOGRA, iTech Labs)<br>• Virtual sports: provably fair RNG (commit-reveal)<br>• Pre-certification testing in sandbox<br>• Documentation package for regulators | Low (2) | 2026-12-11 |
| R-024 | Cost overrun (infrastructure, licenses) | Financial | Likely (4) | Medium (3) | 12 | **High** | DevOps | 🔴 Open | • Monthly cost review with alerts at 80% budget<br>• Reserved instances for baseline capacity<br>• Spot instances for workers<br>• Multi-cloud pricing negotiation<br>• Cost attribution per tenant | Medium (6) | 2026-12-11 |

---

## Risk Trend (Last 4 Weeks)

| Risk ID | Week 1 | Week 2 | Week 3 | Week 4 | Trend |
|---------|--------|--------|--------|--------|-------|
| R-001 | 🔴 20 | 🔴 20 | 🔴 20 | 🔴 20 | ➡️ Stable |
| R-002 | 🔴 15 | 🔴 15 | 🟠 12 | 🟠 12 | 🟢 Improving |
| R-003 | 🔴 16 | 🔴 16 | 🔴 16 | 🔴 16 | ➡️ Stable |
| R-004 | 🔴 16 | 🔴 16 | 🔴 16 | 🔴 16 | ➡️ Stable |
| R-005 | 🔴 15 | 🔴 15 | 🔴 15 | 🔴 15 | ➡️ Stable |
| R-006 | 🔴 20 | 🔴 20 | 🔴 20 | 🔴 20 | ➡️ Stable |
| R-020 | 🔴 16 | 🔴 16 | 🟠 12 | 🟠 12 | 🟢 Improving |

---

## Escalation Path

| Rating | Escalation To | Response Time | Communication |
|--------|---------------|---------------|---------------|
| **Critical** | CTO / VP Engineering | < 1 hour | Phone + Slack + Email |
| **High** | Engineering Manager | < 4 hours | Slack + Email |
| **Medium** | Team Lead | < 24 hours | Slack |
| **Low** | Assigned Owner | < 1 week | Email |

---

## Risk Review Meetings

| Meeting | Frequency | Attendees | Duration |
|---------|-----------|-----------|----------|
| Sprint Risk Review | Weekly (Sprint Planning) | Team Leads, PM | 30 min |
| Architecture Risk Review | Bi-weekly | Tech Lead, Architects | 60 min |
| Executive Risk Review | Monthly | CTO, VPs, Compliance | 60 min |
| Post-Incident Review | Ad-hoc | Involved teams | 60-90 min |

---

*End of RISK_REGISTER.md v1.0*