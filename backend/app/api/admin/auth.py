from fastapi import APIRouter, Depends, Request, Response, status

from app.api.admin.deps import AdminAuthDep, CurrentAdminDep
from app.api.deps import client_ip, require_csrf_header
from app.core.rate_limit import enforce_fixed_window
from app.schemas.admin import AdminLoginRequest, AdminOut, AdminSessionOut
from app.services.admin import IssuedAdminSession

router = APIRouter(prefix="/auth", tags=["admin: auth"])

REFRESH_COOKIE = "ml_admin_refresh"
REFRESH_COOKIE_PATH = "/admin/api/auth"


def _session_response(
    response: Response, request: Request, issued: IssuedAdminSession
) -> AdminSessionOut:
    settings = request.app.state.settings
    response.set_cookie(
        REFRESH_COOKIE,
        issued.refresh_token,
        max_age=settings.refresh_token_ttl_s,
        path=REFRESH_COOKIE_PATH,
        httponly=True,
        secure=settings.is_deployed,
        samesite="strict",
    )
    return AdminSessionOut(
        access_token=issued.access_token,
        expires_in=settings.access_token_ttl_s,
        admin=AdminOut.model_validate(issued.admin),
    )


@router.post("/login")
async def login(
    body: AdminLoginRequest, request: Request, response: Response, auth: AdminAuthDep
) -> AdminSessionOut:
    await enforce_fixed_window(
        request.app.state.redis,
        f"rl:admin_login:{client_ip(request)}",
        limit=request.app.state.settings.login_rate_limit_per_min,
        window_s=60,
    )
    issued = await auth.login(body.email, body.password)
    return _session_response(response, request, issued)


@router.post("/refresh", dependencies=[Depends(require_csrf_header)])
async def refresh(
    request: Request, response: Response, auth: AdminAuthDep
) -> AdminSessionOut:
    issued = await auth.refresh(request.cookies.get(REFRESH_COOKIE, ""))
    return _session_response(response, request, issued)


@router.post(
    "/logout",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(require_csrf_header)],
)
async def logout(request: Request, response: Response, auth: AdminAuthDep) -> None:
    await auth.logout(request.cookies.get(REFRESH_COOKIE))
    response.delete_cookie(REFRESH_COOKIE, path=REFRESH_COOKIE_PATH)


@router.get("/me")
async def me(admin: CurrentAdminDep) -> AdminOut:
    return AdminOut.model_validate(admin)
