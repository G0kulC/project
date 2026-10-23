"""Application settings, loaded from environment variables (see `.env.example`)."""

from functools import lru_cache
from typing import Literal

from pydantic import Field, SecretStr, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

Env = Literal["local", "test", "staging", "production"]

# Data must stay in India (security checklist, section 12).
ALLOWED_DATA_REGIONS = frozenset({"ap-south-1", "ap-south-2"})


class Settings(BaseSettings):
    # `.env` lives at the repo root; also accept one inside backend/.
    model_config = SettingsConfigDict(
        env_file=("../.env", ".env"), extra="ignore", case_sensitive=False
    )

    app_name: str = "MaskLine"
    env: Env = "local"
    log_level: str = "INFO"

    # One login. Each transaction switches to `app_user` (RLS enforced) or
    # `app_system` (BYPASSRLS) with SET LOCAL ROLE; see app/db/engine.py.
    database_url: str = (
        "postgresql+asyncpg://postgres:postgres@localhost:5432/maskline_v1"
    )
    db_pool_size: int = 10
    db_connect_timeout_s: float = 2.0

    redis_url: str = "redis://127.0.0.1:6379/0"

    jwt_secret: SecretStr = SecretStr("")
    access_token_ttl_s: int = 15 * 60
    refresh_token_ttl_s: int = 7 * 24 * 3600
    login_rate_limit_per_min: int = 5
    # The one platform super admin, created by `python -m app.scripts.create_superadmin`.
    superadmin_email: str = ""
    superadmin_password: SecretStr = SecretStr("")
    superadmin_name: str = "Super Admin"
    signup_rate_limit_per_min: int = 5
    # base64 of 32 random bytes (AES-256-GCM); see app/core/crypto.py.
    field_encryption_key: SecretStr = SecretStr("")
    phone_hash_pepper: SecretStr = SecretStr("")
    api_key_pepper: SecretStr = SecretStr("")

    exotel_account_sid: str = ""
    exotel_api_key: SecretStr = SecretStr("")
    exotel_api_token: SecretStr = SecretStr("")
    exotel_subdomain: str = "api.in.exotel.com"
    router_secret: SecretStr = SecretStr("")
    callback_secret: SecretStr = SecretStr("")
    exotel_allowed_ips: list[str] = Field(default_factory=list)
    public_base_url: str = "http://localhost:8000"

    razorpay_key_id: str = ""
    razorpay_key_secret: SecretStr = SecretStr("")
    razorpay_webhook_secret: SecretStr = SecretStr("")

    s3_endpoint: str = ""
    s3_region: str = "ap-south-1"
    s3_bucket: str = "maskline-recordings"
    s3_access_key: SecretStr = SecretStr("")
    s3_secret_key: SecretStr = SecretStr("")

    sentry_dsn: str = ""
    otel_exporter_otlp_endpoint: str = ""

    cors_origins: list[str] = Field(default_factory=lambda: ["http://localhost:5201"])

    billing_pulse_seconds: int = 60
    default_phone_retention_days: int = 30

    @property
    def is_deployed(self) -> bool:
        return self.env in ("staging", "production")

    @model_validator(mode="after")
    def _check_deployed_config(self) -> "Settings":
        if not self.is_deployed:
            return self
        required = {
            "JWT_SECRET": self.jwt_secret,
            "FIELD_ENCRYPTION_KEY": self.field_encryption_key,
            "PHONE_HASH_PEPPER": self.phone_hash_pepper,
            "API_KEY_PEPPER": self.api_key_pepper,
            "ROUTER_SECRET": self.router_secret,
            "CALLBACK_SECRET": self.callback_secret,
        }
        missing = [
            name for name, value in required.items() if not value.get_secret_value()
        ]
        if missing:
            raise ValueError(
                f"missing required secrets for {self.env}: {', '.join(missing)}"
            )
        if self.s3_region not in ALLOWED_DATA_REGIONS:
            raise ValueError(f"S3_REGION must be one of {sorted(ALLOWED_DATA_REGIONS)}")
        return self


@lru_cache
def get_settings() -> Settings:
    return Settings()
