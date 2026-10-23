"""UUIDv7 primary keys and prefixed public IDs (`ses_…`, `call_…`)."""

import os
import secrets
import time
import uuid
from enum import StrEnum


class IdPrefix(StrEnum):
    SESSION = "ses"
    CALL = "call"
    NUMBER = "num"
    WEBHOOK_ENDPOINT = "whk"
    EVENT = "evt"


def uuid7() -> uuid.UUID:
    """RFC 9562 UUIDv7: 48-bit unix-ms timestamp, then random bits (time-ordered)."""
    ts_ms = time.time_ns() // 1_000_000
    rand = int.from_bytes(os.urandom(10), "big")  # 80 bits; 74 are used
    value = (ts_ms & 0xFFFF_FFFF_FFFF) << 80
    value |= 0x7 << 76  # version
    value |= ((rand >> 68) & 0xFFF) << 64  # rand_a (12 bits)
    value |= 0b10 << 62  # variant
    value |= rand & 0x3FFF_FFFF_FFFF_FFFF  # rand_b (62 bits)
    return uuid.UUID(int=value)


def public_id(prefix: IdPrefix) -> str:
    return f"{prefix}_{secrets.token_urlsafe(16).replace('-', 'x').replace('_', 'y')}"
