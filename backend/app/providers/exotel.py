"""Exotel REST client. Exotel specifics (URLs, field names, error shapes) stay
in this file so they're easy to correct against Exotel's docs.

Connect Two Numbers (developer.exotel.com/api/make-a-call-api):
    POST https://<subdomain>/v1/Accounts/<sid>/Calls/connect.json
    form: From (dialled first), To (dialled once From answers), CallerId (ExoPhone)
    auth: HTTP Basic, API key : API token
    200 -> {"Call": {"Sid": "...", "Status": "queued", ...}}
    4xx -> {"RestException": {"Status": 400, "Message": "..."}}
Both people see the ExoPhone as the caller, never each other's number.
"""

import asyncio
from dataclasses import dataclass
from typing import Any

import httpx

from app.core.config import Settings
from app.core.errors import AppError, ErrorCode
from app.core.logging import get_logger

log = get_logger(__name__)

_TIMEOUT = httpx.Timeout(5.0, connect=2.0)
_RETRIES = 2  # on network errors and 5xx only; 4xx means the request itself is wrong


@dataclass(frozen=True)
class ProviderCall:
    sid: str
    status: str


def national(e164: str) -> str:
    """Exotel shows Indian numbers with a 0 trunk prefix (e.g. 02249360261)."""
    return "0" + e164[3:] if e164.startswith("+91") else e164


class ExotelClient:
    def __init__(
        self, settings: Settings, transport: httpx.AsyncBaseTransport | None = None
    ):
        self.settings = settings
        self._client = httpx.AsyncClient(timeout=_TIMEOUT, transport=transport)

    @property
    def configured(self) -> bool:
        s = self.settings
        return bool(
            s.exotel_account_sid
            and s.exotel_api_key.get_secret_value()
            and s.exotel_api_token.get_secret_value()
        )

    async def aclose(self) -> None:
        await self._client.aclose()

    async def connect_two_numbers(
        self, *, first: str, second: str, caller_id: str, time_limit_s: int = 3600
    ) -> ProviderCall:
        if not self.configured:
            # Customers see a neutral message; operators see the fix in the log.
            log.error(
                "exotel_not_configured",
                hint="set EXOTEL_ACCOUNT_SID, EXOTEL_API_KEY and EXOTEL_API_TOKEN, then restart",
            )
            raise AppError(
                ErrorCode.PROVIDER_ERROR,
                "calling is unavailable right now, try again later",
            )
        s = self.settings
        url = f"https://{s.exotel_subdomain}/v1/Accounts/{s.exotel_account_sid}/Calls/connect.json"
        form = {
            "From": first,
            "To": second,
            "CallerId": national(caller_id),
            "CallType": "trans",
            "TimeLimit": str(time_limit_s),
            "TimeOut": "45",
            "Record": "false",
        }
        auth = (
            s.exotel_api_key.get_secret_value(),
            s.exotel_api_token.get_secret_value(),
        )

        resp: httpx.Response | None = None
        for attempt in range(_RETRIES + 1):
            try:
                resp = await self._client.post(url, data=form, auth=auth)
            except httpx.HTTPError as exc:
                log.warning(
                    "exotel_request_failed", attempt=attempt, error=type(exc).__name__
                )
                resp = None
            if resp is not None and resp.status_code < 500:
                break
            if attempt < _RETRIES:
                await asyncio.sleep(0.5 * (attempt + 1))

        if resp is None:
            raise AppError(
                ErrorCode.PROVIDER_ERROR, "could not place the call, try again"
            )
        body = _json(resp)
        if resp.status_code >= 400:
            message = body.get("RestException", {}).get("Message") or resp.text[:200]
            log.warning(
                "exotel_rejected_call", status=resp.status_code, message=message
            )
            raise AppError(
                ErrorCode.PROVIDER_ERROR, f"the call was rejected: {message}"
            )

        call = body.get("Call", {})
        log.info(
            "exotel_call_started", call_sid=call.get("Sid"), status=call.get("Status")
        )
        return ProviderCall(
            sid=str(call.get("Sid", "")), status=str(call.get("Status", "queued"))
        )


def _json(resp: httpx.Response) -> dict[str, Any]:
    try:
        data = resp.json()
    except ValueError:
        return {}
    return data if isinstance(data, dict) else {}
