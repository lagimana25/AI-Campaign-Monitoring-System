"""Endpoint autentikasi."""
from __future__ import annotations

import sqlite3
import uuid
from typing import Any

from fastapi import APIRouter, Depends, Request

from ..config import Settings
from ..db import transaction, utc_now
from ..errors import AppError
from ..schemas import LoginRequest, RegisterRequest
from ..security import (
    create_access_token,
    get_current_user,
    get_db,
    hash_password,
    public_user,
    verify_password,
)

router = APIRouter(prefix="/auth", tags=["auth"])

# Pendaftaran mandiri selalu menghasilkan Marketing Staff. Role Admin hanya dibuat
# lewat seed atau dipromosikan oleh Admin lain melalui /api/users/{id}.
SELF_REGISTER_ROLE = "marketing_staff"


def _issue_session(user: dict[str, Any], request: Request) -> dict[str, Any]:
    settings: Settings = request.app.state.settings
    token, expires_in = create_access_token(user, settings)
    return {
        "access_token": token,
        "token_type": "bearer",
        "expires_in": expires_in,
        "user": user,
    }


@router.post("/login")
def login(payload: LoginRequest, request: Request, conn: Any = Depends(get_db)) -> dict[str, Any]:
    row = conn.execute(
        "SELECT * FROM users WHERE email = ? COLLATE NOCASE",
        (payload.email,),
    ).fetchone()
    if row is None or not verify_password(payload.password, row["password_hash"]):
        raise AppError(401, "invalid_credentials", "Email atau kata sandi salah. Periksa kembali kredensial Anda.")

    return _issue_session(public_user(row), request)


@router.post("/register", status_code=201)
def register(payload: RegisterRequest, request: Request, conn: Any = Depends(get_db)) -> dict[str, Any]:
    existing = conn.execute(
        "SELECT id FROM users WHERE email = ? COLLATE NOCASE", (payload.email,)
    ).fetchone()
    if existing is not None:
        raise AppError(
            409,
            "email_taken",
            "Email sudah digunakan oleh akun lain.",
            {"email": "Email sudah terdaftar."},
        )

    user_id = str(uuid.uuid4())
    now = utc_now()
    try:
        with transaction(conn):
            conn.execute(
                "INSERT INTO users (id, full_name, email, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?, ?)",
                (
                    user_id,
                    payload.full_name,
                    payload.email,
                    hash_password(payload.password),
                    SELF_REGISTER_ROLE,
                    now,
                ),
            )
    except sqlite3.IntegrityError as exc:
        raise AppError(
            409,
            "email_taken",
            "Email sudah digunakan oleh akun lain.",
            {"email": "Email sudah terdaftar."},
        ) from exc

    row = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
    session = _issue_session(public_user(row), request)
    return {
        "message": "Akun berhasil dibuat sebagai Marketing Staff. Anda langsung masuk ke sistem.",
        **session,
    }


@router.get("/me")
def me(user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    return {"user": user}


@router.post("/logout")
def logout(_: dict[str, Any] = Depends(get_current_user)) -> dict[str, str]:
    # Token bersifat stateless; klien menghapus token dari penyimpanan lokal.
    return {"message": "Anda telah keluar dari sistem."}
