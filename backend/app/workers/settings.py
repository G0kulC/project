"""ARQ worker entrypoint: `arq app.workers.settings.WorkerSettings`."""

from typing import Any, ClassVar

from arq.connections import RedisSettings

from app.core.config import get_settings
from app.core.logging import configure_logging, get_logger

log = get_logger(__name__)
_settings = get_settings()


async def startup(ctx: dict[str, Any]) -> None:
    configure_logging(_settings.log_level, json=_settings.env != "local")
    log.info("worker_startup", env=_settings.env)


async def shutdown(ctx: dict[str, Any]) -> None:
    log.info("worker_shutdown")


async def ping(ctx: dict[str, Any]) -> str:
    """No-op task used by health checks and smoke tests."""
    return "pong"


class WorkerSettings:
    functions: ClassVar[list[Any]] = [ping]
    on_startup = startup
    on_shutdown = shutdown
    redis_settings = RedisSettings.from_dsn(_settings.redis_url)
    max_jobs = 50
    job_timeout = 60
