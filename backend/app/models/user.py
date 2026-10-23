from datetime import datetime
from enum import StrEnum

from sqlalchemy import Index, LargeBinary, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, CreatedAt, TenantScoped, UUIDPrimaryKey, str_enum


class UserRole(StrEnum):
    OWNER = "owner"
    ADMIN = "admin"
    DEVELOPER = "developer"
    VIEWER = "viewer"

    @property
    def rank(self) -> int:
        return _RANK[self]

    def at_least(self, other: "UserRole") -> bool:
        return self.rank >= other.rank


_RANK = {
    UserRole.VIEWER: 0,
    UserRole.DEVELOPER: 1,
    UserRole.ADMIN: 2,
    UserRole.OWNER: 3,
}


class User(UUIDPrimaryKey, TenantScoped, CreatedAt, Base):
    __tablename__ = "users"
    __table_args__ = (
        UniqueConstraint("tenant_id", "email"),
        Index("ix_users_email", "email"),  # login looks up by email across tenants
    )

    email: Mapped[str] = mapped_column(String(320))  # stored lower-cased
    name: Mapped[str] = mapped_column(String(200))
    password_hash: Mapped[str] = mapped_column(String(255))
    role: Mapped[UserRole] = mapped_column(str_enum(UserRole, "user_role"))
    # Set on 2FA setup; 2FA is on only once `totp_enabled_at` is set (code confirmed).
    totp_secret_enc: Mapped[bytes | None] = mapped_column(LargeBinary)
    totp_enabled_at: Mapped[datetime | None]
    last_login_at: Mapped[datetime | None]

    @property
    def totp_enabled(self) -> bool:
        return self.totp_enabled_at is not None
