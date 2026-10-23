"""FastAPI app factory."""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from prometheus_client import make_asgi_app
from redis.asyncio import Redis

from app.api import admin, dashboard, health
from app.api.provider import exotel
from app.core.config import Settings, get_settings
from app.core.errors import register_error_handlers
from app.core.logging import configure_logging, get_logger
from app.core.observability import MetricsMiddleware, setup_sentry, setup_tracing
from app.core.request_id import RequestIdMiddleware
from app.db.engine import Database
from app.providers.exotel import ExotelClient

log = get_logger(__name__)


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or get_settings()
    configure_logging(settings.log_level, json=settings.env != "local")
    setup_sentry(settings)

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        app.state.db = Database.from_settings(settings)
        app.state.redis = Redis.from_url(settings.redis_url, decode_responses=True)
        app.state.exotel = ExotelClient(settings)
        log.info("startup", env=settings.env)
        try:
            yield
        finally:
            await app.state.exotel.aclose()
            await app.state.redis.aclose()
            await app.state.db.dispose()

    app = FastAPI(
        title=f"{settings.app_name} API",
        version="1.0.0",
        lifespan=lifespan,
        openapi_url="/v1/openapi.json",
        docs_url="/docs",
        redoc_url=None,
    )
    app.state.settings = settings

    register_error_handlers(app)
    app.include_router(health.router)
    app.include_router(dashboard.router)
    app.include_router(admin.router)
    app.include_router(exotel.router)
    app.mount("/metrics", make_asgi_app())

    # Starlette runs middleware outermost-last: request id wraps everything.
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
        expose_headers=["X-Request-Id"],
    )
    app.add_middleware(MetricsMiddleware)
    app.add_middleware(RequestIdMiddleware)
    setup_tracing(app, settings)
    return app
