"""Exotel callbacks. Everything Exotel-specific (parameter names, response
shape) lives here so it is easy to correct against Exotel's docs.

Connect applet "dynamic URL" (support.exotel.com, article 3000096873):
- Exotel sends GET with query params incl. CallSid, CallFrom/From (caller),
  CallTo/To (the ExoPhone that was dialled).
- We answer 200 application/json: {"destination": {"numbers": ["+91..."]}, ...}.
  By default Exotel shows the dialled ExoPhone as caller ID, so neither side
  sees the other's real number.
- An empty `numbers` list means "nobody to connect"; Exotel then continues the
  flow (e.g. a "number not in service" greeting applet you place after Connect).
"""

import hmac
import time
from urllib.parse import parse_qsl

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse
from prometheus_client import Histogram

from app.core.errors import AppError, ErrorCode
from app.core.logging import get_logger
from app.services.routing import RoutingMap

router = APIRouter(
    prefix="/provider/exotel", tags=["provider: exotel"], include_in_schema=False
)
log = get_logger(__name__)

ROUTE_LATENCY = Histogram(
    "router_decision_seconds",
    "Time to answer Exotel's routing request",
    ["result"],
    buckets=(0.002, 0.005, 0.01, 0.025, 0.05, 0.1, 0.15, 0.25, 0.5),
)


def _check_secret(request: Request, secret: str) -> None:
    expected = request.app.state.settings.router_secret.get_secret_value()
    if not expected or not hmac.compare_digest(secret, expected):
        # Indistinguishable from an unknown path.
        raise AppError(ErrorCode.NOT_FOUND, "Not Found")


async def _params(request: Request) -> dict[str, str]:
    """Exotel sends GET query params; a POST with a URL-encoded body also works."""
    params = dict(request.query_params)
    if request.method == "POST":
        params.update(parse_qsl((await request.body()).decode("utf-8", "replace")))
    return params


@router.api_route("/{secret}/route", methods=["GET", "POST"])
async def route_call(secret: str, request: Request) -> JSONResponse:
    start = time.perf_counter()
    _check_secret(request, secret)
    params = await _params(request)
    caller = params.get("CallFrom") or params.get("From") or ""
    dialled = params.get("CallTo") or params.get("To") or ""

    routing = RoutingMap(
        redis=request.app.state.redis, settings=request.app.state.settings
    )
    decision = await routing.resolve(caller=caller, virtual=dialled)

    if decision.target_e164 is None:
        body: dict[str, object] = {"destination": {"numbers": []}}
        result = "no_session"
    else:
        body = {
            "fetch_after_attempt": False,
            "destination": {"numbers": [decision.target_e164]},
            "record": False,
            "max_ringing_duration": 45,
            "max_conversation_duration": 3600,
        }
        result = "connected"

    elapsed = time.perf_counter() - start
    ROUTE_LATENCY.labels(result).observe(elapsed)
    log.info(
        "route_decision",
        call_sid=params.get("CallSid"),
        caller=caller,  # redacted to last 4 digits by the logging pipeline
        dialled=dialled,
        result=result,
        session_id=decision.session_id,
        tenant_id=decision.tenant_id,
        ms=round(elapsed * 1000, 2),
    )
    return JSONResponse(body)
