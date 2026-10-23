"""One database login; per-transaction roles.

The app connects with DATABASE_URL, whose user owns the tables and runs
migrations. Every request transaction drops to a narrower role with
`SET LOCAL ROLE`, which Postgres undoes automatically at COMMIT/ROLLBACK, so
pooled connections never leak a role:

- `app_user`: RLS applies. All tenant-scoped work.
- `app_system`: BYPASSRLS. Only via `system_session()`, so its use stays greppable:
  router fallback, provider ingest, cross-tenant workers, super-admin.
"""

import uuid
from collections.abc import AsyncIterator
from contextlib import AbstractAsyncContextManager, asynccontextmanager
from dataclasses import dataclass
from enum import StrEnum

from sqlalchemy import text
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)

from app.core.config import Settings
from app.db.tenant import SESSION_TENANT_KEY


class DbRole(StrEnum):
    APP = "app_user"
    SYSTEM = "app_system"


@dataclass
class Database:
    engine: AsyncEngine
    sessionmaker: async_sessionmaker[AsyncSession]

    @classmethod
    def from_settings(cls, settings: Settings) -> "Database":
        engine = create_async_engine(
            settings.database_url,
            pool_size=settings.db_pool_size,
            pool_pre_ping=True,
            connect_args={"timeout": settings.db_connect_timeout_s},
        )
        return cls(
            engine=engine,
            sessionmaker=async_sessionmaker(engine, expire_on_commit=False),
        )

    @asynccontextmanager
    async def _transaction(self, role: DbRole) -> AsyncIterator[AsyncSession]:
        async with self.sessionmaker() as session, session.begin():
            # `role` is an enum member, never user input.
            await session.execute(text(f"SET LOCAL ROLE {role.value}"))
            yield session

    @asynccontextmanager
    async def tenant_session(self, tenant_id: uuid.UUID) -> AsyncIterator[AsyncSession]:
        """Transaction as `app_user` bound to one tenant: RLS sees only that
        tenant's rows, and ORM queries on tenant tables are filtered too."""
        async with self._transaction(DbRole.APP) as session:
            await session.execute(
                text("SELECT set_config('app.tenant_id', :tid, true)"),
                {"tid": str(tenant_id)},
            )
            session.info[SESSION_TENANT_KEY] = tenant_id
            yield session

    def app_session(self) -> AbstractAsyncContextManager[AsyncSession]:
        """Transaction as `app_user` with no tenant: RLS hides every tenant row."""
        return self._transaction(DbRole.APP)

    def system_session(self) -> AbstractAsyncContextManager[AsyncSession]:
        """Transaction as `app_system` (BYPASSRLS). Keep call sites few and deliberate."""
        return self._transaction(DbRole.SYSTEM)

    async def ping(self) -> None:
        async with self.engine.connect() as conn:
            await conn.execute(text("SELECT 1"))

    async def dispose(self) -> None:
        await self.engine.dispose()
