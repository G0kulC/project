# Decisions

Choices made where the spec was silent or ambiguous. Each entry: decision, why, and how to revisit.

## Open questions

Things that need confirmation from a human or from Exotel/Razorpay documentation before they are relied on.

- _(none yet. Exotel parameter names and endpoints are confirmed in milestone 5.)_

## Milestone 1: Foundation

**D-001: The spec's `maskline/` is the repository root.** The repo lives directly in the project folder rather than in a nested `maskline/` directory.

**D-002: One database URL; RLS roles via `SET LOCAL ROLE`.** The project owner wants a single `DATABASE_URL`. The app logs in once as that user, which owns the tables and runs migrations. Every transaction then switches to a narrower role:
- `app_user` (NOLOGIN, RLS enforced) for all tenant work, via `Database.app_session()`.
- `app_system` (NOLOGIN, BYPASSRLS) for the router fallback, provider ingest, cross-tenant workers and super-admin, via `Database.system_session()`.

`SET LOCAL` ends with the transaction, so pooled connections never keep a role. RLS still applies exactly as the spec requires, because it is checked against the current role (`app_user`), not the login user. `python -m app.scripts.bootstrap_db` creates the two roles in the target database. It needs superuser rights once, because only a superuser can create a BYPASSRLS role.

*Production caveat:* if the login user is a superuser, a SQL-injection bug could `RESET ROLE` and escape RLS. In production, log in as a dedicated non-superuser owner role that has been granted `app_user` and `app_system`.

**D-003: Two extra error codes.**
- `internal_error` (HTTP 500) covers unhandled exceptions; the spec's list has no code for them.
- `invalid_request` is HTTP 400, including body-validation failures, instead of FastAPI's default 422.

Default HTTP status per code:

| Status | Codes |
| --- | --- |
| 400 | `invalid_request`, `invalid_phone` |
| 401 | `unauthorized` |
| 402 | `insufficient_balance` |
| 403 | `forbidden`, `live_mode_disabled` |
| 404 | `not_found` |
| 409 | `session_expired`, `session_closed`, `max_calls_reached`, `number_pool_exhausted`, `idempotency_conflict` |
| 429 | `rate_limited` |
| 502 | `provider_error` |

**D-004: Request IDs.** A client-supplied `X-Request-Id` that is 8–64 characters of `[A-Za-z0-9_-]` is kept, so traces can be followed end to end. Anything else is replaced with `req_<24 hex chars>`. The ID is bound into every log line.

**D-005: Log redaction keeps the last 4 digits.** E.164 numbers and bare 10-digit Indian mobiles are masked to `*********5678`, matching the `phone_last4` the API exposes. API keys become `sk_live_****`. The same redaction runs over Sentry events.

**D-006: UUIDv7 is generated in Python** (`app/utils/ids.py`). Postgres 16 has no native `uuidv7()` and Python 3.12's `uuid` module has no `uuid7`.

**D-007: No Docker, no Makefile.** Per the project owner, everything runs natively: local Postgres 16 and Redis 7 (Memurai or WSL on Windows), with the API, worker and Vite run directly. This replaces section 2's "Docker Compose" and section 3's `Makefile`. Integration tests use local services instead of testcontainers. CI uses the runner's preinstalled Postgres and Redis from apt. Commands are listed in `docs/RUNBOOK.md`. Recordings storage: `S3_ENDPOINT` is blank locally until milestone 8 decides on a local S3 substitute.

**D-008: Metrics are labelled by route template, never the raw path.** Provider callback URLs contain secret path tokens. For the same reason, OpenTelemetry instrumentation excludes `provider/*`.

**D-009: Deployed environments fail fast on missing secrets.** With `ENV=staging` or `ENV=production`, startup fails when any core secret is empty or `S3_REGION` is outside India (`ap-south-1` or `ap-south-2`). This enforces "data stays in India" (section 12).

**D-010: The frontend uses React Router v7 in library mode (`react-router` package), Tailwind v4 and zod v4.** These are the current majors that support React 18. shadcn/ui is initialised with the dashboard in milestone 9.

**D-011: pip with one `requirements.txt`; no `pyproject.toml`, `uv.lock`, `setup.cfg` or `ruff.toml`.** At the project owner's request, `backend/requirements.txt` is the single pinned list of all packages: app, dev tools and their dependencies. There are no tool config files:
- **ruff** runs with its defaults (line length 88). The stricter rule set used earlier, including the `S` security rules, is gone.
- **mypy** runs as `mypy app --strict --ignore-missing-imports`, without the pydantic plugin.
- **pytest:** async tests use `pytestmark = pytest.mark.asyncio(loop_scope="session")` per module, and the `integration` marker is registered in `tests/conftest.py`.

CI installs with `pip install -r requirements.txt`.

**D-012: `backend/tests/` is gitignored.** Also at the owner's request, tests stay local-only. CI's pytest step runs only if `backend/tests` exists in the repo, so CI doesn't fail on "no tests collected". The README's definition of done (passing tests, coverage of 80% or more) is therefore checked locally, not in CI.

## Milestone 2: Multi-tenancy and auth

**D-013: RLS fails closed.** Every policy compares against `NULLIF(current_setting('app.tenant_id', true), '')::uuid`. A transaction without a tenant context therefore sees no rows, instead of raising an error. `Database.tenant_session(tenant_id)` sets the context with `set_config(..., true)`, which lasts only for the transaction.

The `tenants` table is under RLS too, keyed on its own `id`: a tenant can read and update only its own row. `tests/integration/test_isolation.py` checks every tenant table on the metadata for enabled + forced RLS and the policy, so tables added later are covered automatically.

**D-014: The application-layer tenant filter is a SQLAlchemy event, not a wrapper class.** A tenant-bound session adds `WHERE tenant_id = :ctx` to every ORM SELECT, UPDATE and DELETE on a `TenantScoped` model (`with_loader_criteria`). It also stamps or verifies `tenant_id` on inserts, raising `CrossTenantWriteError` on a mismatch. This is the spec's "TenantScopedSession" (section 4).

**D-015: Login is the only pre-auth cross-tenant read.** Emails are unique per tenant, not globally, so login must find the account before any tenant is known. That one read-only lookup uses `system_session()`. Signup does not need `app_system`: it creates the tenant inside the new tenant's own context, which RLS allows.

**D-016: The same email in several workspaces needs a workspace.** If the password matches accounts in more than one workspace, login returns the new error code `workspace_required` (400), and the client resends with `workspace` (the slug). This is revealed only after a correct password, so it doesn't leak whether an email exists.

**D-017: Refresh tokens are rotating JWTs backed by Redis.** Each refresh token's `jti` must exist at `t:{tenant}:refresh:{jti}`. Refreshing deletes it (`GETDEL`) and issues a new one. Logout deletes it, and removing a member deletes all of that member's tokens. A reused refresh token is rejected, but it does *not* revoke the rest of the session family: two browser tabs refreshing at once would otherwise sign users out. The dashboard client also shares one in-flight refresh between callers.

**D-018: CSRF protection is `SameSite=Strict` plus a custom header.** The refresh cookie is `SameSite=Strict`, scoped to `/dashboard/auth`, and the two cookie-authenticated endpoints (refresh, logout) require `X-Requested-With: maskline`. Browsers won't send a custom header cross-site without a CORS preflight, and only `CORS_ORIGINS` passes one. Bearer-token endpoints don't need CSRF protection.

**D-019: TOTP is implemented in-house** (`app/core/totp.py`, RFC 6238, tested against the RFC's vectors) rather than adding `pyotp`. Secrets are AES-256-GCM encrypted, with the column name bound as associated data. Replays are blocked by a Redis key per time-step (`SET NX`).

**D-020: Passwords are hashed with argon2id in a worker thread** (`asyncio.to_thread`), so a roughly 50 ms hash doesn't stall the event loop. Login against an unknown email still verifies a dummy hash, so response time doesn't reveal whether the email exists.

**D-021: Team members are added with an admin-set temporary password.** Email invitations need email sending and `/verify-email` (spec section 11), which arrive with the dashboard work in milestone 9.

**D-022: Unhandled exceptions become 500s inside `RequestIdMiddleware`.** Starlette's server-error layer runs outside every middleware, so a 500 produced there had no request id. The middleware now logs the error, reports it to Sentry and returns the standard error body itself.

**D-023: The frontend uses shadcn/ui (radix base, "nova" preset) plus Magic UI components.** Magic UI is used sparingly: animated grid, border beam, blur fade, number ticker, magic card, shiny text and shimmer button. Generated components live in `src/components/ui` and are linted with two React rules relaxed, so they can stay as upstream ships them. Two local patches were needed:
- `Input` and `Button` are wrapped in `forwardRef`, because current shadcn targets React 19, which passes `ref` as a prop, and the spec fixes React 18.
- `cn` comes from a local `clsx` + `tailwind-merge` helper instead of the `cn` npm package.

The pages are lazy-loaded per route.

**D-024: Coverage uses `coverage run --concurrency=greenlet,thread`.** SQLAlchemy's async layer resumes code inside greenlets, which coverage's default tracer misses: it reported about 64% for code the tests do run. With no config files allowed (D-011), the flag goes on the command line.

## Platform super admin

**D-025: One super admin, defined in `.env`.** At the project owner's request, the platform super admin's email and password come only from `SUPERADMIN_EMAIL` and `SUPERADMIN_PASSWORD`. `python -m app.scripts.create_superadmin` creates the account, or resets its name and password, from those values. It requires a valid email and a password of at least 12 characters. There is no UI for adding admins.

**D-026: Super admins live in `platform_admins`, outside every tenant.**
- `app_user` has no privileges on the table at all, so tenant traffic can't even read it. All admin work goes through `system_session()` (`app_system`).
- Admin tokens use their own types (`admin_access`, `admin_refresh`), carry no `tid` claim, and use their own cookie and Redis keys (`admin:refresh:{jti}`).
- The admin API lives at `/admin/api`, so the dashboard's `/admin/*` pages can share the origin.

**D-027: Admin changes are audited in an append-only `audit_log`.** This is the spec's table, with RLS like every tenant table. `UPDATE`, `DELETE` and `TRUNCATE` are revoked from both app roles. Each workspace change records a field-by-field from/to diff, the admin's email and the client IP.

**D-028: Live mode requires approved KYC, enforced on the server.** Setting `kyc_status` to anything but `approved` also switches `live_enabled` off. Suspending a workspace takes effect at once, because every dashboard request re-checks the tenant status.

**Not done yet:** 2FA for the super admin. The TOTP code from D-019 can be reused, and it is recommended before production.

## Core call masking

**D-029: Build the core flow before the milestone order.** At the project owner's request, the core flow comes first: the super admin creates a workspace and adds numbers, the workspace creates a booking, and calls are routed. API keys, the public `/v1` API, call logs, billing and analytics follow once this works. "Bookings" in the dashboard are the spec's `sessions` and `participants` tables, with the customer and driver as the two participants.

**D-030: The routing map is self-cleaning.** `route:{virtual}:{caller_hash}` keys carry the session's TTL. Allocation is one Lua script: it picks the first shuffled pool number where neither caller has a live key, then sets both keys. So the spec's separate `vn:{id}:busy` sets aren't needed, and an expired session frees its number with no cleanup job. Closing a session deletes its keys only if they still belong to it, so a newer session's routes are never removed.

**D-031: Expired sessions aren't rewritten.** A session past `expires_at` is reported as `expired`, but its database row keeps `status = active`. Its Redis routes have already expired with the same TTL.

**D-032: Exotel Connect applet response.** We use the JSON format (support.exotel.com, article 3000096873): `destination.numbers` holds the callee. The caller ID is left as Exotel's default, the dialled ExoPhone, so neither side sees a real number. No booking means an empty `numbers` list. All Exotel-specific parsing lives in `app/api/provider/exotel.py`.

**D-033: The number pool is shared and platform-owned.** `virtual_numbers` has no `tenant_id`, and only the super admin can add or disable numbers. `app_user` may read the pool, to allocate, but `INSERT`, `UPDATE`, `DELETE` and `TRUNCATE` are revoked. Dedicated per-tenant numbers come later.

**D-034: Still missing on the call path**, deliberately for now:
- the database fallback when Redis misses;
- `calls` rows and Exotel status callbacks (call logs);
- billing checks;
- a tenant-suspension check at routing time.

Until those exist, suspending a workspace doesn't stop its already-active bookings from routing; close them, or wait for them to expire.

**D-035: Click-to-call goes first for real-phone tests.** Exotel trial accounts don't show the Connect applet's dynamic-URL option, so incoming masking can't be tested on them yet. Click-to-call uses Exotel's Connect Two Numbers API (`Calls/connect.json`) with the booking's masked number as `CallerId`, which works on trial accounts. `app/providers/exotel.py` sends `CallerId` in national format (`0…`), as Exotel displays ExoPhones. It retries network errors and 5xx responses twice, never 4xx, with timeouts of 2 s to connect and 5 s to read. Exotel's status callback (call logs) is still pending; see D-034.
