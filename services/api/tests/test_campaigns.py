"""FR-03 CRUD kampanye, validasi, role, dan cascade delete."""

from __future__ import annotations

import uuid

from api_helpers import (
    add_performance,
    add_series,
    create_campaign,
    db_scalar,
)


def test_admin_campaign_crud_and_list_filters(client, accounts):
    campaign = create_campaign(client, accounts.admin, name="Kampanye Alfa", client_name="Klien Satu", channel="Google Ads")
    campaign_id = campaign["id"]
    assert campaign["monitoring_status"] == "not_analyzed"
    assert campaign["monitoring_status_label"] == "Belum Dianalisis"
    assert campaign["data_days"] == 0
    assert campaign["created_by_name"] == "Admin Pengujian"

    other = create_campaign(client, accounts.admin, name="Kampanye Beta", client_name="Klien Dua", channel="TikTok Ads")
    create_campaign(client, accounts.admin, name="Kampanye Gamma", client_name="Klien Satu", channel="Meta Ads", status="finished")

    listing = client.get("/api/campaigns", headers=accounts.staff)
    assert listing.status_code == 200
    assert listing.json()["total"] == 3

    by_channel = client.get("/api/campaigns", params={"channel": "TikTok Ads"}, headers=accounts.admin).json()
    assert [item["id"] for item in by_channel["campaigns"]] == [other["id"]]

    by_status = client.get("/api/campaigns", params={"status": "finished"}, headers=accounts.admin).json()
    assert by_status["total"] == 1 and by_status["campaigns"][0]["name"] == "Kampanye Gamma"

    search = client.get("/api/campaigns", params={"search": "alfa"}, headers=accounts.admin).json()
    assert search["total"] == 1 and search["campaigns"][0]["id"] == campaign_id

    search_client = client.get("/api/campaigns", params={"search": "klien satu"}, headers=accounts.admin).json()
    assert search_client["total"] == 2

    updated = client.patch(
        f"/api/campaigns/{campaign_id}",
        headers=accounts.admin,
        json={"name": "Kampanye Alfa Revisi", "total_budget": 750_000_000, "status": "finished", "channel": "YouTube Ads"},
    )
    assert updated.status_code == 200
    body = updated.json()["campaign"]
    assert body["name"] == "Kampanye Alfa Revisi"
    assert body["total_budget"] == 750_000_000
    assert body["status"] == "finished"
    assert body["status_label"] == "Selesai"
    assert body["channel"] == "YouTube Ads"

    invalid_filter = client.get("/api/campaigns", params={"channel": "TV"}, headers=accounts.admin)
    assert invalid_filter.status_code == 422 and invalid_filter.json()["detail"]["code"] == "invalid_channel"


def test_campaign_name_unique_per_client_case_insensitive(client, accounts):
    create_campaign(client, accounts.admin, name="Promo Akhir Tahun", client_name="Nusantara Retail")
    duplicate = client.post(
        "/api/campaigns",
        headers=accounts.admin,
        json={
            "name": "promo akhir tahun",
            "client_name": "nusantara retail",
            "channel": "Meta Ads",
            "start_date": "2026-02-01",
            "end_date": "2026-03-01",
            "total_budget": 100_000_000,
        },
    )
    assert duplicate.status_code == 409
    assert duplicate.json()["detail"]["code"] == "campaign_exists"
    assert "sudah ada" in duplicate.json()["detail"]["message"].lower()

    # Nama sama untuk klien berbeda tetap diperbolehkan.
    create_campaign(client, accounts.admin, name="Promo Akhir Tahun", client_name="Klien Berbeda")

    other = create_campaign(client, accounts.admin, name="Kampanye Lain", client_name="Nusantara Retail")
    conflict = client.patch(
        f"/api/campaigns/{other['id']}",
        headers=accounts.admin,
        json={"name": "PROMO AKHIR TAHUN", "client_name": "Nusantara Retail"},
    )
    assert conflict.status_code == 409 and conflict.json()["detail"]["code"] == "campaign_exists"


def test_campaign_validation_messages(client, accounts):
    base = {
        "name": "Kampanye Valid",
        "client_name": "Klien Valid",
        "channel": "Google Ads",
        "start_date": "2026-03-10",
        "end_date": "2026-03-01",
        "total_budget": 0,
    }
    response = client.post("/api/campaigns", json=base, headers=accounts.admin)
    assert response.status_code == 422
    detail = response.json()["detail"]
    assert detail["code"] == "validation_error"
    assert "total_budget" in detail["fields"] and "end_date" in detail["fields"] or "Data yang dikirim" in detail["message"]
    assert "Tanggal selesai" in str(detail) or "lebih dari" in str(detail)

    bad_channel = client.post("/api/campaigns", json={**base, "channel": "TV Nasional"}, headers=accounts.admin)
    assert bad_channel.status_code == 422
    assert "channel" in bad_channel.json()["detail"]["fields"]

    short_name = client.post("/api/campaigns", json={**base, "name": "AB", "end_date": "2026-04-01", "total_budget": 1000}, headers=accounts.admin)
    assert short_name.status_code == 422
    assert "name" in short_name.json()["detail"]["fields"]

    missing_budget = client.post(
        "/api/campaigns",
        json={k: v for k, v in base.items() if k != "total_budget"},
        headers=accounts.admin,
    )
    assert missing_budget.status_code == 422
    assert missing_budget.json()["detail"]["fields"]["total_budget"] == "Kolom ini wajib diisi."


def test_staff_cannot_mutate_campaigns(client, accounts):
    campaign = create_campaign(client, accounts.admin)
    payload = {
        "name": "Kampanye Staff",
        "client_name": "Klien",
        "channel": "Google Ads",
        "start_date": "2026-01-01",
        "end_date": "2026-02-01",
        "total_budget": 100_000_000,
    }
    for response in (
        client.post("/api/campaigns", json=payload, headers=accounts.staff),
        client.patch(f"/api/campaigns/{campaign['id']}", json={"name": "Diubah Staff"}, headers=accounts.staff),
        client.delete(f"/api/campaigns/{campaign['id']}", headers=accounts.staff),
    ):
        assert response.status_code == 403
        assert response.json()["detail"]["code"] == "forbidden"


def test_campaign_update_errors_and_not_found(client, accounts):
    assert client.get("/api/campaigns/tidak-ada", headers=accounts.admin).json()["detail"]["code"] == "campaign_not_found"
    campaign = create_campaign(client, accounts.admin)
    assert client.patch(f"/api/campaigns/{campaign['id']}", headers=accounts.admin, json={}).json()["detail"]["code"] == "empty_update"
    bad_range = client.patch(f"/api/campaigns/{campaign['id']}", headers=accounts.admin, json={"end_date": "2025-12-31"})
    assert bad_range.status_code == 422
    assert "Tanggal selesai" in bad_range.json()["detail"]["message"]


def test_delete_campaign_cascades_performance_and_detections(client, accounts, db_path):
    campaign = create_campaign(client, accounts.admin)
    add_series(client, accounts.staff, campaign["id"], days=16, anomalies={14: {"cost": 34_000_000, "conversions": 2}})
    run = client.post("/api/analysis/run", json={"campaign_ids": [campaign["id"]]}, headers=accounts.staff)
    assert run.status_code == 200
    assert db_scalar(db_path, "SELECT COUNT(*) FROM performance_records WHERE campaign_id = ?", (campaign["id"],)) == 16
    assert db_scalar(db_path, "SELECT COUNT(*) FROM detection_results WHERE campaign_id = ?", (campaign["id"],)) == 16

    deleted = client.delete(f"/api/campaigns/{campaign['id']}", headers=accounts.admin)
    assert deleted.status_code == 200
    body = deleted.json()
    assert body["deleted_id"] == campaign["id"]
    assert body["deleted_performance_rows"] == 16
    assert body["deleted_detection_rows"] == 16
    assert "16 data performa" in body["message"]

    assert client.get(f"/api/campaigns/{campaign['id']}", headers=accounts.admin).status_code == 404
    assert db_scalar(db_path, "SELECT COUNT(*) FROM performance_records WHERE campaign_id = ?", (campaign["id"],)) == 0
    assert db_scalar(db_path, "SELECT COUNT(*) FROM detection_results WHERE campaign_id = ?", (campaign["id"],)) == 0
    assert client.delete(f"/api/campaigns/{campaign['id']}", headers=accounts.admin).status_code == 404


def test_campaign_detail_and_performance_listing(client, accounts, db_path):
    campaign = create_campaign(client, accounts.admin, total_budget=10_000_000)
    records = add_series(client, accounts.staff, campaign["id"], days=3)
    detail = client.get(f"/api/campaigns/{campaign['id']}", headers=accounts.staff)
    assert detail.status_code == 200
    body = detail.json()
    assert len(body["series"]) == 3
    assert body["anomalies"] == []
    assert body["series"][0]["date"] < body["series"][1]["date"]
    expected_cost = round(sum(r["cost"] for r in records), 2)
    assert body["summary"]["cost"] == expected_cost
    assert body["summary"]["records_count"] == 3
    assert body["summary"]["budget_used_pct"] == round(expected_cost / 10_000_000 * 100, 1)
    assert body["summary"]["anomalies_by_severity"] == {"low": 0, "medium": 0, "high": 0}
    assert body["campaign"]["monitoring_status"] == "insufficient_data"
    assert body["campaign"]["monitoring_status_label"] == "Data Belum Cukup"

    listing = client.get(f"/api/campaigns/{campaign['id']}/performance", headers=accounts.admin)
    assert listing.status_code == 200
    assert listing.json()["total"] == 3
    limited = client.get(f"/api/campaigns/{campaign['id']}/performance", params={"limit": 2}, headers=accounts.admin)
    assert [r["date"] for r in limited.json()["records"]] == [records[1]["date"], records[2]["date"]]

    ranged = client.get(
        f"/api/campaigns/{campaign['id']}/performance",
        params={"date_from": "2026-01-02", "date_to": "2026-01-02"},
        headers=accounts.admin,
    )
    assert ranged.json()["total"] == 1

    unknown = client.get(f"/api/campaigns/{uuid.uuid4()}/performance", headers=accounts.admin)
    assert unknown.status_code == 404 and unknown.json()["detail"]["code"] == "campaign_not_found"
