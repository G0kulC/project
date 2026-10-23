import uuid
from typing import Any

from sqlalchemy import Index, String
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, CreatedAt, TenantScoped, UUIDPrimaryKey, str_enum
from app.db.tenant import ActorType


class AuditLog(UUIDPrimaryKey, TenantScoped, CreatedAt, Base):
    """Who did what to a tenant. Append-only: no role may UPDATE or DELETE rows."""

    __tablename__ = "audit_log"
    __table_args__ = (
        Index("ix_audit_log_tenant_id_created_at", "tenant_id", "created_at"),
    )

    actor_type: Mapped[ActorType] = mapped_column(
        str_enum(ActorType, "audit_actor_type")
    )
    actor_id: Mapped[uuid.UUID | None]
    action: Mapped[str] = mapped_column(String(64))
    target_type: Mapped[str] = mapped_column(String(32))
    target_id: Mapped[str] = mapped_column(String(64))
    ip: Mapped[str | None] = mapped_column(String(64))
    # `metadata` is reserved on declarative classes, hence the attribute name.
    details: Mapped[dict[str, Any]] = mapped_column("metadata", default=dict)
