"""Endpoint kelola akun pengguna (khusus Admin)."""
from __future__ import annotations

import sqlite3
import uuid
from typing import Any

from fastapi import APIRouter, Depends

from ..db import get_db, transaction, utc_now
from ..errors import AppError
from ..schemas import UserCreate, UserUpdate
from ..security import hash_password, public_user, require_admin

router = APIRouter(prefix="/users", tags=["users"])


def _get_user_or_404(conn: Any, user_id: str) -> Any:
    row = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
    if row is None:
        raise AppError(404, "user_not_found", "Pengguna tidak ditemukan.")
    return row


@router.get("")
def list_users(
    _: dict[str, Any] = Depends(require_admin),
    conn: Any = Depends(get_db),
) -> dict[str, Any]:
    rows = conn.execute(
        "SELECT * FROM users ORDER BY CASE role WHEN 'admin' THEN 0 ELSE 1 END, full_name COLLATE NOCASE"
    ).fetchall()
    return {"users": [public_user(row) for row in rows]}


@router.post("", status_code=201)
def create_user(
    payload: UserCreate,
    _: dict[str, Any] = Depends(require_admin),
    conn: Any = Depends(get_db),
) -> dict[str, Any]:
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
                (user_id, payload.full_name.strip(), payload.email.lower(), hash_password(payload.password), payload.role, now),
            )
    except sqlite3.IntegrityError as exc:
        raise AppError(409, "email_taken", "Email sudah digunakan oleh akun lain.", {"email": "Email sudah terdaftar."}) from exc
    row = _get_user_or_404(conn, user_id)
    return {"message": "Pengguna berhasil ditambahkan.", "user": public_user(row)}


@router.patch("/{user_id}")
def update_user(
    user_id: str,
    payload: UserUpdate,
    current_user: dict[str, Any] = Depends(require_admin),
    conn: Any = Depends(get_db),
) -> dict[str, Any]:
    target = _get_user_or_404(conn, user_id)
    updates = payload.model_dump(exclude_unset=True, exclude_none=True)
    if not updates:
        raise AppError(422, "empty_update", "Tidak ada perubahan yang dikirim.")
    if "full_name" in updates and len(str(updates["full_name"]).strip()) < 2:
        raise AppError(422, "validation_error", "Nama lengkap minimal 2 karakter.", {"full_name": "Nama terlalu pendek."})
    if user_id == current_user["id"] and updates.get("role") and updates["role"] != target["role"]:
        raise AppError(
            400,
            "cannot_demote_self",
            "Anda tidak dapat mengubah role akun sendiri. Minta Admin lain untuk melakukannya.",
        )

    fields: list[str] = []
    params: list[Any] = []
    if "full_name" in updates:
        fields.append("full_name = ?")
        params.append(str(updates["full_name"]).strip())
    if "role" in updates:
        fields.append("role = ?")
        params.append(updates["role"])
    if "password" in updates:
        fields.append("password_hash = ?")
        params.append(hash_password(updates["password"]))
    params.append(user_id)
    with transaction(conn):
        conn.execute(f"UPDATE users SET {', '.join(fields)} WHERE id = ?", params)
    row = _get_user_or_404(conn, user_id)
    return {"message": "Data pengguna berhasil diperbarui.", "user": public_user(row)}
