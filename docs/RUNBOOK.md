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

The dashboard dev server proxies `/v1`, `/dashboard` and `/healthz` to the API.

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
