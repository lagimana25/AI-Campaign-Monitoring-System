"""Autentikasi, hashing kata sandi, dan otorisasi berbasis role."""
from __future__ import annotations

import hashlib
import hmac
import os
from datetime import datetime, timedelta, timezone
from typing import Any, Callable

import jwt
from fastapi import Depends, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from .config import Settings
from .db import get_db
from .errors import AppError

PBKDF2_ITERATIONS = 240_000
JWT_ALGORITHM = "HS256"
bearer_scheme = HTTPBearer(auto_error=False)

ROLE_LABELS = {"admin": "Admin", "marketing_staff": "Marketing Staff"}


def hash_password(password: str, *, iterations: int = PBKDF2_ITERATIONS) -> str:
    salt = os.urandom(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, iterations)
    return f"pbkdf2_sha256${iterations}${salt.hex()}${digest.hex()}"


def verify_password(password: str, stored: str) -> bool:
    try:
        scheme, iterations_raw, salt_hex, digest_hex = stored.split("$")
        if scheme != "pbkdf2_sha256":
            return False
        iterations = int(iterations_raw)
        salt = bytes.fromhex(salt_hex)
        expected = bytes.fromhex(digest_hex)
    except (ValueError, AttributeError):
        return False
    actual = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, iterations)
    return hmac.compare_digest(actual, expected)


def create_access_token(user: dict[str, Any], settings: Settings) -> tuple[str, int]:
    now = datetime.now(timezone.utc)
    expires = now + timedelta(minutes=settings.access_token_expire_minutes)
    payload = {
        "sub": user["id"],
        "email": user["email"],
        "role": user["role"],
        "iat": int(now.timestamp()),
        "exp": int(expires.timestamp()),
    }
    token = jwt.encode(payload, settings.app_secret, algorithm=JWT_ALGORITHM)
    return token, int(settings.access_token_expire_minutes * 60)


def public_user(row: Any) -> dict[str, Any]:
    return {
        "id": row["id"],
        "full_name": row["full_name"],
        "email": row["email"],
        "role": row["role"],
        "role_label": ROLE_LABELS.get(row["role"], row["role"]),
        "created_at": row["created_at"],
    }


def get_settings(request: Request) -> Settings:
    return request.app.state.settings


def get_current_user(
    request: Request,
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    conn: Any = Depends(get_db),
) -> dict[str, Any]:
    if credentials is None or credentials.scheme.lower() != "bearer" or not credentials.credentials:
        raise AppError(401, "not_authenticated", "Silakan masuk terlebih dahulu.")
    settings: Settings = request.app.state.settings
    try:
        payload = jwt.decode(
            credentials.credentials,
            settings.app_secret,
            algorithms=[JWT_ALGORITHM],
            options={"require": ["exp", "sub"]},
        )
    except jwt.PyJWTError as exc:
        raise AppError(
            401, "invalid_token", "Sesi tidak valid atau sudah berakhir. Silakan masuk kembali."
        ) from exc

    row = conn.execute("SELECT * FROM users WHERE id = ?", (payload.get("sub"),)).fetchone()
    if row is None:
        raise AppError(401, "invalid_token", "Akun untuk sesi ini tidak ditemukan. Silakan masuk kembali.")
    user = public_user(row)
    user["role_label"] = ROLE_LABELS.get(user["role"], user["role"])
    return user


def require_roles(*allowed: str) -> Callable[..., dict[str, Any]]:
    def dependency(user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
        if user["role"] not in allowed:
            raise AppError(
                403,
                "forbidden",
                "Akses ditolak. Role Anda tidak memiliki izin untuk tindakan ini.",
            )
        return user

    return dependency


require_admin = require_roles("admin")
require_staff = require_roles("marketing_staff")
require_authenticated = get_current_user
