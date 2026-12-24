"""FR-01 Autentikasi, sesi, dan kelola pengguna (role admin)."""

from __future__ import annotations

import jwt
from api_helpers import ADMIN, STAFF, db_rows, db_scalar, insert_user, login_headers


def test_health_open_without_token(client):
    response = client.get("/api/health")
    assert response.status_code == 200
    assert response.json()["status"] == "ok"


def test_login_success_returns_token_and_safe_user(client, accounts):
    response = client.post("/api/auth/login", json={"email": "  ADMIN@uji.local ", "password": ADMIN["password"]})
    assert response.status_code == 200
    body = response.json()
    assert body["token_type"] == "bearer"
    assert body["access_token"]
    assert body["expires_in"] == 60 * 60
    user = body["user"]
    assert user["email"] == ADMIN["email"]
    assert user["role"] == "admin"
    assert user["role_label"] == "Admin"
    assert "password" not in str(user).lower()

    me = client.get("/api/auth/me", headers={"Authorization": f"Bearer {body['access_token']}"})
    assert me.status_code == 200
    assert me.json()["user"]["id"] == accounts.admin_id

    logout = client.post("/api/auth/logout", headers=accounts.staff)
    assert logout.status_code == 200
    assert "keluar" in logout.json()["message"].lower()


def test_login_failure_messages_in_indonesian(client, accounts):
    wrong_password = client.post("/api/auth/login", json={"email": STAFF["email"], "password": "SalahSekali1!"})
    assert wrong_password.status_code == 401
    detail = wrong_password.json()["detail"]
    assert detail["code"] == "invalid_credentials"
    assert "salah" in detail["message"].lower()

    unknown = client.post("/api/auth/login", json={"email": "tidak-ada@uji.local", "password": "ApaSaja123!"})
    assert unknown.status_code == 401
    assert unknown.json()["detail"]["code"] == "invalid_credentials"


def test_protected_endpoints_require_valid_token(client, accounts, settings):
    assert client.get("/api/dashboard").status_code == 401
    assert client.get("/api/campaigns").json()["detail"]["code"] == "not_authenticated"
    assert client.get("/api/auth/me", headers={"Authorization": "Bearer token-ngawur"}).json()["detail"]["code"] == "invalid_token"

    expired = jwt.encode(
        {"sub": accounts.admin_id, "role": "admin", "exp": 1},
        settings.app_secret,
        algorithm="HS256",
    )
    expired_response = client.get("/api/auth/me", headers={"Authorization": f"Bearer {expired}"})
    assert expired_response.status_code == 401
    assert expired_response.json()["detail"]["code"] == "invalid_token"

    other_secret = jwt.encode(
        {"sub": accounts.admin_id, "role": "admin", "exp": 4_102_444_800},
        "secret-yang-berbeda-0123456789abcdef",
        algorithm="HS256",
    )
    assert client.get("/api/auth/me", headers={"Authorization": f"Bearer {other_secret}"}).status_code == 401


def test_passwords_are_hashed_not_plaintext(client, accounts, db_path):
    stored = db_rows(db_path, "SELECT password_hash FROM users")
    assert len(stored) == 2
    for row in stored:
        assert row["password_hash"].startswith("pbkdf2_sha256$240000$")
        assert ADMIN["password"] not in row["password_hash"]
        assert STAFF["password"] not in row["password_hash"]


def test_admin_can_manage_users(client, accounts, db_path):
    listing = client.get("/api/users", headers=accounts.admin)
    assert listing.status_code == 200
    assert len(listing.json()["users"]) == 2

    created = client.post(
        "/api/users",
        headers=accounts.admin,
        json={"full_name": "Nadia Baru", "email": "Nadia@Uji.local", "password": "Rahasia123!", "role": "marketing_staff"},
    )
    assert created.status_code == 201
    user = created.json()["user"]
    assert user["email"] == "nadia@uji.local"
    assert user["role"] == "marketing_staff"
    new_id = user["id"]

    duplicate = client.post(
        "/api/users",
        headers=accounts.admin,
        json={"full_name": "Nadia Lain", "email": "nadia@uji.local", "password": "Rahasia123!", "role": "admin"},
    )
    assert duplicate.status_code == 409
    assert duplicate.json()["detail"]["code"] == "email_taken"

    # Validasi berbahasa Indonesia
    bad = client.post(
        "/api/users",
        headers=accounts.admin,
        json={"full_name": "X", "email": "bukan-email", "password": "123", "role": "superuser"},
    )
    assert bad.status_code == 422
    assert bad.json()["detail"]["code"] == "validation_error"
    assert bad.json()["detail"]["message"].startswith("Data yang dikirim tidak valid")
    assert {"full_name", "email", "password", "role"} <= set(bad.json()["detail"]["fields"].keys())

    # Ubah nama, role, dan kata sandi
    updated = client.patch(
        f"/api/users/{new_id}",
        headers=accounts.admin,
        json={"full_name": "Nadia Admin", "role": "admin", "password": "RahasiaBaru456!"},
    )
    assert updated.status_code == 200
    assert updated.json()["user"]["role"] == "admin"
    assert updated.json()["user"]["full_name"] == "Nadia Admin"

    assert client.post("/api/auth/login", json={"email": "nadia@uji.local", "password": "Rahasia123!"}).status_code == 401
    new_headers = login_headers(client, "nadia@uji.local", "RahasiaBaru456!")
    assert client.get("/api/users", headers=new_headers).status_code == 200

    # Admin tidak dapat menurunkan role akunnya sendiri
    self_demote = client.patch(
        f"/api/users/{accounts.admin_id}",
        headers=accounts.admin,
        json={"role": "marketing_staff"},
    )
    assert self_demote.status_code == 400
    assert self_demote.json()["detail"]["code"] == "cannot_demote_self"

    no_change = client.patch(f"/api/users/{new_id}", headers=accounts.admin, json={})
    assert no_change.status_code == 422
    assert no_change.json()["detail"]["code"] == "empty_update"

    missing = client.patch("/api/users/tidak-ada", headers=accounts.admin, json={"full_name": "Nama Lain"})
    assert missing.status_code == 404
    assert missing.json()["detail"]["code"] == "user_not_found"


def test_admin_can_update_own_password_without_changing_role(client, accounts):
    response = client.patch(
        f"/api/users/{accounts.admin_id}",
        headers=accounts.admin,
        json={"password": "AdminBaru789!"},
    )
    assert response.status_code == 200
    assert login_headers(client, ADMIN["email"], "AdminBaru789!")


def test_staff_forbidden_from_user_management(client, accounts):
    assert client.get("/api/users", headers=accounts.staff).status_code == 403
    create = client.post(
        "/api/users",
        headers=accounts.staff,
        json={"full_name": "Coba Buat", "email": "coba@uji.local", "password": "Rahasia123!", "role": "admin"},
    )
    assert create.status_code == 403
    assert create.json()["detail"]["code"] == "forbidden"
    assert "akses ditolak" in create.json()["detail"]["message"].lower()
    assert client.patch(f"/api/users/{accounts.admin_id}", headers=accounts.staff, json={"role": "marketing_staff"}).status_code == 403


def test_register_creates_marketing_staff_and_returns_session(client, db_path):
    response = client.post(
        "/api/auth/register",
        json={
            "full_name": "  Rina Pendaftar  ",
            "email": "  Rina@Uji.Local ",
            "password": "Rahasia123!",
            "role": "admin",
        },
    )
    assert response.status_code == 201
    body = response.json()
    assert body["token_type"] == "bearer"
    assert body["access_token"]
    assert body["expires_in"] == 60 * 60
    assert "akun berhasil dibuat" in body["message"].lower()

    user = body["user"]
    assert user["full_name"] == "Rina Pendaftar"
    assert user["email"] == "rina@uji.local"
    assert user["role"] == "marketing_staff", "Pendaftar tidak boleh memilih role Admin"
    assert user["role_label"] == "Marketing Staff"
    assert "password" not in str(user).lower()

    stored = db_rows(db_path, "SELECT role, password_hash FROM users WHERE email = ?", ("rina@uji.local",))
    assert len(stored) == 1
    assert stored[0]["role"] == "marketing_staff"
    assert stored[0]["password_hash"].startswith("pbkdf2_sha256$240000$")
    assert "Rahasia123!" not in stored[0]["password_hash"]

    headers = {"Authorization": f"Bearer {body['access_token']}"}
    me = client.get("/api/auth/me", headers=headers)
    assert me.status_code == 200
    assert me.json()["user"]["id"] == user["id"]
    assert client.get("/api/campaigns", headers=headers).status_code == 200
    assert client.get("/api/users", headers=headers).status_code == 403

    relogin = client.post("/api/auth/login", json={"email": "rina@uji.local", "password": "Rahasia123!"})
    assert relogin.status_code == 200
    assert relogin.json()["user"]["role"] == "marketing_staff"


def test_register_rejects_duplicate_email_case_insensitive(client, db_path):
    first = client.post(
        "/api/auth/register",
        json={"full_name": "Sari Pertama", "email": "Sari@Uji.local", "password": "Rahasia123!"},
    )
    assert first.status_code == 201

    duplicate = client.post(
        "/api/auth/register",
        json={"full_name": "Sari Kedua", "email": "SARI@uji.LOCAL", "password": "Rahasia456!"},
    )
    assert duplicate.status_code == 409
    detail = duplicate.json()["detail"]
    assert detail["code"] == "email_taken"
    assert "sudah" in detail["message"].lower()
    assert "email" in detail["fields"]
    assert db_scalar(db_path, "SELECT COUNT(*) FROM users WHERE email = ?", ("sari@uji.local",)) == 1


def test_register_validates_fields_in_indonesian(client):
    missing = client.post("/api/auth/register", json={})
    assert missing.status_code == 422
    assert missing.json()["detail"]["code"] == "validation_error"
    assert {"full_name", "email", "password"} <= set(missing.json()["detail"]["fields"].keys())

    bad = client.post(
        "/api/auth/register",
        json={"full_name": " X ", "email": "bukan-email", "password": "pendek"},
    )
    assert bad.status_code == 422
    detail = bad.json()["detail"]
    assert detail["code"] == "validation_error"
    assert detail["message"].startswith("Data yang dikirim tidak valid")
    assert {"full_name", "email", "password"} <= set(detail["fields"].keys())
    assert "minimal 2 karakter" in detail["fields"]["full_name"].lower()
    assert "format email" in detail["fields"]["email"].lower()
    assert "minimal 8" in detail["fields"]["password"].lower()


def test_register_does_not_require_authentication(client, db_path):
    response = client.post(
        "/api/auth/register",
        json={"full_name": "Tanpa Token", "email": "tanpa-token@uji.local", "password": "Rahasia123!"},
    )
    assert response.status_code == 201
    assert db_scalar(db_path, "SELECT COUNT(*) FROM users WHERE email = ?", ("tanpa-token@uji.local",)) == 1


def test_deleted_user_token_becomes_invalid(client, accounts, db_path):
    extra_id = insert_user(db_path, email="sementara@uji.local", password="Sementara123!", role="admin", full_name="Admin Sementara")
    headers = login_headers(client, "sementara@uji.local", "Sementara123!")
    assert client.get("/api/auth/me", headers=headers).status_code == 200
    import sqlite3
    from api_service.db import connect

    conn = connect(db_path)
    conn.execute("DELETE FROM users WHERE id = ?", (extra_id,))
    conn.commit()
    conn.close()
    assert client.get("/api/auth/me", headers=headers).status_code == 401
    assert db_scalar(db_path, "SELECT COUNT(*) FROM users WHERE id = ?", (extra_id,)) == 0
