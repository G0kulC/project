"""Importing this package registers every model on `Base.metadata` (Alembic relies on it)."""

from app.models.audit import AuditLog
from app.models.masking import (
    MaskedSession,
    NumberStatus,
    Participant,
    SessionStatus,
    VirtualNumber,
)
from app.models.platform_admin import PlatformAdmin
from app.models.tenant import KycStatus, Tenant, TenantStatus
from app.models.user import User, UserRole

__all__ = [
    "AuditLog",
    "KycStatus",
    "MaskedSession",
    "NumberStatus",
    "Participant",
    "PlatformAdmin",
    "SessionStatus",
    "Tenant",
    "TenantStatus",
    "User",
    "UserRole",
    "VirtualNumber",
]
