"""Virtual numbers (the shared ExoPhone pool) and masked sessions ("bookings")."""

import uuid
from datetime import datetime
from enum import StrEnum
from typing import Any

from sqlalchemy import ForeignKey, LargeBinary, String
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, CreatedAt, TenantScoped, UUIDPrimaryKey, str_enum


class NumberStatus(StrEnum):
    ACTIVE = "active"
    DISABLED = "disabled"


class VirtualNumber(UUIDPrimaryKey, CreatedAt, Base):
    """An ExoPhone in the shared pool. Platform-owned, managed by the super admin.
    `app_user` may read the pool (to allocate) but not change it."""

    __tablename__ = "virtual_numbers"

    e164: Mapped[str] = mapped_column(String(16), unique=True)
    provider: Mapped[str] = mapped_column(String(32), default="exotel")
    label: Mapped[str | None] = mapped_column(String(100))
    status: Mapped[NumberStatus] = mapped_column(
        str_enum(NumberStatus, "number_status"), default=NumberStatus.ACTIVE
    )


class SessionStatus(StrEnum):
    ACTIVE = "active"
    CLOSED = "closed"


class MaskedSession(UUIDPrimaryKey, TenantScoped, CreatedAt, Base):
    """Two people who may call each other through one virtual number until expiry."""

    __tablename__ = "sessions"

    public_id: Mapped[str] = mapped_column(String(40), unique=True)
    virtual_number_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("virtual_numbers.id")
    )
    status: Mapped[SessionStatus] = mapped_column(
        str_enum(SessionStatus, "session_status"), default=SessionStatus.ACTIVE
    )
    expires_at: Mapped[datetime]
    closed_at: Mapped[datetime | None]
    # `metadata` is reserved on declarative classes, hence the attribute name.
    details: Mapped[dict[str, Any]] = mapped_column("metadata", default=dict)


class Participant(UUIDPrimaryKey, TenantScoped, CreatedAt, Base):
    __tablename__ = "participants"

    session_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("sessions.id", ondelete="CASCADE"), index=True
    )
    role: Mapped[str] = mapped_column(String(32))
    phone_enc: Mapped[bytes | None] = mapped_column(
        LargeBinary
    )  # AES-GCM; nulled by retention
    phone_hash: Mapped[str] = mapped_column(String(64), index=True)
    phone_last4: Mapped[str] = mapped_column(String(4))
