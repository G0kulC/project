"""Phone numbers: everything inside the system is E.164 (`+919812345678`).

Exotel and users send numbers in many shapes (`09812345678`, `9812345678`,
`+91 98123 45678`); `to_e164` normalises them with India as the default region.
"""

import phonenumbers
from phonenumbers import NumberParseException, PhoneNumberType

from app.core.errors import AppError, ErrorCode

DEFAULT_REGION = "IN"


def to_e164(raw: str, *, region: str = DEFAULT_REGION) -> str | None:
    """Best-effort normalisation; None if it isn't a valid number."""
    try:
        parsed = phonenumbers.parse(raw.strip(), region)
    except NumberParseException:
        return None
    if not phonenumbers.is_valid_number(parsed):
        return None
    return phonenumbers.format_number(parsed, phonenumbers.PhoneNumberFormat.E164)


def require_indian_mobile(raw: str) -> str:
    """Participants must be Indian mobiles in v1 (spec section 6)."""
    try:
        parsed = phonenumbers.parse(raw.strip(), DEFAULT_REGION)
    except NumberParseException:
        parsed = None
    if (
        parsed is None
        or not phonenumbers.is_valid_number(parsed)
        or parsed.country_code != 91
        or phonenumbers.number_type(parsed) != PhoneNumberType.MOBILE
    ):
        raise AppError(
            ErrorCode.INVALID_PHONE, f"{_mask(raw)} is not a valid Indian mobile number"
        )
    return phonenumbers.format_number(parsed, phonenumbers.PhoneNumberFormat.E164)


def last4(e164: str) -> str:
    return e164[-4:]


def _mask(raw: str) -> str:
    digits = "".join(c for c in raw if c.isdigit())
    return f"…{digits[-4:]}" if len(digits) >= 4 else "number"
