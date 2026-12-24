"""Matriks RBAC: pemisahan wewenang Admin vs Marketing Staff di seluruh endpoint API."""

from __future__ import annotations

import pytest

from api_helpers import add_performance, create_campaign


def _assert_forbidden(response, label: str) -> None:
    assert response.status_code == 403, f"{label}: diharapkan 403, didapat {response.status_code}"
    detail = response.json()["detail"]
    assert detail["code"] == "forbidden", f"{label}: kode error tidak sesuai"
    assert "tidak memiliki izin" in detail["message"].lower(), f"{label}: pesan error tidak sesuai"


def _assert_unauthenticated(response, label: str) -> None:
    assert response.status_code == 401, f"{label}: diharapkan 401, didapat {response.status_code}"
    detail = response.json()["detail"]
    assert detail["code"] == "not_authenticated", f"{label}: kode error tidak sesuai"


def test_admin_ditolak_dari_operasional_marketing(client, accounts):
    campaign = create_campaign(client, accounts.admin)
    campaign_id = campaign["id"]

    _assert_forbidden(
        add_performance(client, accounts.admin, campaign_id, "2026-02-01", cost=1_000_000, impressions=10_000, clicks=100, conversions=5),
        "POST /api/performance oleh Admin",
    )
    csv_file = {"file": ("data.csv", b"campaign_id,date,cost,impressions,clicks,conversions\n", "text/csv")}
    _assert_forbidden(
        client.post("/api/performance/import/preview", files=csv_file, headers=accounts.admin),
        "POST /api/performance/import/preview oleh Admin",
    )
    _assert_forbidden(
        client.post("/api/performance/import/commit", files=csv_file, headers=accounts.admin),
        "POST /api/performance/import/commit oleh Admin",
    )
    _assert_forbidden(
        client.get("/api/performance/sample-csv", params={"campaign_id": campaign_id}, headers=accounts.admin),
        "GET /api/performance/sample-csv oleh Admin",
    )
    _assert_forbidden(
        client.post("/api/analysis/run", json={"campaign_ids": [campaign_id]}, headers=accounts.admin),
        "POST /api/analysis/run oleh Admin",
    )
    _assert_forbidden(
        client.patch(
            "/api/detections/tidak-ada/follow-up",
            json={"follow_up_status": "done", "follow_up_note": "Catatan Admin"},
            headers=accounts.admin,
        ),
        "PATCH /api/detections/{id}/follow-up oleh Admin",
    )


def test_staff_ditolak_dari_administrasi_admin(client, accounts):
    campaign = create_campaign(client, accounts.admin)
    campaign_id = campaign["id"]

    _assert_forbidden(
        client.post(
            "/api/campaigns",
            json={
                "name": "Kampanye Staff",
                "client_name": "Klien Staff",
                "channel": "Google Ads",
                "start_date": "2026-01-01",
                "end_date": "2026-03-31",
                "total_budget": 100_000_000,
                "status": "active",
            },
            headers=accounts.staff,
        ),
        "POST /api/campaigns oleh Marketing Staff",
    )
    _assert_forbidden(
        client.patch(f"/api/campaigns/{campaign_id}", json={"name": "Diubah Staff"}, headers=accounts.staff),
        "PATCH /api/campaigns/{id} oleh Marketing Staff",
    )
    _assert_forbidden(
        client.delete(f"/api/campaigns/{campaign_id}", headers=accounts.staff),
        "DELETE /api/campaigns/{id} oleh Marketing Staff",
    )
    _assert_forbidden(
        client.get("/api/users", headers=accounts.staff),
        "GET /api/users oleh Marketing Staff",
    )
    _assert_forbidden(
        client.post(
            "/api/users",
            json={"full_name": "Akun Staff", "email": "akunstaff@uji.local", "password": "Rahasia123!", "role": "admin"},
            headers=accounts.staff,
        ),
        "POST /api/users oleh Marketing Staff",
    )
    _assert_forbidden(
        client.patch(f"/api/users/{accounts.admin_id}", json={"full_name": "Diubah Staff"}, headers=accounts.staff),
        "PATCH /api/users/{id} oleh Marketing Staff",
    )
    _assert_forbidden(
        client.get("/api/reports/overview", headers=accounts.staff),
        "GET /api/reports/overview oleh Marketing Staff",
    )
    _assert_forbidden(
        client.get("/api/reports/overview/export", headers=accounts.staff),
        "GET /api/reports/overview/export oleh Marketing Staff",
    )


def test_baca_bersama_dapat_diakses_kedua_role(client, accounts):
    campaign = create_campaign(client, accounts.admin)
    campaign_id = campaign["id"]

    shared_endpoints = [
        ("GET", "/api/auth/me", None),
        ("GET", "/api/dashboard", None),
        ("GET", "/api/campaigns", None),
        ("GET", f"/api/campaigns/{campaign_id}", None),
        ("GET", "/api/meta/options", None),
        ("GET", "/api/meta/model-evaluation", None),
        ("GET", "/api/detections", None),
        ("GET", "/api/detections?only_anomalies=false&limit=5", None),
        ("GET", f"/api/reports/campaign/{campaign_id}", None),
        ("GET", f"/api/reports/campaign/{campaign_id}/export", None),
    ]
    for role_name, headers in (("Admin", accounts.admin), ("Marketing Staff", accounts.staff)):
        for method, path, body in shared_endpoints:
            response = client.request(method, path, headers=headers, json=body)
            assert response.status_code == 200, f"{role_name} {method} {path}: {response.status_code} {response.text[:200]}"


def test_staff_tetap_dapat_menjalankan_operasional_dan_admin_administrasi(client, accounts):
    campaign = create_campaign(client, accounts.admin)
    campaign_id = campaign["id"]

    # Marketing Staff: input performa, contoh CSV, pratinjau impor, jalankan analisis.
    created = add_performance(
        client,
        accounts.staff,
        campaign_id,
        "2026-02-01",
        cost=1_250_000,
        impressions=100_000,
        clicks=2_500,
        conversions=50,
    )
    assert created.status_code == 201
    sample_csv = client.get("/api/performance/sample-csv", params={"campaign_id": campaign_id}, headers=accounts.staff)
    assert sample_csv.status_code == 200
    csv_content = (
        "campaign_id,date,cost,impressions,clicks,conversions\n"
        f"{campaign_id},2026-02-02,1250000,100000,2500,50\n"
    ).encode("utf-8")
    preview = client.post(
        "/api/performance/import/preview",
        files={"file": ("data.csv", csv_content, "text/csv")},
        headers=accounts.staff,
    )
    assert preview.status_code == 200
    analysis = client.post("/api/analysis/run", json={"campaign_ids": [campaign_id]}, headers=accounts.staff)
    assert analysis.status_code == 200

    # Admin: kelola pengguna dan laporan keseluruhan.
    users = client.get("/api/users", headers=accounts.admin)
    assert users.status_code == 200
    overview = client.get("/api/reports/overview", headers=accounts.admin)
    assert overview.status_code == 200
    overview_export = client.get("/api/reports/overview/export", headers=accounts.admin)
    assert overview_export.status_code == 200


@pytest.mark.parametrize(
    "method,path",
    [
        ("GET", "/api/auth/me"),
        ("GET", "/api/dashboard"),
        ("GET", "/api/campaigns"),
        ("POST", "/api/campaigns"),
        ("GET", "/api/users"),
        ("POST", "/api/users"),
        ("GET", "/api/performance/sample-csv?campaign_id=tidak-ada"),
        ("POST", "/api/performance"),
        ("POST", "/api/performance/import/preview"),
        ("POST", "/api/analysis/run"),
        ("PATCH", "/api/detections/tidak-ada/follow-up"),
        ("GET", "/api/detections"),
        ("GET", "/api/reports/overview"),
        ("GET", "/api/reports/campaign/tidak-ada"),
        ("GET", "/api/meta/options"),
    ],
)
def test_semua_endpoint_terlindungi_menolak_tanpa_token(client, method, path):
    response = client.request(method, path)
    _assert_unauthenticated(response, f"{method} {path} tanpa token")
