# MaskLine — Call Masking SaaS: Build Spec for the Coding Agent

> You are building a production-grade, multi-tenant call-masking SaaS. Read this whole file before writing code. Follow the stack, structure, rules and milestones exactly. When something is unspecified, choose the simplest secure option and note it in `docs/DECISIONS.md`.

---

## 1. Product in one paragraph

Businesses (taxi, delivery, home-services, real-estate, healthcare apps) call our API to create a **masked session** between two people (for example a rider and a driver). We return a **virtual number** (Exotel ExoPhone). Each party dials that number; our **call router** tells Exotel who to connect, so neither party ever sees the other's real number. We log every call, store recordings (optional), send signed webhooks, and bill each tenant from a **prepaid wallet**.

"MaskLine" is a working name. Keep it in config (`APP_NAME`) so it can be changed.

---

## 2. Tech stack (fixed — do not substitute)

| Layer | Choice |
| --- | --- |
| Backend language | Python 3.12 |
| API framework | FastAPI (async), Pydantic v2 |
| ORM | SQLAlchemy 2.x (async, `asyncpg` driver) |
| Migrations | Alembic |
| Database | PostgreSQL 16 — multi-tenant, shared schema, `tenant_id` on every tenant table + Row-Level Security |
| Cache / routing map / queue broker | Redis 7 |
| Background jobs | ARQ (async Redis queue) |
| Frontend | React 18 + TypeScript + Vite, React Router, TanStack Query, Tailwind CSS, shadcn/ui |
| Auth (dashboard) | Email + password (argon2), JWT access (15 min) + refresh (7 days, httpOnly cookie), optional TOTP 2FA |
| Auth (public API) | Bearer API keys `sk_test_…` / `sk_live_…`, stored hashed (SHA-256 + pepper) |
| Telephony | Exotel (Mumbai cluster `api.in.exotel.com`) behind a provider-adapter interface |
| Payments | Razorpay (wallet top-ups) |
| Object storage | S3-compatible (AWS S3 ap-south-1) |
| Testing | pytest, pytest-asyncio, httpx, against local Postgres + Redis; Vitest + Testing Library for frontend |
| Lint / format | ruff, mypy (strict on `app/`), ESLint, Prettier |
| Local dev | No Docker. Native Postgres 16 + Redis 7; run api, worker, web directly (see `docs/RUNBOOK.md`) |
| Observability | structlog JSON logs, OpenTelemetry traces, Prometheus `/metrics`, Sentry |

---

## 3. Repository layout

```
maskline/
├── backend/
│   ├── app/
│   │   ├── main.py                 # FastAPI app factory
│   │   ├── core/                   # config, security, logging, errors, deps
│   │   ├── db/                     # engine, session, base, tenant context, RLS helpers
│   │   ├── models/                 # SQLAlchemy models
│   │   ├── schemas/                # Pydantic request/response models
│   │   ├── api/
│   │   │   ├── public/v1/          # customer-facing API (API-key auth)
│   │   │   ├── dashboard/          # dashboard API (JWT auth)
│   │   │   ├── admin/              # internal super-admin API
│   │   │   └── provider/           # Exotel callbacks + router (secret-path auth)
│   │   ├── services/               # business logic (sessions, pool, billing, webhooks…)
│   │   ├── providers/
│   │   │   ├── base.py             # VoiceProvider protocol
│   │   │   ├── exotel.py           # Exotel adapter
│   │   │   └── fake.py             # in-memory provider for tests + sandbox
│   │   ├── workers/                # ARQ tasks
│   │   └── utils/
│   ├── alembic/ + alembic.ini
│   ├── tests/ (unit/, integration/, e2e/)
│   ├── run.py                      # dev server (uvicorn --reload)
│   └── requirements.txt            # single pinned list (app + dev tools)
├── frontend/
│   ├── src/ (pages/, components/, api/, hooks/, lib/, routes.tsx)
│   └── package.json, vite.config.ts
├── docs/ (DECISIONS.md, API.md, RUNBOOK.md)
└── .env.example
```

---

## 4. Multi-tenancy (build this FIRST, before any feature)

**Model:** shared database, shared schema. Every tenant-owned table has `tenant_id UUID NOT NULL` with an index and FK to `tenants.id`.

**Enforcement — two layers, both required:**

1. **Application layer:** every request resolves a `TenantContext` (from API key or JWT). Repositories/services must take the tenant from context, never from request bodies. Provide a `TenantScopedSession` helper that adds `WHERE tenant_id = :ctx` automatically.
2. **Database layer (PostgreSQL RLS):**
   - App connects as role `app_user` (NOT a superuser, NOT table owner, no `BYPASSRLS`).
   - On every transaction: `SET LOCAL app.tenant_id = '<uuid>'`.
   - Each tenant table: `ALTER TABLE x ENABLE ROW LEVEL SECURITY; ALTER TABLE x FORCE ROW LEVEL SECURITY;` with policy `USING (tenant_id = current_setting('app.tenant_id')::uuid) WITH CHECK (same)`.
   - A separate role `app_system` with `BYPASSRLS` is used ONLY by: the call router lookup fallback, provider callback ingest, workers that span tenants, and super-admin endpoints. Wrap it in an explicit `system_session()` so its use is greppable.
   - Write the RLS policies in Alembic migrations (raw `op.execute`), one helper `enable_rls(table)`.

**Tests required:** a test that creates two tenants and proves tenant A cannot read, update, or delete tenant B's sessions, calls, numbers, keys, webhooks or ledger, through both the API and a raw SQL query as `app_user`.

**Tenant-scoped Redis keys:** prefix every key with `t:{tenant_id}:` except the global routing map (section 7), which is keyed by phone numbers and stores `tenant_id` in its value.

---

## 5. Data model

All IDs are UUIDv7 internally. Public IDs are prefixed strings (`ses_`, `call_`, `num_`, `whk_`, `evt_`) — store a `public_id` column, unique.
Timestamps are `timestamptz`, UTC. Money is `NUMERIC(14,4)` in INR. Phone numbers are E.164.

| Table | Columns (key ones) | Tenant? |
| --- | --- | --- |
| `tenants` | id, name, slug, plan, status (active/suspended), kyc_status (pending/approved/rejected), live_enabled, settings JSONB, created_at | — |
| `users` | id, tenant_id, email (unique per tenant), password_hash, role (owner/admin/developer/viewer), totp_secret_enc, last_login_at | yes |
| `api_keys` | id, tenant_id, name, prefix (first 12 chars, shown in UI), key_hash, mode (test/live), last_used_at, revoked_at | yes |
| `virtual_numbers` | id, e164, provider, provider_ref, pool_type (shared/dedicated), tenant_id NULL for shared, status (active/quarantined/released), monthly_cost, created_at | partial (dedicated only) |
| `sessions` | id, public_id, tenant_id, virtual_number_id, mode (test/live), status (active/closed/expired), expires_at, max_calls, calls_count, record, out_of_session_action (message/forward), forward_to_enc, metadata JSONB, idempotency_key, created_at, closed_at | yes |
| `participants` | id, tenant_id, session_id, role, ref, phone_enc (BYTEA), phone_hash (CHAR(64)), created_at | yes |
| `calls` | id, public_id, tenant_id, session_id, provider, provider_call_sid (unique), direction (dial_in/click_to_call), from_participant_id, to_participant_id, status (initiated/ringing/answered/completed/missed/failed/busy/no_answer), started_at, answered_at, ended_at, duration_s, billed_minutes, provider_cost, price, recording_id | yes |
| `recordings` | id, tenant_id, call_id, storage_key, duration_s, size_bytes, expires_at, deleted_at | yes |
| `webhook_endpoints` | id, public_id, tenant_id, url, secret_enc, events TEXT[], active | yes |
| `webhook_events` | id, public_id, tenant_id, type, payload JSONB, created_at | yes |
| `webhook_deliveries` | id, tenant_id, event_id, endpoint_id, attempt, status_code, response_ms, next_retry_at, delivered_at, error | yes |
| `wallets` | tenant_id PK, balance, low_balance_threshold, currency | yes |
| `wallet_ledger` | id, tenant_id, type (topup/call/plan_fee/number_rent/refund/adjustment), amount (+/-), balance_after, ref_type, ref_id, created_at — **append-only** (no UPDATE/DELETE grants) | yes |
| `payments` | id, tenant_id, razorpay_order_id, razorpay_payment_id, amount, status, created_at | yes |
| `plans` | id, code (sandbox/starter/growth/scale/enterprise), monthly_fee, included_minutes, overage_per_min, max_dedicated_numbers, recording_retention_days | — |
| `idempotency_keys` | tenant_id, key, request_hash, response JSONB, status_code, created_at (PK tenant_id+key, TTL 24h) | yes |
| `audit_log` | id, tenant_id, actor_type (user/api_key/system), actor_id, action, target_type, target_id, ip, metadata, created_at | yes |

**Encryption:** `phone_enc`, `forward_to_enc`, `secret_enc`, `totp_secret_enc` use AES-256-GCM with a data key from env (`FIELD_ENCRYPTION_KEY`; KMS later). `phone_hash = HMAC-SHA256(PHONE_HASH_PEPPER, e164)` for lookups.

**Retention:** a daily job nulls `phone_enc` 30 days (tenant-configurable) after session close, deletes recordings past `expires_at`, and purges idempotency keys older than 24h.

---

## 6. Public API (`/v1`, API-key auth)

All JSON. Header `Authorization: Bearer sk_live_…`. POSTs accept `Idempotency-Key`. Every response has `X-Request-Id`. Errors use one shape:
```json
{ "error": { "code": "number_pool_exhausted", "message": "…", "request_id": "req_…" } }
```
Error codes: `invalid_request`, `invalid_phone`, `unauthorized`, `forbidden`, `not_found`, `session_expired`, `session_closed`, `max_calls_reached`, `number_pool_exhausted`, `insufficient_balance`, `live_mode_disabled`, `rate_limited`, `provider_error`, `idempotency_conflict`.

| Method & path | Purpose |
| --- | --- |
| `POST /v1/sessions` | Create session (2 participants, ttl_seconds 60–604800, max_calls, record, metadata, out_of_session_action) |
| `GET /v1/sessions` | List (filters: status, ref, created range; cursor pagination) |
| `GET /v1/sessions/{id}` | Read |
| `PATCH /v1/sessions/{id}` | Extend expiry, change max_calls, record, metadata |
| `POST /v1/sessions/{id}/close` | Close now |
| `POST /v1/sessions/{id}/calls` | Click-to-call: `{ "from_role": "driver" }` → rings that party first, then the other |
| `GET /v1/calls`, `GET /v1/calls/{id}` | Call logs |
| `GET /v1/calls/{id}/recording` | 302 to a 5-minute signed URL |
| `GET /v1/numbers` | Numbers available to tenant |
| `POST/GET/PATCH/DELETE /v1/webhook-endpoints` | Manage webhooks |
| `GET /v1/usage?from&to` | Minutes, calls, spend |
| `GET /v1/wallet` | Balance |

**Create session example**
```json
POST /v1/sessions
{
  "participants": [
    { "role": "rider",  "phone": "+919812345678", "ref": "user_123" },
    { "role": "driver", "phone": "+919898765432", "ref": "driver_77" }
  ],
  "ttl_seconds": 7200, "max_calls": 20, "record": true,
  "metadata": { "trip_id": "8812" }
}
→ 201
{
  "id": "ses_…", "status": "active", "expires_at": "…",
  "participants": [
    { "role": "rider",  "ref": "user_123",  "masked_number": "+918047112233" },
    { "role": "driver", "ref": "driver_77", "masked_number": "+918047112233" }
  ]
}
```
Real phone numbers are **never** returned after creation (return last 4 digits only, as `phone_last4`).

**Rules:** phones validated with `phonenumbers` (India `+91` mobile only in v1); the two participants must differ; live keys need `tenants.live_enabled = true` and wallet balance > 0; test keys use the `FakeProvider` and only allow numbers in the tenant's verified test-number list.

**Rate limits (Redis token bucket):** 50 req/s per API key; session creation 20/s per tenant; configurable per plan.

Generate OpenAPI at `/v1/openapi.json` and serve docs at `/docs` with examples.

---

## 7. Call routing (the critical path)

### Number allocation (`services/number_pool.py`)
Routing key is **(caller phone, virtual number)**, so one number serves many sessions.
- Redis set `vn:{vn_id}:busy` = phone hashes with an active session on that number.
- To allocate for A and B: candidate numbers = tenant's dedicated pool, else shared pool. Pick the number with the smallest busy-set size where neither `hash(A)` nor `hash(B)` is a member. Do it atomically in a Lua script (check + SADD both).
- On close/expiry: SREM both hashes.
- None free → `number_pool_exhausted` (HTTP 409) + emit internal alert when any pool >70% used.

### Routing map (global, not tenant-prefixed)
`route:{vn_e164}:{caller_hash}` → JSON `{session_id, tenant_id, target_phone_enc, mode, record, expires_at}` with Redis TTL = session expiry. Write both directions on session create; delete on close.

### Router endpoint
`GET|POST /provider/exotel/{ROUTER_SECRET}/route` — Exotel calls this from its Connect applet with `CallSid`, `From`, `To` (verify param names against Exotel docs; keep parsing in the adapter).
1. Normalise numbers → hash caller → Redis GET.
2. Hit: check session active, calls_count < max_calls, tenant not suspended, wallet > 0 (cached flag `t:{id}:can_call`). Respond with target number + caller ID = virtual number, record flag. Insert a `calls` row asynchronously (enqueue job; do not block).
3. Miss: fallback DB lookup via `system_session()`; still miss → respond with out-of-session handling (play message URL or forward number).
- **Latency budget: p99 < 150 ms.** No synchronous writes to Postgres on this path. Add a Prometheus histogram and a test asserting the handler does no DB write.
- Check `CallSid` for replays; IP allow-list Exotel ranges via config.

### Click-to-call
`services/calls.py` → `provider.click_to_call(from, to, caller_id=vn, record, status_callback_url)` → store `calls` row with `direction=click_to_call`.

### Status callback
`POST /provider/exotel/{CALLBACK_SECRET}/status` → validate, store raw payload, return 200 immediately, enqueue `process_call_status`. Worker: upsert `calls` by `provider_call_sid`, compute `billed_minutes = ceil(duration_s/60)` (configurable pulse), price from plan, write ledger debit, increment `sessions.calls_count`, enqueue recording copy, emit webhook events.

---

## 8. Provider adapter (`providers/base.py`)

```python
class VoiceProvider(Protocol):
    name: str
    routing_mode: Literal["callback", "mapping"]
    async def list_numbers(self) -> list[ProviderNumber]: ...
    async def click_to_call(self, *, from_phone: str, to_phone: str, caller_id: str,
                            record: bool, status_callback_url: str, custom: dict) -> ProviderCall: ...
    async def create_mapping(self, *, a: str, b: str, number: str, expires_at: datetime) -> str | None: ...  # mapping-mode providers
    async def delete_mapping(self, mapping_ref: str) -> None: ...
    def parse_route_request(self, request: RawRequest) -> RouteRequest: ...
    def build_route_response(self, decision: RouteDecision) -> Response: ...
    def parse_status_callback(self, request: RawRequest) -> CallStatusEvent: ...
    async def fetch_recording(self, url: str) -> AsyncIterator[bytes]: ...
```
- `ExotelProvider`: HTTP Basic (API key + token), account SID, subdomain from env; `httpx.AsyncClient` with timeouts (connect 2s, read 5s) and retries on 5xx (not on 4xx). Exact endpoint paths and response formats must be checked against Exotel's current docs; isolate them in this file.
- `FakeProvider`: deterministic, used in tests and sandbox mode; simulates ringing/answered/completed via a scheduled job.
- `virtual_numbers.provider` decides which adapter handles a number. Airtel IQ / Jio adapters come later — leave a `providers/README.md` explaining how to add one.

---

## 9. Webhooks to customers

Events: `call.initiated`, `call.ringing`, `call.answered`, `call.completed`, `call.missed`, `call.failed`, `recording.ready`, `session.created`, `session.closed`, `session.expired`, `wallet.low_balance`, `wallet.empty`.
Payload: `{ "id": "evt_…", "type": "...", "created_at": "...", "data": {...} }`.
Headers: `X-MaskLine-Signature: t=<unix>,v1=<hex HMAC-SHA256(secret, t + "." + body)>`, `X-MaskLine-Event-Id`.
Delivery: ARQ job, 10 s timeout, retry on non-2xx with exponential backoff (1m, 5m, 30m, 2h, 6h, 12h — stop after 24h), mark endpoint disabled after 3 days of failures and email owner. Dashboard shows delivery log + "resend".

---

## 10. Billing & wallet

- Wallet is prepaid INR. Every money movement is a `wallet_ledger` row written in the same transaction as `wallets.balance` update (`SELECT … FOR UPDATE`).
- Call debit = `billed_minutes × plan.overage_per_min` after included minutes are used for the month (track monthly usage in `usage_counters` table or computed from ledger).
- Monthly plan fee and dedicated-number rent debited by a scheduled job on the tenant's billing day.
- Razorpay: `POST /dashboard/wallet/topups` creates an order; webhook `/payments/razorpay/webhook` verifies signature, credits wallet idempotently.
- Balance ≤ threshold → `wallet.low_balance` event + email. Balance ≤ 0 → set `can_call=false`; router plays "service unavailable" message; existing calls are not cut.
- GST: store tenant GSTIN; generate monthly invoice PDF (v1 may be a simple HTML-to-PDF).
- Seed `plans`: sandbox (₹0, 100 test min), starter (₹0, ₹1.75/min), growth (₹4,999, 3,500 min, ₹1.50), scale (₹24,999, 20,000 min, ₹1.30), enterprise (custom). Prices are config, not hard-coded.

---

## 11. Dashboard (React)

Routes: `/login`, `/signup`, `/verify-email`, `/onboarding` (company details + KYC upload + use case), `/` overview, `/sessions`, `/sessions/:id`, `/calls`, `/calls/:id` (with audio player), `/numbers`, `/api-keys`, `/webhooks`, `/webhooks/:id/deliveries`, `/billing` (wallet, top-up, ledger, invoices), `/team`, `/settings`, `/admin/*` (super-admin: tenants, KYC approval, number pool, global health).

UX rules:
- Overview: calls today, connect rate, minutes this month, wallet balance, pool usage, chart of calls per day.
- Test/live toggle in the header; clear yellow "TEST MODE" banner.
- API key shown once on creation with copy button.
- Phone numbers masked in UI (`+91 ••••• •5678`) unless role ≥ admin clicks "reveal" (audited).
- Tables: server-side pagination, filters, CSV export.
- All forms validated with zod; API client generated from OpenAPI (`openapi-typescript`).

---

## 12. Security checklist (must pass before launch)

- [ ] RLS enabled + forced on every tenant table; isolation tests green.
- [ ] No real phone number in logs (structlog processor redacts E.164 patterns).
- [ ] API keys and passwords hashed; secrets encrypted at rest.
- [ ] Provider callback URLs use secret path tokens + optional IP allow-list; replay protection on CallSid.
- [ ] CORS limited to dashboard origin; CSRF protection for cookie-auth endpoints.
- [ ] Rate limits on login (5/min/IP), signup, API.
- [ ] Recording URLs are short-lived signed URLs; every access audited.
- [ ] Dependency scanning (pip-audit, npm audit) in CI.
- [ ] Data stays in India region (config enforced).

---

## 13. Configuration (`.env.example`)

```
APP_NAME=MaskLine
ENV=local
DATABASE_URL=postgresql+asyncpg://app_user:pass@postgres:5432/maskline
DATABASE_SYSTEM_URL=postgresql+asyncpg://app_system:pass@postgres:5432/maskline
REDIS_URL=redis://redis:6379/0
JWT_SECRET=
FIELD_ENCRYPTION_KEY=
PHONE_HASH_PEPPER=
API_KEY_PEPPER=
EXOTEL_ACCOUNT_SID=
EXOTEL_API_KEY=
EXOTEL_API_TOKEN=
EXOTEL_SUBDOMAIN=api.in.exotel.com
ROUTER_SECRET=
CALLBACK_SECRET=
EXOTEL_ALLOWED_IPS=
PUBLIC_BASE_URL=
RAZORPAY_KEY_ID=
RAZORPAY_KEY_SECRET=
RAZORPAY_WEBHOOK_SECRET=
S3_ENDPOINT=
S3_BUCKET=maskline-recordings
S3_ACCESS_KEY=
S3_SECRET_KEY=
SENTRY_DSN=
BILLING_PULSE_SECONDS=60
DEFAULT_PHONE_RETENTION_DAYS=30
```

---

## 14. Milestones (build in this order; each ends with passing tests)

1. **Foundation:** repo, config, logging, error format, health check, CI (lint, type-check, test).
2. **Multi-tenancy:** tenants, users, auth (signup/login/refresh/2FA), roles, `TenantContext`, RLS migrations + isolation tests.
3. **API keys & public API skeleton:** key create/revoke, API-key auth, idempotency middleware, rate limiting, OpenAPI.
4. **Numbers & sessions:** virtual-number admin, pool allocator (Lua), session CRUD/close/expire, routing map in Redis, FakeProvider.
5. **Call routing:** Exotel adapter, router endpoint, status callback ingest, call records, click-to-call. Latency test.
6. **Billing:** plans, wallet, ledger, Razorpay top-ups, call debits, low-balance handling.
7. **Webhooks:** endpoints, signing, delivery worker, retries, delivery log.
8. **Recordings:** copy to S3, signed URLs, retention job.
9. **Dashboard:** all pages in section 11.
10. **Hardening:** security checklist, load test (k6) of router at 200 req/s, runbook, seed + demo script.

Definition of done for each milestone: code + migrations + tests (≥ 80% coverage on `services/`), updated `docs/API.md`, and the backend + frontend test suites green.

---

## 15. Coding rules for the agent

- Business logic lives in `services/`; routers stay thin. No SQL in route handlers.
- Every DB write that moves money or changes session state happens in one transaction.
- All external calls (Exotel, Razorpay, webhooks) go through a client with timeouts, retries, and structured logging.
- Never trust `tenant_id` from input. Never log secrets or full phone numbers.
- Use `Decimal` for money, `datetime` with tz for time.
- Write Alembic migrations for every model change; never use `create_all` outside tests.
- Ask (write in `docs/DECISIONS.md`) instead of guessing Exotel API specifics; keep them isolated in `providers/exotel.py` so they are easy to fix.
- Keep it simple: no microservices; one API service, one worker service, one web app.

---

## 16. Out of scope for v1

Masked SMS, IVR builder, AI call summaries, international numbers, white-label, Airtel IQ / Jio adapters (interface only), mobile SDKs.
