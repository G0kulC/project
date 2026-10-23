"""structlog JSON logging with redaction of phone numbers and API keys."""

import logging
import re
import sys
from collections.abc import Mapping, MutableMapping
from typing import Any

import structlog

# E.164 (+ followed by 8-15 digits), and Indian mobiles written bare
# (9812345678) or with the trunk prefix Exotel uses (09812345678).
# Word boundaries keep digit runs inside IDs (UUIDs, SIDs) intact.
_PHONE_RE = re.compile(r"\+\d{8,15}(?!\d)|(?<![\w.])0?[6-9]\d{9}(?!\w|\.\d)")
_API_KEY_RE = re.compile(r"\b(sk_(?:test|live)_)[A-Za-z0-9]+")
# Provider callback URLs carry a secret path token: /provider/exotel/<secret>/route
_PROVIDER_SECRET_RE = re.compile(r"(/provider/[a-z]+/)[^/\s?]+")


def _mask_phone(match: re.Match[str]) -> str:
    value = match.group(0)
    return "*" * (len(value) - 4) + value[-4:]


def redact(text: str) -> str:
    text = _PHONE_RE.sub(_mask_phone, text)
    text = _API_KEY_RE.sub(r"\1****", text)
    return _PROVIDER_SECRET_RE.sub(r"\1***", text)


def _redact_value(value: Any) -> Any:
    if isinstance(value, str):
        return redact(value)
    if isinstance(value, Mapping):
        return {k: _redact_value(v) for k, v in value.items()}
    if isinstance(value, list | tuple | set):
        return type(value)(_redact_value(v) for v in value)
    return value


def redact_processor(
    _logger: Any, _method: str, event_dict: MutableMapping[str, Any]
) -> MutableMapping[str, Any]:
    for key, value in event_dict.items():
        event_dict[key] = _redact_value(value)
    return event_dict


def configure_logging(level: str = "INFO", *, json: bool = True) -> None:
    shared: list[structlog.types.Processor] = [
        structlog.contextvars.merge_contextvars,
        structlog.stdlib.add_log_level,
        structlog.stdlib.add_logger_name,
        structlog.processors.TimeStamper(fmt="iso", utc=True),
        structlog.processors.format_exc_info,
        redact_processor,  # last before rendering, so exceptions are redacted too
    ]
    renderer: structlog.types.Processor = (
        structlog.processors.JSONRenderer() if json else structlog.dev.ConsoleRenderer()
    )

    structlog.configure(
        processors=[*shared, structlog.stdlib.ProcessorFormatter.wrap_for_formatter],
        logger_factory=structlog.stdlib.LoggerFactory(),
        wrapper_class=structlog.stdlib.BoundLogger,
        cache_logger_on_first_use=True,
    )

    # Route stdlib logs (uvicorn, sqlalchemy, arq) through the same pipeline.
    handler = logging.StreamHandler(sys.stdout)
    handler.setFormatter(
        structlog.stdlib.ProcessorFormatter(
            foreign_pre_chain=shared,
            processors=[
                structlog.stdlib.ProcessorFormatter.remove_processors_meta,
                renderer,
            ],
        )
    )
    root = logging.getLogger()
    root.handlers = [handler]
    root.setLevel(level.upper())
    for name in ("uvicorn", "uvicorn.error", "uvicorn.access"):
        logging.getLogger(name).handlers = []
        logging.getLogger(name).propagate = True


def get_logger(name: str | None = None) -> structlog.stdlib.BoundLogger:
    return structlog.stdlib.get_logger(name)
