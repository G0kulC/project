"""Tenant context and the application-layer half of tenant isolation.

The database half is RLS (`app.db.rls`). This half makes a tenant-bound ORM
session add `WHERE tenant_id = :ctx` to every SELECT/UPDATE/DELETE on a
`TenantScoped` model, and stamps or verifies `tenant_id` on insert, so a
missing filter in a service is caught even before RLS would catch it.
"""

import uuid
from dataclasses import dataclass
from enum import StrEnum
from typing import Any

from sqlalchemy import event
from sqlalchemy.orm import ORMExecuteState, Session, with_loader_criteria

from app.db.base import TenantScoped

SESSION_TENANT_KEY = "tenant_id"


class ActorType(StrEnum):
    USER = "user"
    API_KEY = "api_key"
    SYSTEM = "system"
    ADMIN = "admin"  # platform super admin


@dataclass(frozen=True)
class TenantContext:
    """Who is acting, for which tenant. Always derived from credentials
    (JWT or API key), never from a request body."""

    tenant_id: uuid.UUID
    actor_type: ActorType
    actor_id: uuid.UUID


class CrossTenantWriteError(RuntimeError):
    pass


@event.listens_for(Session, "do_orm_execute")
def _scope_queries(state: ORMExecuteState) -> None:
    tenant_id = state.session.info.get(SESSION_TENANT_KEY)
    if tenant_id is None or not (state.is_select or state.is_update or state.is_delete):
        return
    state.statement = state.statement.options(
        with_loader_criteria(
            TenantScoped,
            lambda cls: cls.tenant_id == tenant_id,
            include_aliases=True,
        )
    )


@event.listens_for(Session, "before_flush")
def _stamp_inserts(session: Session, _ctx: Any, _instances: Any) -> None:
    tenant_id = session.info.get(SESSION_TENANT_KEY)
    if tenant_id is None:
        return
    for obj in session.new:
        if not isinstance(obj, TenantScoped):
            continue
        if obj.tenant_id is None:
            obj.tenant_id = tenant_id
        elif obj.tenant_id != tenant_id:
            raise CrossTenantWriteError(
                f"{type(obj).__name__} belongs to another tenant"
            )
