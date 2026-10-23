"""Request IDs: accept a well-formed inbound X-Request-Id or mint `req_…`."""

import json
import re
import secrets
from contextvars import ContextVar

import sentry_sdk
import structlog
from starlette.types import ASGIApp, Message, Receive, Scope, Send

HEADER = "x-request-id"
HEADER_B = HEADER.encode()
_VALID = re.compile(r"^[A-Za-z0-9_\-]{8,64}$")
_request_id: ContextVar[str] = ContextVar("request_id", default="")
log = structlog.stdlib.get_logger(__name__)


def new_request_id() -> str:
    return f"req_{secrets.token_hex(12)}"


def get_request_id() -> str:
    return _request_id.get()


class RequestIdMiddleware:
    """Pure ASGI middleware (no BaseHTTPMiddleware overhead on the router hot path).

    Also the last line of defence for unhandled exceptions: it turns them into
    the standard 500 body here, while the request id is still known (Starlette's
    server-error layer runs outside every middleware).
    """

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        inbound = dict(scope["headers"]).get(HEADER_B, b"").decode("latin-1")
        request_id = inbound if _VALID.match(inbound) else new_request_id()
        token = _request_id.set(request_id)
        structlog.contextvars.bind_contextvars(request_id=request_id)

        response_started = False

        async def send_with_id(message: Message) -> None:
            nonlocal response_started
            if message["type"] == "http.response.start":
                response_started = True
                headers = [
                    (k, v)
                    for k, v in message.get("headers", [])
                    if k.lower() != HEADER_B
                ]
                headers.append((HEADER_B, request_id.encode()))
                message["headers"] = headers
            await send(message)

        try:
            await self.app(scope, receive, send_with_id)
        except Exception as exc:
            log.exception("unhandled_error", exc_type=type(exc).__name__)
            sentry_sdk.capture_exception(exc)
            if response_started:
                raise
            body = {
                "error": {
                    "code": "internal_error",
                    "message": "internal server error",
                    "request_id": request_id,
                }
            }
            await send_with_id(
                {
                    "type": "http.response.start",
                    "status": 500,
                    "headers": [(b"content-type", b"application/json")],
                }
            )
            await send_with_id(
                {"type": "http.response.body", "body": json.dumps(body).encode()}
            )
        finally:
            structlog.contextvars.unbind_contextvars("request_id")
            _request_id.reset(token)
