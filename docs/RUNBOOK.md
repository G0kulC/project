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

## Deploying to Lightsail

Production runs natively on the Lightsail Ubuntu instance, next to the existing Docker project (`pico-main`). That project's Caddy container owns ports 80/443, so it also serves MaskLine:

| Domain | Serves |
| --- | --- |
| `sktaxi.greap.in` | Dashboard (static files from `/srv/maskline/web`), with `/v1`, `/dashboard`, `/admin/api`, `/healthz` forwarded to the API |
| `api-sktaxi.greap.in` | The API: public API, Exotel callbacks, `/docs` |

| Process | How it runs |
| --- | --- |
| API | systemd `maskline-api`: uvicorn on `172.17.0.1:8100` (the Docker bridge, so Caddy can reach it and the internet can't) |
| Worker | systemd `maskline-worker` |
| Postgres 16, Redis | apt packages on the host, listening on localhost only. Separate from pico's Postgres container. |

Every push to `main` that passes CI runs `.github/workflows/deploy.yml`: it builds the dashboard, uploads `backend/` and `frontend/dist/` with rsync, installs requirements, runs `alembic upgrade head`, restarts both services and waits for `/readyz`. It can also be run by hand from the **Actions** tab.

### One-time server setup

All commands run on the server as `ubuntu`.

1. **DNS.** Point A records for `sktaxi.greap.in` and `api-sktaxi.greap.in` at the instance's static IP.

2. **Packages.** Ubuntu 24.04 ships Python 3.12 and Postgres 16. On 22.04, add the `deadsnakes` PPA for Python 3.12 and the PGDG repo for Postgres 16 first (`lsb_release -a` shows the version).

   ```sh
   sudo apt update
   sudo apt install -y python3.12 python3.12-venv postgresql redis-server rsync
   sudo mkdir -p /srv/maskline/backend /srv/maskline/web
   sudo chown -R ubuntu:ubuntu /srv/maskline
   ```

3. **Database.** Create the login, then make it superuser just long enough to bootstrap the RLS roles (step 6):

   ```sh
   sudo -u postgres psql -c "CREATE ROLE maskline LOGIN SUPERUSER PASSWORD '<db-password>'"
   sudo -u postgres createdb -O maskline maskline
   ```

4. **`/srv/maskline/.env`.** Start from `.env.example` and set at least:

   ```
   ENV=production
   DATABASE_URL=postgresql+asyncpg://maskline:<db-password>@127.0.0.1:5432/maskline
   REDIS_URL=redis://127.0.0.1:6379/0
   PUBLIC_BASE_URL=https://api-sktaxi.greap.in
   CORS_ORIGINS=["https://sktaxi.greap.in"]
   SUPERADMIN_EMAIL=…
   SUPERADMIN_PASSWORD=…
   EXOTEL_ACCOUNT_SID=… / EXOTEL_API_KEY=… / EXOTEL_API_TOKEN=… / EXOTEL_SUBDOMAIN=…
   ```

   Generate **new** values for `JWT_SECRET`, `FIELD_ENCRYPTION_KEY`, `PHONE_HASH_PEPPER`, `API_KEY_PEPPER`, `ROUTER_SECRET` and `CALLBACK_SECRET`; never reuse local ones. The API refuses to start in production if any is missing.

   ```sh
   python3 -c "import secrets; print(secrets.token_urlsafe(32))"                      # each secret/pepper
   python3 -c "import base64, os; print(base64.b64encode(os.urandom(32)).decode())"  # FIELD_ENCRYPTION_KEY
   chmod 600 /srv/maskline/.env
   ```

5. **systemd units.** Create `/etc/systemd/system/maskline-api.service`:

   ```ini
   [Unit]
   Description=MaskLine API
   After=network.target postgresql.service redis-server.service docker.service

   [Service]
   User=ubuntu
   WorkingDirectory=/srv/maskline/backend
   ExecStart=/srv/maskline/backend/.venv/bin/uvicorn app.main:create_app --factory --host 172.17.0.1 --port 8100 --workers 2 --proxy-headers --forwarded-allow-ips=*
   Restart=always
   RestartSec=3

   [Install]
   WantedBy=multi-user.target
   ```

   and `/etc/systemd/system/maskline-worker.service`:

   ```ini
   [Unit]
   Description=MaskLine worker
   After=network.target postgresql.service redis-server.service

   [Service]
   User=ubuntu
   WorkingDirectory=/srv/maskline/backend
   ExecStart=/srv/maskline/backend/.venv/bin/arq app.workers.settings.WorkerSettings
   Restart=always
   RestartSec=3

   [Install]
   WantedBy=multi-user.target
   ```

   ```sh
   sudo systemctl daemon-reload
   sudo systemctl enable maskline-api maskline-worker
   ```

   `172.17.0.1` is the `docker0` address; check it with `ip -4 addr show docker0`.

6. **First deploy, then bootstrap.** Run the **Deploy** workflow once (it fails at `/readyz` or migrations until this step is done, which is expected), then:

   ```sh
   cd /srv/maskline/backend
   .venv/bin/python -m app.scripts.bootstrap_db
   .venv/bin/alembic upgrade head
   .venv/bin/python -m app.scripts.create_superadmin
   sudo -u postgres psql -c "ALTER ROLE maskline NOSUPERUSER"
   sudo systemctl restart maskline-api maskline-worker
   ```

7. **Caddy (in the pico project).** Find pico's compose folder and how its Caddyfile is provided:

   ```sh
   sudo docker inspect pico-main-web-1 --format '{{ index .Config.Labels "com.docker.compose.project.working_dir" }}'
   sudo docker inspect pico-main-web-1 --format '{{ json .Mounts }}'
   ```

   In pico's `docker-compose.yml`, add a read-only volume to the Caddy service:

   ```yaml
   - /srv/maskline/web:/srv/maskline-web:ro
   ```

   Add to its Caddyfile:

   ```
   sktaxi.greap.in {
       encode gzip
       @api path /v1/* /dashboard/* /admin/api/* /healthz /readyz
       handle @api {
           reverse_proxy 172.17.0.1:8100
       }
       handle {
           root * /srv/maskline-web
           try_files {path} /index.html
           file_server
       }
   }

   api-sktaxi.greap.in {
       respond /metrics* 404
       reverse_proxy 172.17.0.1:8100
   }
   ```

   Then recreate only the Caddy container from pico's folder: `sudo docker compose up -d web`. Caddy fetches HTTPS certificates for both domains by itself. If pico's Caddyfile is baked into its image rather than mounted, the change has to go into pico's repo instead.

8. **GitHub secrets** (repo **Settings → Secrets and variables → Actions**):

   | Secret | Value |
   | --- | --- |
   | `LIGHTSAIL_HOST` | The instance's static IP |
   | `LIGHTSAIL_SSH_KEY` | A private key whose public half is in `~ubuntu/.ssh/authorized_keys` |
   | `LIGHTSAIL_KNOWN_HOSTS` | Output of `ssh-keyscan <static-ip>` |

   To make a dedicated key on the server:

   ```sh
   ssh-keygen -t ed25519 -N "" -f ~/github_deploy -C github-deploy
   cat ~/github_deploy.pub >> ~/.ssh/authorized_keys
   cat ~/github_deploy        # paste into LIGHTSAIL_SSH_KEY, then:
   rm ~/github_deploy ~/github_deploy.pub
   ```

9. **Exotel.** Set the Connect applet's Primary URL to `https://api-sktaxi.greap.in/provider/exotel/<ROUTER_SECRET>/route`, using the server's `ROUTER_SECRET`.

### Checking a deploy

```sh
curl https://api-sktaxi.greap.in/readyz
sudo systemctl status maskline-api maskline-worker
sudo journalctl -u maskline-api -f          # live API logs, including route_decision lines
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
