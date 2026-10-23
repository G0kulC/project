from typing import Annotated

import structlog
from fastapi import Depends, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from app.core.errors import AppError, ErrorCode
from app.models import PlatformAdmin
from app.services.admin import AdminAuthService, PlatformService

_bearer = HTTPBearer(auto_error=False)


def get_admin_auth(request: Request) -> AdminAuthService:
    state = request.app.state
    return AdminAuthService(db=state.db, redis=state.redis, settings=state.settings)


def get_platform(request: Request) -> PlatformService:
    return PlatformService(db=request.app.state.db)


AdminAuthDep = Annotated[AdminAuthService, Depends(get_admin_auth)]
PlatformDep = Annotated[PlatformService, Depends(get_platform)]


async def current_admin(
    creds: Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer)],
    auth: AdminAuthDep,
) -> PlatformAdmin:
    if creds is None:
        raise AppError(ErrorCode.UNAUTHORIZED, "missing bearer token")
    admin = await auth.authenticate_access(creds.credentials)
    structlog.contextvars.bind_contextvars(admin_id=str(admin.id))
    return admin


CurrentAdminDep = Annotated[PlatformAdmin, Depends(current_admin)]
