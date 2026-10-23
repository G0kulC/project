# MaskLine API

The machine-readable spec is served at `/v1/openapi.json`, with interactive docs at `/docs`. This file summarises behaviour that the OpenAPI schema can't express.

## Conventions

- **Requests and responses are JSON.**
- **Every response carries an `X-Request-Id` header.** You may send your own ID (8–64 characters of `A-Z a-z 0-9 _ -`) and it will be echoed back; otherwise the server generates one.
- **Errors share one shape**, and `request_id` matches the header:

  ```json
  { "error": { "code": "number_pool_exhausted", "message": "…", "request_id": "req_…" } }
  ```

### Error codes

| Code | HTTP |
| --- | --- |
| `invalid_request`, `invalid_phone`, `workspace_required` | 400 |
| `unauthorized` | 401 |
| `insufficient_balance` | 402 |
| `forbidden`, `live_mode_disabled` | 403 |
| `not_found` | 404 |
| `session_expired`, `session_closed`, `max_calls_reached`, `number_pool_exhausted`, `idempotency_conflict` | 409 |
| `rate_limited` | 429 |
| `internal_error` | 500 |
| `provider_error` | 502 |

## Operational endpoints

| Method and path | Purpose |
| --- | --- |
| `GET /healthz` | Liveness. Always `200 {"status":"ok"}` while the process is up. |
| `GET /readyz` | Readiness. Checks Postgres and Redis, with a 2 s timeout each. Returns `200` when both pass, `503` otherwise, with per-check results. |
| `GET /metrics/` | Prometheus metrics, including `http_request_duration_seconds` by route template. Restrict this to the internal network in production. |

## Dashboard API (`/dashboard`)

Used by the web dashboard. Authentication is `Authorization: Bearer <access token>`. Access tokens are JWTs that last 15 minutes.

The refresh token is an httpOnly cookie, `ml_refresh` (path `/dashboard/auth`, `SameSite=Strict`, valid 7 days). Endpoints that rely on the cookie require the header `X-Requested-With: maskline`; this is the CSRF protection.

### Auth

| Method and path | Auth | Purpose |
| --- | --- | --- |
| `POST /dashboard/auth/signup` | none | `{company_name, name, email, password}` creates a workspace with you as owner, signs you in and returns `201`. |
| `POST /dashboard/auth/login` | none | `{email, password, workspace?}` signs you in. Returns a session, or `{mfa_required: true, mfa_token}` when 2FA is on. |
| `POST /dashboard/auth/login/2fa` | none | `{mfa_token, code}` completes a 2FA sign-in. |
| `POST /dashboard/auth/refresh` | cookie + CSRF header | Rotates the refresh cookie and returns a new session. Each refresh token works once. |
| `POST /dashboard/auth/logout` | cookie + CSRF header | Revokes the refresh token and clears the cookie. Returns `204`. |
| `GET /dashboard/auth/me` | bearer | The current user and workspace. |
| `POST /dashboard/auth/2fa/setup` | bearer | Returns `{secret, otpauth_uri}`. 2FA isn't on until it is enabled. |
| `POST /dashboard/auth/2fa/enable` | bearer | `{code}` turns 2FA on. |
| `POST /dashboard/auth/2fa/disable` | bearer | `{code}` turns 2FA off. |

A session is `{access_token, token_type, expires_in, user, tenant}`. Password hashes and 2FA secrets are never returned.

**Login details:**
- **One error for every failed sign-in.** A wrong password and an unknown email both return `401 unauthorized` with the same message, and take about the same time to answer.
- **The same email can exist in several workspaces.** When the password matches more than one of them, login returns `400 workspace_required`; send `workspace` (the workspace slug) to pick one.
- **Rate limits:** login and 2FA allow 5 attempts per minute per IP, and signup the same. Over the limit you get `429 rate_limited` with a `Retry-After` header.
- **2FA codes are single-use.** Each one is accepted once.

### Team and workspace

| Method and path | Minimum role | Purpose |
| --- | --- | --- |
| `GET /dashboard/team` | any | List members. |
| `POST /dashboard/team` | admin | `{email, name, role, password}` adds a member with a temporary password. Only an owner can add an owner. |
| `PATCH /dashboard/team/{user_id}` | admin | `{role}` changes a member's role. Only an owner can change owner roles, and the last owner can't be demoted. |
| `DELETE /dashboard/team/{user_id}` | admin | Removes a member and signs them out everywhere at once. You can't remove yourself. |
| `GET /dashboard/tenant` | any | Workspace details. |
| `PATCH /dashboard/tenant` | admin | `{name}` renames the workspace. The slug doesn't change. |

Roles, highest first: `owner`, `admin`, `developer`, `viewer`. Members of other workspaces return `404`, as if they don't exist.

## Public API (`/v1`)

Added from milestone 3 onward.
