from fastapi import APIRouter, Depends, Request, Response, status

from app.api.deps import AuthDep, CurrentUserDep, client_ip, require_csrf_header
from app.core.rate_limit import enforce_fixed_window
from app.schemas.auth import (
    LoginRequest,
    MeOut,
    MfaLoginRequest,
    MfaRequiredOut,
    SessionOut,
    SignupRequest,
    TenantOut,
    TotpCodeRequest,
    TotpSetupOut,
    UserOut,
)
from app.services.auth import IssuedSession, MfaChallenge

router = APIRouter(prefix="/auth", tags=["dashboard: auth"])

REFRESH_COOKIE = "ml_refresh"
REFRESH_COOKIE_PATH = "/dashboard/auth"


def _session_response(
    response: Response, request: Request, issued: IssuedSession
) -> SessionOut:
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
    return SessionOut(
        access_token=issued.access_token,
        expires_in=settings.access_token_ttl_s,
        user=UserOut.model_validate(issued.user),
        tenant=TenantOut.model_validate(issued.tenant),
    )


async def _limit(request: Request, action: str, limit: int) -> None:
    key = f"rl:{action}:{client_ip(request)}"
    await enforce_fixed_window(request.app.state.redis, key, limit=limit, window_s=60)


@router.post("/signup", status_code=status.HTTP_201_CREATED)
async def signup(
    body: SignupRequest,
    request: Request,
    response: Response,
    auth: AuthDep,
) -> SessionOut:
    await _limit(
        request, "signup", request.app.state.settings.signup_rate_limit_per_min
    )
    return _session_response(response, request, await auth.signup(body))


@router.post("/login")
async def login(
    body: LoginRequest,
    request: Request,
    response: Response,
    auth: AuthDep,
) -> SessionOut | MfaRequiredOut:
    await _limit(request, "login", request.app.state.settings.login_rate_limit_per_min)
    result = await auth.login(body)
    if isinstance(result, MfaChallenge):
        return MfaRequiredOut(mfa_token=result.mfa_token)
    return _session_response(response, request, result)


@router.post("/login/2fa")
async def login_2fa(
    body: MfaLoginRequest,
    request: Request,
    response: Response,
    auth: AuthDep,
) -> SessionOut:
    await _limit(request, "login", request.app.state.settings.login_rate_limit_per_min)
    return _session_response(
        response, request, await auth.complete_mfa(body.mfa_token, body.code)
    )


@router.post("/refresh", dependencies=[Depends(require_csrf_header)])
async def refresh(request: Request, response: Response, auth: AuthDep) -> SessionOut:
    token = request.cookies.get(REFRESH_COOKIE, "")
    return _session_response(response, request, await auth.refresh(token))


@router.post(
    "/logout",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(require_csrf_header)],
)
async def logout(request: Request, response: Response, auth: AuthDep) -> None:
    await auth.logout(request.cookies.get(REFRESH_COOKIE))
    response.delete_cookie(REFRESH_COOKIE, path=REFRESH_COOKIE_PATH)


@router.get("/me")
async def me(cu: CurrentUserDep) -> MeOut:
    return MeOut(
        user=UserOut.model_validate(cu.user), tenant=TenantOut.model_validate(cu.tenant)
    )


@router.post("/2fa/setup")
async def totp_setup(
    cu: CurrentUserDep,
    auth: AuthDep,
) -> TotpSetupOut:
    secret, uri = await auth.totp_setup(cu.user)
    return TotpSetupOut(secret=secret, otpauth_uri=uri)


@router.post("/2fa/enable", status_code=status.HTTP_204_NO_CONTENT)
async def totp_enable(
    body: TotpCodeRequest,
    cu: CurrentUserDep,
    auth: AuthDep,
) -> None:
    await auth.totp_enable(cu.user, body.code)


@router.post("/2fa/disable", status_code=status.HTTP_204_NO_CONTENT)
async def totp_disable(
    body: TotpCodeRequest,
    cu: CurrentUserDep,
    auth: AuthDep,
) -> None:
    await auth.totp_disable(cu.user, body.code)
