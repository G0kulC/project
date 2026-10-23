# Runbook

## Local development (no Docker)

Everything runs natively on the machine.

### Prerequisites

| Tool | Notes |
| --- | --- |
| PostgreSQL 16 | Running locally on port 5432. |
| Redis 7 | On Windows, use [Memurai](https://www.memurai.com/) or `redis-server` inside WSL. Use `127.0.0.1:6379` in `REDIS_URL`, not `localhost`; on Windows, `localhost` tries IPv6 first and adds about 2 s to each connection. |
| Python 3.12 | In a virtual environment. |
| Node 24 | |

### First run

1. Copy the env file:

   ```sh
   cp .env.example .env
   ```

2. Edit `.env` and set `DATABASE_URL` to your Postgres login and database (default `maskline_v1`). The database must already exist.

3. Set up the backend, with a Python 3.12 venv activated:

   ```sh
   cd backend
   pip install -r requirements.txt               # app + dev tools, all pinned
   python -m app.scripts.bootstrap_db            # creates app_user/app_system roles (safe to re-run)
   alembic upgrade head
   python -m app.scripts.create_superadmin       # the platform super admin, from SUPERADMIN_* in .env
   ```

   To add a dependency, `pip install` it, then add the pinned version (`name==x.y.z`) to `requirements.txt`.

   There are no tool config files: ruff uses its defaults, mypy takes its flags on the command line, and pytest settings live in `tests/conftest.py`.

4. Set up the frontend:

   ```sh
   cd frontend
   npm install
   ```

### Running the app

Run each command from the folder shown, in its own terminal.

| Process | Folder | Command |
| --- | --- | --- |
| API, on <http://localhost:8000> (docs at `/docs`) | `backend` | `python run.py` |
| Worker | `backend` | `arq app.workers.settings.WorkerSettings --watch app` |
| Dashboard, on <http://localhost:5201> | `frontend` | `npm run dev` |

The dashboard dev server proxies `/v1`, `/dashboard`, `/admin/api` and `/healthz` to the API.

- **Customers** sign up at <http://localhost:5201/signup>.
- **The platform super admin** signs in at <http://localhost:5201/admin>.

### Tests, lint and type checks

```sh
# backend/
coverage run --concurrency=greenlet,thread --source=app -m pytest && coverage report
ruff check . && ruff format --check .
mypy app --strict --ignore-missing-imports

# frontend/
npm test
npm run lint && npm run format:check
npm run typecheck
```

`backend/tests/` is gitignored, so tests stay local and CI skips pytest.

Integration tests (`backend/tests/integration`) use your local Postgres and Redis. Each run drops and rebuilds a separate `<database>_test` database (for example `maskline_v1_test`), so your dev data is never touched. Tests skip themselves when Postgres or Redis can't be reached.

### Dependency audit

```sh
# backend/
pip-audit -r requirements.txt

# frontend/
npm audit --omit=dev --audit-level=high
```

## Probes

- **Liveness:** `GET /healthz`
- **Readiness:** `GET /readyz` returns 503 when Postgres or Redis is unreachable. Take the instance out of rotation and don't restart it in a loop.

## Database roles

There is one login: `DATABASE_URL`. That user owns the tables and runs migrations. The app switches role inside every transaction with `SET LOCAL ROLE`. The two roles below are NOLOGIN and are created by `app.scripts.bootstrap_db`.

| Role | Used by | Entered via | RLS |
| --- | --- | --- | --- |
| `app_user` | All tenant-scoped requests | `Database.app_session()` | Enforced |
| `app_system` | Router fallback, provider ingest, cross-tenant workers, super-admin | `Database.system_session()` | `BYPASSRLS` |

Never grant `BYPASSRLS` to `app_user`.

In production, the `DATABASE_URL` user should **not** be a superuser. Run the bootstrap script once as a superuser, then use a non-superuser owner role that has been granted `app_user` and `app_system`.

## Super admin

There is exactly one platform super admin. Its credentials live only in `.env`:

```
SUPERADMIN_EMAIL=you@yourcompany.in
SUPERADMIN_PASSWORD=at-least-12-characters
SUPERADMIN_NAME=Your Name        # optional
```

After `alembic upgrade head`, run `python -m app.scripts.create_superadmin`.

- **The first run creates the account.** Every later run resets its name and password to the current `.env` values, which is also how you change the password or recover a forgotten one.
- **Changing `SUPERADMIN_EMAIL` and re-running** creates a second account. It doesn't rename the first; remove the old one from `platform_admins` by hand if needed.
- **The super admin signs in at `/admin`.** From there you can:
  - see every workspace and user;
  - approve or reject KYC;
  - turn live mode on (only after KYC is approved);
  - change a workspace's plan;
  - suspend or reactivate a workspace. Suspending signs its members out immediately.

Every change is written to the append-only `audit_log`.

Customer accounts can never sign in to `/admin`, and the super admin's tokens don't work on customer endpoints.

## Testing call masking end to end

### 1. Without phones (proves the routing logic)

1. Sign in as the super admin at `/admin`.
2. On **Numbers**, add an ExoPhone. Any valid number works for this test, for example `+918047112233`.
3. On **Workspaces**, use **Create workspace** to create the company and its owner.
4. Sign in as that owner at `/login`, using the workspace name shown after creation, then open **Bookings**.
5. Create a booking with a customer and a driver mobile. You get one masked number.
6. Click **Customer calls**. The result reads *Customer → masked number → Driver*. **Driver calls** works the other way.
7. Click **Close**. Both buttons now report the call isn't connected.

The **…calls** buttons run exactly the lookup Exotel's request triggers. The automated version of this flow is `tests/integration/test_masking.py`.

### 2. Real call with click-to-call (works on Exotel trial accounts)

No Exotel flow or tunnel is needed for this one.

1. In Exotel, go to **Settings → API** and copy the **Account SID**, **API key**, **API token** and **subdomain**. Put them in `.env`:
   ```
   EXOTEL_ACCOUNT_SID=…
   EXOTEL_API_KEY=…
   EXOTEL_API_TOKEN=…
   EXOTEL_SUBDOMAIN=api.exotel.com     # or api.in.exotel.com, as shown on that page
   ```
   Restart the API.
2. Make sure the booking's number is your ExoPhone (for example `02249360261` in **Numbers**). On a trial account, both phones must be verified in Exotel.
3. In **Bookings**, click **Call now** on an active booking. The driver's phone rings first, showing the ExoPhone. When the driver answers, the customer's phone rings, also showing the ExoPhone. Neither side sees the other's real number.

If Exotel refuses the call, its own message appears in the toast, for example "To number is not verified".

### 3. Incoming calls with real phones (needs Exotel's dynamic URL)

This needs the Connect applet's **dynamic URL** option. If **Dial Whom** only offers "Dial a user or group", ask Exotel support to enable "dynamic URL / Primary URL in the Connect applet" for your account.


Exotel must be able to reach your machine, so expose the API with a tunnel, for example `cloudflared tunnel --url http://localhost:8000` (or `ngrok http 8000`). Note the public `https://…` URL it prints.

1. In the Exotel dashboard, go to **App Bazaar** and create a flow containing one **Connect** applet.
   - Set **Dial whom** to *dynamic URL*: `https://<tunnel>/provider/exotel/<ROUTER_SECRET>/route`, where `ROUTER_SECRET` is the value in your `.env`.
   - Optionally, add a **Greeting** after Connect ("This number is not in service"). Exotel plays it when there's no live booking.
2. Assign that flow to your ExoPhone.
3. In `/admin`, go to **Numbers** and add that ExoPhone.
4. In the workspace's **Bookings**, create a booking with **your mobile** as the customer and **a second phone** as the driver.
5. From your mobile, call the ExoPhone. The second phone rings and shows the **ExoPhone**, not your number.
6. Call back from the second phone. Your mobile rings, again showing the ExoPhone.
7. Close the booking and call again. Nobody is connected.

Every routing decision is logged as `route_decision`, with the result, session, tenant and time taken (phone numbers are masked to their last 4 digits).

**Exotel notes:**
- **Trial accounts can usually only call verified numbers.** Verify both test phones in Exotel first.
- **The response format is isolated in `app/api/provider/exotel.py`.** If your account expects a different version of the Connect applet response, that is the only file to change.
