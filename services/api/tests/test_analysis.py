"""FR-05 Analisis AI melalui API, kegagalan layanan AI, dan FR-06 tindak lanjut."""

from __future__ import annotations

from datetime import date

from fastapi.testclient import TestClient
import httpx
from api_helpers import STRONG_ANOMALY, add_series, create_campaign, db_scalar


def run_analysis(client: TestClient, headers: dict[str, str], **payload):
    return client.post("/api/analysis/run", json=payload, headers=headers)


def test_insufficient_data_when_less_than_14_days(client, accounts, db_path):
    campaign = create_campaign(client, accounts.admin)
    add_series(client, accounts.staff, campaign["id"], days=10)
    response = run_analysis(client, accounts.staff, campaign_ids=[campaign["id"]])
    assert response.status_code == 200
    body = response.json()
    result = body["campaigns"][0]
    assert result["status"] == "insufficient_data"
    assert result["status_label"] == "Data Belum Cukup"
    assert result["days_analyzed"] == 10
    assert result["minimum_days"] == 14
    assert result["anomalies_found"] == 0
    assert result["anomalies"] == []
    assert "Data belum cukup" in result["message"]
    assert body["totals"]["campaigns_insufficient"] == 1
    assert body["totals"]["records_analyzed"] == 0
    assert db_scalar(db_path, "SELECT COUNT(*) FROM detection_results") == 0

    detail = client.get(f"/api/campaigns/{campaign['id']}", headers=accounts.staff).json()
    assert detail["campaign"]["monitoring_status"] == "insufficient_data"
    assert detail["campaign"]["monitoring_status_label"] == "Data Belum Cukup"
    assert detail["anomalies"] == []


def test_analysis_detects_anomaly_and_persists_results(client, accounts, db_path):
    campaign = create_campaign(client, accounts.admin)
    add_series(client, accounts.staff, campaign["id"], days=30, anomalies={24: STRONG_ANOMALY})
    response = run_analysis(client, accounts.staff, campaign_ids=[campaign["id"]])
    assert response.status_code == 200
    body = response.json()
    assert body["analyzed_by"]["full_name"] == "Staff Pengujian"
    assert body["totals"] == {
        "campaigns_requested": 1,
        "campaigns_analyzed": 1,
        "campaigns_insufficient": 0,
        "records_analyzed": 30,
        "anomalies_found": body["totals"]["anomalies_found"],
    }
    result = body["campaigns"][0]
    assert result["status"] == "analyzed"
    assert result["days_analyzed"] == 30
    assert len(result["results"]) == 30
    assert result["model"]["name"] == "IsolationForest"
    assert result["model"]["n_estimators"] == 100
    assert result["model"]["contamination"] == 0.07
    assert result["anomalies_found"] == len(result["anomalies"])
    assert result["anomalies_found"] >= 1
    anomaly_dates = {item["date"] for item in result["anomalies"]}
    assert "2026-01-25" in anomaly_dates

    anomaly = next(item for item in result["anomalies"] if item["date"] == "2026-01-25")
    assert anomaly["severity"] in {"low", "medium", "high"}
    assert anomaly["follow_up_status"] == "new"
    assert anomaly["follow_up_label"] == "Baru"
    assert anomaly["reason"].strip() and anomaly["reason"].endswith(".")
    assert anomaly["recommendation"].strip()
    assert anomaly["campaign_name"] == campaign["name"]

    assert db_scalar(db_path, "SELECT COUNT(*) FROM detection_results WHERE campaign_id = ?", (campaign["id"],)) == 30
    saved_anomalies = db_scalar(
        db_path,
        "SELECT COUNT(*) FROM detection_results WHERE campaign_id = ? AND is_anomaly = 1",
        (campaign["id"],),
    )
    assert saved_anomalies == result["anomalies_found"]

    detail = client.get(f"/api/campaigns/{campaign['id']}", headers=accounts.staff).json()
    assert detail["campaign"]["monitoring_status"] == "anomaly"
    assert detail["campaign"]["monitoring_status_label"] == "Anomali"
    assert detail["campaign"]["open_anomaly_count"] == result["anomalies_found"]
    assert detail["summary"]["anomalies_by_severity"] == result["by_severity"]
    assert len(detail["anomalies"]) == result["anomalies_found"]
    assert detail["series"][24]["detection"]["is_anomaly"] is True

    # Analisis ulang mengganti hasil lama (tidak menggandakan baris).
    rerun = run_analysis(client, accounts.staff, campaign_ids=[campaign["id"]])
    assert rerun.status_code == 200
    assert db_scalar(db_path, "SELECT COUNT(*) FROM detection_results WHERE campaign_id = ?", (campaign["id"],)) == 30
    assert rerun.json()["campaigns"][0]["anomalies_found"] == result["anomalies_found"]


def test_analysis_respects_selected_date_range(client, accounts, db_path):
    campaign = create_campaign(client, accounts.admin)
    add_series(client, accounts.staff, campaign["id"], days=30)

    short = run_analysis(
        client,
        accounts.staff,
        campaign_ids=[campaign["id"]],
        date_from="2026-01-01",
        date_to="2026-01-13",
    ).json()["campaigns"][0]
    assert short["status"] == "insufficient_data"
    assert short["days_analyzed"] == 13
    assert db_scalar(db_path, "SELECT COUNT(*) FROM detection_results") == 0

    ranged = run_analysis(
        client,
        accounts.staff,
        campaign_ids=[campaign["id"]],
        date_from="2026-01-01",
        date_to="2026-01-14",
    ).json()["campaigns"][0]
    assert ranged["status"] == "analyzed"
    assert ranged["records_analyzed"] == 14
    assert len(ranged["results"]) == 14
    assert db_scalar(db_path, "SELECT COUNT(*) FROM detection_results") == 14

    full = run_analysis(client, accounts.staff, campaign_ids=[campaign["id"]]).json()["campaigns"][0]
    assert full["records_analyzed"] == 30
    assert db_scalar(db_path, "SELECT COUNT(*) FROM detection_results") == 30


def test_analysis_all_campaigns_handles_mixed_readiness(client, accounts):
    ready = create_campaign(client, accounts.admin, name="Kampanye Siap")
    not_ready = create_campaign(client, accounts.admin, name="Kampanye Belum Siap")
    add_series(client, accounts.staff, ready["id"], days=20)
    add_series(client, accounts.staff, not_ready["id"], days=5)

    body = run_analysis(client, accounts.staff, all_campaigns=True).json()
    assert body["totals"]["campaigns_requested"] == 2
    assert body["totals"]["campaigns_analyzed"] == 1
    assert body["totals"]["campaigns_insufficient"] == 1
    statuses = {item["campaign_id"]: item["status"] for item in body["campaigns"]}
    assert statuses == {ready["id"]: "analyzed", not_ready["id"]: "insufficient_data"}


def test_analysis_request_validation_and_role(client, accounts):
    campaign = create_campaign(client, accounts.admin)
    empty = run_analysis(client, accounts.staff)
    assert empty.status_code == 422 and empty.json()["detail"]["code"] == "validation_error"
    assert "Pilih minimal satu kampanye" in str(empty.json()["detail"])

    unknown = run_analysis(client, accounts.staff, campaign_ids=["tidak-ada"])
    assert unknown.status_code == 404 and unknown.json()["detail"]["code"] == "campaign_not_found"

    reversed_range = run_analysis(
        client,
        accounts.staff,
        campaign_ids=[campaign["id"]],
        date_from="2026-02-01",
        date_to="2026-01-01",
    )
    assert reversed_range.status_code == 422

    forbidden = run_analysis(client, accounts.admin, campaign_ids=[campaign["id"]])
    assert forbidden.status_code == 403 and forbidden.json()["detail"]["code"] == "forbidden"


def test_ai_service_outage_returns_503_and_retry_works(client, accounts, db_path, monkeypatch):
    from api_service import ai_client

    campaign = create_campaign(client, accounts.admin)
    add_series(client, accounts.staff, campaign["id"], days=20)

    original_post = ai_client.httpx.post

    def unavailable(*args, **kwargs):
        raise httpx.ConnectError("connection refused")

    monkeypatch.setattr(ai_client.httpx, "post", unavailable)
    failed = run_analysis(client, accounts.staff, campaign_ids=[campaign["id"]])
    assert failed.status_code == 503
    detail = failed.json()["detail"]
    assert detail["code"] == "ai_unavailable"
    assert "coba lagi" in detail["message"].lower()
    assert db_scalar(db_path, "SELECT COUNT(*) FROM detection_results") == 0

    # Fitur lain tetap berjalan saat layanan AI gagal.
    assert client.get("/api/dashboard", headers=accounts.staff).status_code == 200
    assert client.get("/api/campaigns", headers=accounts.staff).status_code == 200
    assert client.get("/api/reports/overview", headers=accounts.admin).status_code == 200
    detail_page = client.get(f"/api/campaigns/{campaign['id']}", headers=accounts.staff).json()
    assert detail_page["campaign"]["monitoring_status"] == "not_analyzed"
    from api_helpers import add_performance

    added = add_performance(client, accounts.staff, campaign["id"], "2026-02-01", cost=5_000_000, impressions=40_000, clicks=900, conversions=30)
    assert added.status_code == 201

    # Tombol "Coba lagi": setelah layanan AI pulih, analisis berhasil.
    monkeypatch.setattr(ai_client.httpx, "post", original_post)
    retried = run_analysis(client, accounts.staff, campaign_ids=[campaign["id"]])
    assert retried.status_code == 200
    assert retried.json()["campaigns"][0]["status"] == "analyzed"
    assert db_scalar(db_path, "SELECT COUNT(*) FROM detection_results WHERE campaign_id = ?", (campaign["id"],)) == 21


def test_ai_service_timeout_returns_503(client, accounts, monkeypatch):
    from api_service import ai_client

    campaign = create_campaign(client, accounts.admin)
    add_series(client, accounts.staff, campaign["id"], days=15)

    def timeout(*args, **kwargs):
        raise httpx.ReadTimeout("timeout")

    monkeypatch.setattr(ai_client.httpx, "post", timeout)
    response = run_analysis(client, accounts.staff, campaign_ids=[campaign["id"]])
    assert response.status_code == 503
    assert response.json()["detail"]["code"] == "ai_unavailable"
    assert "tepat waktu" in response.json()["detail"]["message"].lower()


def test_follow_up_workflow_and_monitoring_status(client, accounts, db_path):
    campaign = create_campaign(client, accounts.admin)
    add_series(client, accounts.staff, campaign["id"], days=30, anomalies={24: STRONG_ANOMALY})
    result = run_analysis(client, accounts.staff, campaign_ids=[campaign["id"]]).json()["campaigns"][0]
    anomaly_ids = [item["id"] for item in result["anomalies"]]
    normal_ids = [item["id"] for item in result["results"] if not item["is_anomaly"]]
    assert anomaly_ids and normal_ids

    target = anomaly_ids[0]
    reviewing = client.patch(
        f"/api/detections/{target}/follow-up",
        headers=accounts.staff,
        json={"follow_up_status": "reviewing", "follow_up_note": "  Sedang dicek tim media buying.  "},
    )
    assert reviewing.status_code == 200
    detection = reviewing.json()["detection"]
    assert detection["follow_up_status"] == "reviewing"
    assert detection["follow_up_label"] == "Sedang Ditinjau"
    assert detection["follow_up_note"] == "Sedang dicek tim media buying."
    # Masih ada anomali terbuka -> status kampanye tetap Anomali.
    detail = client.get(f"/api/campaigns/{campaign['id']}", headers=accounts.staff).json()
    assert detail["campaign"]["monitoring_status"] == "anomaly"

    # Tandai seluruh anomali selesai -> kampanye kembali Normal.
    for anomaly_id in anomaly_ids:
        done = client.patch(
            f"/api/detections/{anomaly_id}/follow-up",
            headers=accounts.staff,
            json={"follow_up_status": "done", "follow_up_note": "Tindakan koreksi selesai diterapkan."},
        )
        assert done.status_code == 200
    detail = client.get(f"/api/campaigns/{campaign['id']}", headers=accounts.staff).json()
    assert detail["campaign"]["monitoring_status"] == "normal"
    assert detail["campaign"]["monitoring_status_label"] == "Normal"
    assert detail["campaign"]["open_anomaly_count"] == 0

    # Daftar deteksi + filter
    listed = client.get("/api/detections", params={"campaign_id": campaign["id"], "follow_up_status": "done"}, headers=accounts.admin)
    assert listed.status_code == 200
    assert {item["id"] for item in listed.json()["detections"]} == set(anomaly_ids)
    by_severity = client.get(
        "/api/detections",
        params={"campaign_id": campaign["id"], "severity": result["anomalies"][0]["severity"]},
        headers=accounts.staff,
    ).json()["detections"]
    assert all(item["severity"] == result["anomalies"][0]["severity"] for item in by_severity)
    all_rows = client.get("/api/detections", params={"campaign_id": campaign["id"], "only_anomalies": "false", "limit": 50}, headers=accounts.staff).json()
    assert all_rows["count"] == 30

    # Hasil deteksi non-anomali tidak dapat diubah tindak lanjutnya.
    not_anomaly = client.patch(
        f"/api/detections/{normal_ids[0]}/follow-up",
        headers=accounts.staff,
        json={"follow_up_status": "done"},
    )
    assert not_anomaly.status_code == 400
    assert not_anomaly.json()["detail"]["code"] == "not_anomaly"

    # Validasi status dan role
    invalid = client.patch(f"/api/detections/{target}/follow-up", headers=accounts.staff, json={"follow_up_status": "selesai"})
    assert invalid.status_code == 422
    forbidden = client.patch(f"/api/detections/{target}/follow-up", headers=accounts.admin, json={"follow_up_status": "done"})
    assert forbidden.status_code == 403
    missing = client.patch("/api/detections/tidak-ada/follow-up", headers=accounts.staff, json={"follow_up_status": "done"})
    assert missing.status_code == 404 and missing.json()["detail"]["code"] == "detection_not_found"

    # Catatan terlalu panjang ditolak
    too_long = client.patch(
        f"/api/detections/{target}/follow-up",
        headers=accounts.staff,
        json={"follow_up_status": "done", "follow_up_note": "x" * 1001},
    )
    assert too_long.status_code == 422


def test_updating_performance_clears_old_detection(client, accounts, db_path):
    campaign = create_campaign(client, accounts.admin)
    add_series(client, accounts.staff, campaign["id"], days=16)
    assert run_analysis(client, accounts.staff, campaign_ids=[campaign["id"]]).status_code == 200
    assert db_scalar(db_path, "SELECT COUNT(*) FROM detection_results") == 16

    from api_helpers import add_performance

    overwritten = add_performance(
        client,
        accounts.staff,
        campaign["id"],
        "2026-01-16",
        cost=4_000_000,
        impressions=35_000,
        clicks=800,
        conversions=25,
        overwrite=True,
    )
    assert overwritten.status_code == 201
    assert db_scalar(db_path, "SELECT COUNT(*) FROM detection_results") == 15
    detail = client.get(f"/api/campaigns/{campaign['id']}", headers=accounts.staff).json()
    assert detail["campaign"]["detection_count"] == 15
    assert detail["campaign"]["monitoring_status"] in {"anomaly", "normal"}
    assert detail["series"][-1]["detection"] is None
