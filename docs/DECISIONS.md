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
