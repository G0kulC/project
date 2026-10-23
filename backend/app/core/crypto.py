"""Field encryption (AES-256-GCM) and keyed hashing for lookups.

Ciphertext layout: version byte | 12-byte nonce | ciphertext+tag. The version
byte leaves room for key rotation (and KMS-managed keys later).
"""

import base64
import hashlib
import hmac
import os
from functools import lru_cache

from cryptography.hazmat.primitives.ciphers.aead import AESGCM

_VERSION = b"\x01"
_NONCE_BYTES = 12


class FieldCipher:
    def __init__(self, key_b64: str) -> None:
        if not key_b64:
            raise RuntimeError("FIELD_ENCRYPTION_KEY is not set")
        key = base64.b64decode(key_b64)
        if len(key) != 32:
            raise RuntimeError(
                "FIELD_ENCRYPTION_KEY must be base64 of exactly 32 bytes"
            )
        self._aead = AESGCM(key)

    def encrypt(self, plaintext: str, *, context: str) -> bytes:
        """`context` (e.g. "users.totp_secret") is bound as associated data, so a
        ciphertext copied into another column fails to decrypt."""
        nonce = os.urandom(_NONCE_BYTES)
        sealed = self._aead.encrypt(nonce, plaintext.encode(), context.encode())
        return _VERSION + nonce + sealed

    def decrypt(self, blob: bytes, *, context: str) -> str:
        if blob[:1] != _VERSION:
            raise ValueError("unknown ciphertext version")
        nonce, sealed = blob[1 : 1 + _NONCE_BYTES], blob[1 + _NONCE_BYTES :]
        return self._aead.decrypt(nonce, sealed, context.encode()).decode()


@lru_cache
def get_cipher(key_b64: str) -> FieldCipher:
    return FieldCipher(key_b64)


def keyed_hash(pepper: str, value: str) -> str:
    """HMAC-SHA256 hex digest; used for phone_hash and API-key hashes."""
    return hmac.new(pepper.encode(), value.encode(), hashlib.sha256).hexdigest()
