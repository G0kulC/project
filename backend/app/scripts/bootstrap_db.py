"""Create the RLS roles in the DATABASE_URL database: `python -m app.scripts.bootstrap_db`.

Run once per database, connected as a superuser (creating a BYPASSRLS role
needs one). Safe to re-run. The database itself must already exist.

Roles (NOLOGIN: nobody connects as them; the app login switches into them
per transaction with SET LOCAL ROLE):
  app_user   - NOT owner, NOT superuser, NO BYPASSRLS -> RLS applies.
  app_system - BYPASSRLS; router fallback, provider ingest, cross-tenant workers, admin.
The DATABASE_URL user owns the tables (it runs migrations) and is granted both roles.
"""

import asyncio

import asyncpg
from sqlalchemy.engine import make_url

from app.core.config import get_settings
from app.core.logging import configure_logging, get_logger
from app.db.engine import DbRole

log = get_logger(__name__)

ROLE_ATTRS = {
    DbRole.APP: "NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS",
    DbRole.SYSTEM: "NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE BYPASSRLS",
}


def asyncpg_dsn(url: str, database: str | None = None) -> str:
    parsed = make_url(url).set(drivername="postgresql")
    if database is not None:
        parsed = parsed.set(database=database)
    return parsed.render_as_string(hide_password=False)


async def bootstrap(database_url: str) -> None:
    conn = await asyncpg.connect(asyncpg_dsn(database_url))
    try:
        for role, attrs in ROLE_ATTRS.items():
            exists = await conn.fetchval(
                "SELECT 1 FROM pg_roles WHERE rolname = $1", role.value
            )
            await conn.execute(
                f"{'ALTER' if exists else 'CREATE'} ROLE {role.value} {attrs}"
            )
            await conn.execute(f"GRANT {role.value} TO CURRENT_USER")

        await conn.execute(
            """
            REVOKE CREATE ON SCHEMA public FROM PUBLIC;
            GRANT USAGE ON SCHEMA public TO app_user, app_system;
            -- Tables created by the owner (migrations) are usable by both roles.
            -- Narrower grants (e.g. append-only wallet_ledger) are set in migrations.
            ALTER DEFAULT PRIVILEGES IN SCHEMA public
              GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO app_user, app_system;
            ALTER DEFAULT PRIVILEGES IN SCHEMA public
              GRANT USAGE, SELECT ON SEQUENCES TO app_user, app_system;
            """
        )
    finally:
        await conn.close()


def main() -> None:
    configure_logging(json=False)
    url = get_settings().database_url
    asyncio.run(bootstrap(url))
    log.info("database_bootstrapped", database=make_url(url).database)


if __name__ == "__main__":
    main()
