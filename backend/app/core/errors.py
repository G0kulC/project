"""The single error shape: {"error": {"code", "message", "request_id"}}."""

from collections.abc import Mapping
from enum import StrEnum
from typing import Any

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.core.logging import get_logger
from app.core.request_id import get_request_id

log = get_logger(__name__)


class ErrorCode(StrEnum):
    INVALID_REQUEST = "invalid_request"
    INVALID_PHONE = "invalid_phone"
    UNAUTHORIZED = "unauthorized"
    FORBIDDEN = "forbidden"
    NOT_FOUND = "not_found"
    SESSION_EXPIRED = "session_expired"
    SESSION_CLOSED = "session_closed"
    MAX_CALLS_REACHED = "max_calls_reached"
    NUMBER_POOL_EXHAUSTED = "number_pool_exhausted"
    INSUFFICIENT_BALANCE = "insufficient_balance"
    LIVE_MODE_DISABLED = "live_mode_disabled"
    RATE_LIMITED = "rate_limited"
    PROVIDER_ERROR = "provider_error"
    IDEMPOTENCY_CONFLICT = "idempotency_conflict"
    WORKSPACE_REQUIRED = "workspace_required"
    INTERNAL_ERROR = "internal_error"


DEFAULT_STATUS: dict[ErrorCode, int] = {
    ErrorCode.INVALID_REQUEST: 400,
    ErrorCode.INVALID_PHONE: 400,
    ErrorCode.UNAUTHORIZED: 401,
    ErrorCode.FORBIDDEN: 403,
    ErrorCode.NOT_FOUND: 404,
    ErrorCode.SESSION_EXPIRED: 409,
    ErrorCode.SESSION_CLOSED: 409,
    ErrorCode.MAX_CALLS_REACHED: 409,
    ErrorCode.NUMBER_POOL_EXHAUSTED: 409,
    ErrorCode.INSUFFICIENT_BALANCE: 402,
    ErrorCode.LIVE_MODE_DISABLED: 403,
    ErrorCode.RATE_LIMITED: 429,
    ErrorCode.PROVIDER_ERROR: 502,
    ErrorCode.IDEMPOTENCY_CONFLICT: 409,
    ErrorCode.WORKSPACE_REQUIRED: 400,
    ErrorCode.INTERNAL_ERROR: 500,
}

_HTTP_STATUS_CODES: dict[int, ErrorCode] = {
    400: ErrorCode.INVALID_REQUEST,
    401: ErrorCode.UNAUTHORIZED,
    403: ErrorCode.FORBIDDEN,
    404: ErrorCode.NOT_FOUND,
    405: ErrorCode.INVALID_REQUEST,
    429: ErrorCode.RATE_LIMITED,
}


class AppError(Exception):
    def __init__(
        self,
        code: ErrorCode,
        message: str,
        *,
        status_code: int | None = None,
        headers: dict[str, str] | None = None,
    ) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.status_code = status_code or DEFAULT_STATUS[code]
        self.headers = headers


def error_body(code: ErrorCode | str, message: str) -> dict[str, Any]:
    return {
        "error": {"code": str(code), "message": message, "request_id": get_request_id()}
    }


def error_response(
    code: ErrorCode,
    message: str,
    status_code: int,
    headers: Mapping[str, str] | None = None,
) -> JSONResponse:
    return JSONResponse(
        error_body(code, message), status_code=status_code, headers=headers
    )


async def _app_error_handler(_request: Request, exc: Exception) -> JSONResponse:
    if not isinstance(exc, AppError):  # pragma: no cover - registration guarantees it
        raise exc
    return error_response(exc.code, exc.message, exc.status_code, exc.headers)


async def _validation_error_handler(_request: Request, exc: Exception) -> JSONResponse:
    if not isinstance(
        exc, RequestValidationError
    ):  # pragma: no cover - registration guarantees it
        raise exc
    first = exc.errors()[0] if exc.errors() else {}
    loc = ".".join(str(p) for p in first.get("loc", ()) if p != "body")
    message = (
        f"{loc}: {first.get('msg', 'invalid value')}" if loc else "invalid request"
    )
    return error_response(ErrorCode.INVALID_REQUEST, message, 400)


async def _http_error_handler(_request: Request, exc: Exception) -> JSONResponse:
    if not isinstance(
        exc, StarletteHTTPException
    ):  # pragma: no cover - registration guarantees it
        raise exc
    code = _HTTP_STATUS_CODES.get(exc.status_code, ErrorCode.INVALID_REQUEST)
    if exc.status_code >= 500:
        code = ErrorCode.INTERNAL_ERROR
    return error_response(code, str(exc.detail), exc.status_code, exc.headers)


def register_error_handlers(app: FastAPI) -> None:
    app.add_exception_handler(AppError, _app_error_handler)
    app.add_exception_handler(RequestValidationError, _validation_error_handler)
    app.add_exception_handler(StarletteHTTPException, _http_error_handler)
    # Unhandled exceptions become 500s in RequestIdMiddleware (keeps the request id).
