"""Helper pengujian layanan API (nama modul unik agar tidak bentrok dengan conftest layanan AI)."""

from __future__ import annotations

import uuid
from datetime import date, timedelta
from pathlib import Path
from typing import Any

from fastapi.testclient import TestClient

from api_service.db import connect, utc_now
from api_service.security import hash_password

ADMIN = {"email": "admin@uji.local", "password": "Admin123!", "full_name": "Admin Pengujian", "role": "admin"}
STAFF = {"email": "staff@uji.local", "password": "Staff123!", "full_name": "Staff Pengujian", "role": "marketing_staff"}

# Anomali buatan untuk pengujian: lonjakan biaya besar + konversi turun tajam.
STRONG_ANOMALY = {"cost": 34_000_000, "conversions": 2}


def insert_user(db_path: Path, *, email: str, password: str, role: str, full_name: str) -> str:
    user_id = str(uuid.uuid4())
    conn = connect(db_path)
    try:
        conn.execute(
            "INSERT INTO users (id, full_name, email, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?, ?)",
            (user_id, full_name, email.lower(), hash_password(password), role, utc_now()),
        )
        conn.commit()
    finally:
        conn.close()
    return user_id


def login_headers(client: TestClient, email: str, password: str) -> dict[str, str]:
    response = client.post("/api/auth/login", json={"email": email, "password": password})
    assert response.status_code == 200, response.text
    return {"Authorization": f"Bearer {response.json()['access_token']}"}


def create_campaign(client: TestClient, headers: dict[str, str], **overrides: Any) -> dict[str, Any]:
    payload = {
        "name": f"Kampanye Uji {uuid.uuid4().hex[:8]}",
        "client_name": "Klien Uji",
        "channel": "Google Ads",
        "start_date": "2026-01-01",
        "end_date": "2026-03-31",
        "total_budget": 500_000_000,
        "status": "active",
    }
    payload.update(overrides)
    response = client.post("/api/campaigns", json=payload, headers=headers)
    assert response.status_code == 201, response.text
    return response.json()["campaign"]


def insert_campaign_row(db_path: Path, created_by: str, **overrides: Any) -> dict[str, Any]:
    row = {
        "id": str(uuid.uuid4()),
        "name": f"Kampanye CSV {uuid.uuid4().hex[:6]}",
        "client_name": "Klien CSV",
        "channel": "Meta Ads",
        "start_date": "2026-01-01",
        "end_date": "2026-06-30",
        "total_budget": 250_000_000,
        "status": "active",
        "created_at": utc_now(),
        "updated_at": utc_now(),
    }
    row.update(overrides)
    conn = connect(db_path)
    try:
        conn.execute(
            """
            INSERT INTO campaigns (id, name, client_name, channel, start_date, end_date, total_budget, status, created_by, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                row["id"],
                row["name"],
                row["client_name"],
                row["channel"],
                row["start_date"],
                row["end_date"],
                float(row["total_budget"]),
                row["status"],
                created_by,
                row["created_at"],
                row["updated_at"],
            ),
        )
        conn.commit()
    finally:
        conn.close()
    return row


def add_performance(
    client: TestClient,
    headers: dict[str, str],
    campaign_id: str,
    day: str,
    *,
    cost: float,
    impressions: int,
    clicks: int,
    conversions: int,
    overwrite: bool = False,
):
    return client.post(
        "/api/performance",
        json={
            "campaign_id": campaign_id,
            "date": day,
            "cost": cost,
            "impressions": impressions,
            "clicks": clicks,
            "conversions": conversions,
            "overwrite": overwrite,
        },
        headers=headers,
    )


def series_values(index: int) -> dict[str, Any]:
    wave = 1 + ((index % 4) * 0.04 - 0.06)
    return {
        "cost": round(5_000_000 * wave, 2),
        "impressions": int(40_000 * wave),
        "clicks": int(900 * wave),
        "conversions": max(1, round(30 * wave)),
    }


def add_series(
    client: TestClient,
    headers: dict[str, str],
    campaign_id: str,
    *,
    days: int = 30,
    start: date = date(2026, 1, 1),
    anomalies: dict[int, dict[str, Any]] | None = None,
) -> list[dict[str, Any]]:
    records: list[dict[str, Any]] = []
    for index in range(days):
        values = series_values(index)
        if anomalies and index in anomalies:
            values.update(anomalies[index])
        response = add_performance(
            client,
            headers,
            campaign_id,
            (start + timedelta(days=index)).isoformat(),
            **values,
        )
        assert response.status_code == 201, response.text
        records.append(response.json()["record"])
    return records


def db_scalar(db_path: Path, sql: str, params: tuple[Any, ...] = ()) -> Any:
    conn = connect(db_path)
    try:
        row = conn.execute(sql, params).fetchone()
        return row[0] if row is not None else None
    finally:
        conn.close()


def db_rows(db_path: Path, sql: str, params: tuple[Any, ...] = ()) -> list[Any]:
    conn = connect(db_path)
    try:
        return conn.execute(sql, params).fetchall()
    finally:
        conn.close()
