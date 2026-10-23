from datetime import datetime

from sqlalchemy import String
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, CreatedAt, UUIDPrimaryKey


class PlatformAdmin(UUIDPrimaryKey, CreatedAt, Base):
    """MaskLine's own operator (super admin), outside every tenant.

    Created only by `python -m app.scripts.create_superadmin` from SUPERADMIN_*
    settings. `app_user` has no privileges on this table; only `app_system`
    (via `system_session()`) can read it.
    """

    __tablename__ = "platform_admins"

    email: Mapped[str] = mapped_column(String(320), unique=True)  # lower-cased
    name: Mapped[str] = mapped_column(String(200))
    password_hash: Mapped[str] = mapped_column(String(255))
    last_login_at: Mapped[datetime | None]
    updated_at: Mapped[datetime | None]
