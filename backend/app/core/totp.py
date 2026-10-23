"""RFC 6238 TOTP (SHA-1, 30 s steps, 6 digits), as used by authenticator apps."""

import base64
import hashlib
import hmac
import os
import struct
import time
from urllib.parse import quote, urlencode

STEP_S = 30
DIGITS = 6


def generate_secret() -> str:
    return base64.b32encode(os.urandom(20)).decode().rstrip("=")


def _code(secret: str, counter: int) -> str:
    key = base64.b32decode(secret + "=" * (-len(secret) % 8))
    digest = hmac.new(key, struct.pack(">Q", counter), hashlib.sha1).digest()
    offset = digest[-1] & 0x0F
    value = struct.unpack(">I", digest[offset : offset + 4])[0] & 0x7FFF_FFFF
    return str(value % 10**DIGITS).zfill(DIGITS)


def code_at(secret: str, at: float | None = None) -> str:
    return _code(secret, int((time.time() if at is None else at) // STEP_S))


def match_counter(
    secret: str, code: str, *, at: float | None = None, window: int = 1
) -> int | None:
    """Return the time-step counter the code matches (±`window` steps), else None.

    Callers store the returned counter and reject codes at or below it, which
    stops a code from being replayed within its validity window.
    """
    now = int((time.time() if at is None else at) // STEP_S)
    for counter in range(now - window, now + window + 1):
        if hmac.compare_digest(_code(secret, counter), code):
            return counter
    return None


def provisioning_uri(secret: str, *, account: str, issuer: str) -> str:
    label = quote(f"{issuer}:{account}")
    query = urlencode(
        {"secret": secret, "issuer": issuer, "digits": DIGITS, "period": STEP_S}
    )
    return f"otpauth://totp/{label}?{query}"
