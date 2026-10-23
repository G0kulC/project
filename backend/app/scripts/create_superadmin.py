"""Create (or reset) the platform super admin from .env:

    python -m app.scripts.create_superadmin

Reads SUPERADMIN_EMAIL, SUPERADMIN_PASSWORD and optionally SUPERADMIN_NAME.
Run it after `alembic upgrade head`. Re-running is safe: an existing admin with
that email gets its name and password reset to the current .env values.
"""

import asyncio
import sys

from email_validator import EmailNotValidError, validate_email

from app.core.config import Settings, get_settings
from app.core.logging import configure_logging, get_logger
from app.db.engine import Database
from app.services.admin import upsert_superadmin

log = get_logger(__name__)
MIN_PASSWORD_LENGTH = 12


def _validated(settings: Settings) -> tuple[str, str]:
    email = settings.superadmin_email.strip()
    password = settings.superadmin_password.get_secret_value()
    if not email or not password:
        raise SystemExit("Set SUPERADMIN_EMAIL and SUPERADMIN_PASSWORD in .env first.")
    try:
        email = validate_email(email, check_deliverability=False).normalized
    except EmailNotValidError as exc:
        raise SystemExit(f"SUPERADMIN_EMAIL is not a valid email: {exc}") from None
    if len(password) < MIN_PASSWORD_LENGTH:
        raise SystemExit(
            f"SUPERADMIN_PASSWORD must be at least {MIN_PASSWORD_LENGTH} characters."
        )
    return email, password


async def _run(settings: Settings) -> bool:
    email, password = _validated(settings)
    db = Database.from_settings(settings)
    try:
        return await upsert_superadmin(
            db, email=email, password=password, name=settings.superadmin_name.strip()
        )
    finally:
        await db.dispose()


def main() -> None:
    configure_logging(json=False)
    settings = get_settings()
    created = asyncio.run(_run(settings))
    action = "created" if created else "updated (password reset from .env)"
    log.info(
        "superadmin_ready",
        email=settings.superadmin_email.strip().lower(),
        result=action,
    )
    print(
        f"Super admin {action}: {settings.superadmin_email.strip().lower()}",
        file=sys.stderr,
    )


if __name__ == "__main__":
    main()
