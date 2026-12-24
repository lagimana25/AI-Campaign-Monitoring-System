"""FR-02 Dashboard, FR-06 laporan, ekspor CSV, dan endpoint metadata."""

from __future__ import annotations

import csv
import io
from datetime import date

from api_helpers import STRONG_ANOMALY, add_series, create_campaign, db_scalar

START_40 = date(2026, 11, 11)  # 40 hari -> berakhir 2026-12-20
ANOMALY_INDEX = 37  # 2026-12-18 (di dalam 30 hari terakhir)


def seed_two_campaigns(client, accounts):
    google = create_campaign(client, accounts.admin, name="Google Performa", client_name="Klien Alfa", channel="Google Ads")
    meta = create_campaign(client, accounts.admin, name="Meta Prospek", client_name="Klien Beta", channel="Meta Ads")
    add_series(client, accounts.staff, google["id"], days=40, start=START_40, anomalies={ANOMALY_INDEX: STRONG_ANOMALY})
    add_series(client, accounts.staff, meta["id"], days=40, start=START_40)
    for campaign in (google, meta):
        response = client.post("/api/analysis/run", json={"campaign_ids": [campaign["id"]]}, headers=accounts.staff)
        assert response.status_code == 200, response.text
    return google, meta


def test_dashboard_default_period_and_summary(client, accounts, db_path):
    google, meta = seed_two_campaigns(client, accounts)
    response = client.get("/api/dashboard", headers=accounts.staff)
    assert response.status_code == 200
    body = response.json()
    assert body["period"] == {"from": "2026-11-21", "to": "2026-12-20", "days": 30}
    assert body["available_period"] == {"from": "2026-11-11", "to": "2026-12-20"}
    assert body["filters"]["channel"] == "all"
    assert len(body["filters"]["channels"]) == 5

    summary = body["summary"]
    assert summary["active_campaigns"] == 2
    assert summary["data_rows"] == 60
    expected_cost = db_scalar(
        db_path,
        "SELECT SUM(cost) FROM performance_records WHERE record_date BETWEEN '2026-11-21' AND '2026-12-20'",
    )
    expected_conversions = db_scalar(
        db_path,
        "SELECT SUM(conversions) FROM performance_records WHERE record_date BETWEEN '2026-11-21' AND '2026-12-20'",
    )
    assert summary["total_cost"] == round(expected_cost, 2)
    assert summary["total_conversions"] == expected_conversions
    open_anomalies = db_scalar(
        db_path,
        """
        SELECT COUNT(*) FROM detection_results dr JOIN performance_records pr ON pr.id = dr.record_id
        WHERE dr.is_anomaly = 1 AND dr.follow_up_status <> 'done'
          AND pr.record_date BETWEEN '2026-11-21' AND '2026-12-20'
        """,
    )
    assert summary["active_anomalies"] == open_anomalies >= 1

    previous = summary["previous_period"]
    assert previous["from"] == "2026-10-22" and previous["to"] == "2026-11-20"
    previous_cost = previous["total_cost"]
    assert previous_cost > 0
    assert summary["cost_change_pct"] == round((summary["total_cost"] - previous_cost) / previous_cost * 100, 1)

    assert len(body["trend"]) == 30
    assert body["trend"][0]["date"] == "2026-11-21" and body["trend"][-1]["date"] == "2026-12-20"
    assert round(sum(point["cost"] for point in body["trend"]), 2) == summary["total_cost"]

    assert len(body["campaigns"]) == 2
    for item in body["campaigns"]:
        assert {"period_cost", "period_conversions", "monitoring_status", "monitoring_status_label"} <= set(item.keys())
        assert item["monitoring_status"] == "anomaly"
        assert item["period_cost"] > 0

    alerts = body["alerts"]
    assert alerts["total"] == summary["active_anomalies"]
    assert 1 <= len(alerts["items"]) <= 6
    ranks = {"high": 3, "medium": 2, "low": 1}
    severities = [ranks[item["severity"]] for item in alerts["items"]]
    assert severities == sorted(severities, reverse=True)
    for item in alerts["items"]:
        assert item["is_anomaly"] is True
        assert item["follow_up_status"] != "done"
        assert item["reason"] and item["recommendation"]
        assert item["campaign_name"] in {"Google Performa", "Meta Prospek"}


def test_dashboard_channel_and_date_filters(client, accounts):
    google, meta = seed_two_campaigns(client, accounts)
    meta_only = client.get("/api/dashboard", params={"channel": "Meta Ads"}, headers=accounts.staff).json()
    assert meta_only["summary"]["active_campaigns"] == 1
    assert [item["id"] for item in meta_only["campaigns"]] == [meta["id"]]
    assert all(alert["channel"] == "Meta Ads" for alert in meta_only["alerts"]["items"])

    google_only = client.get("/api/dashboard", params={"channel": "Google Ads"}, headers=accounts.staff).json()
    assert [item["id"] for item in google_only["campaigns"]] == [google["id"]]
    assert google_only["summary"]["active_anomalies"] >= 1
    assert all(alert["channel"] == "Google Ads" for alert in google_only["alerts"]["items"])
    assert any(alert["date"] == "2026-12-18" for alert in google_only["alerts"]["items"])

    single_day = client.get("/api/dashboard", params={"from": "2026-12-18", "to": "2026-12-18"}, headers=accounts.staff).json()
    assert single_day["period"] == {"from": "2026-12-18", "to": "2026-12-18", "days": 1}
    assert len(single_day["trend"]) == 1
    assert single_day["summary"]["active_anomalies"] >= 1

    bad_channel = client.get("/api/dashboard", params={"channel": "Radio"}, headers=accounts.staff)
    assert bad_channel.status_code == 422 and bad_channel.json()["detail"]["code"] == "invalid_channel"
    bad_range = client.get("/api/dashboard", params={"from": "2026-12-20", "to": "2026-12-01"}, headers=accounts.staff)
    assert bad_range.status_code == 422 and bad_range.json()["detail"]["code"] == "invalid_date_range"


def test_dashboard_empty_database_has_safe_defaults(client, accounts):
    body = client.get("/api/dashboard", headers=accounts.admin).json()
    assert body["summary"]["active_campaigns"] == 0
    assert body["summary"]["total_cost"] == 0
    assert body["summary"]["cost_change_pct"] is None
    assert body["summary"]["conversions_change_pct"] is None
    assert body["trend"] == []
    assert body["campaigns"] == []
    assert body["alerts"]["items"] == []


def test_overview_report_admin_only_and_filters(client, accounts):
    google, meta = seed_two_campaigns(client, accounts)

    forbidden = client.get("/api/reports/overview", headers=accounts.staff)
    assert forbidden.status_code == 403 and forbidden.json()["detail"]["code"] == "forbidden"
    assert client.get("/api/reports/overview/export", headers=accounts.staff).status_code == 403

    overview = client.get("/api/reports/overview", headers=accounts.admin)
    assert overview.status_code == 200
    body = overview.json()
    assert body["period"] == {"from": "2026-11-21", "to": "2026-12-20"}
    assert body["summary"]["total_campaigns"] == 2
    assert body["summary"]["anomaly_campaigns"] == 2
    assert body["summary"]["normal_campaigns"] == 0
    assert body["summary"]["total_anomalies"] >= 1
    assert body["summary"]["open_anomalies"] <= body["summary"]["total_anomalies"]
    assert body["filters"]["clients"] == ["Klien Alfa", "Klien Beta"]
    assert {item["channel"] for item in body["by_channel"]} == {"Google Ads", "Meta Ads"}
    assert len(body["period_series"]) == 30
    assert sum(point["cost"] for point in body["period_series"]) == body["summary"]["total_cost"]

    by_client = client.get("/api/reports/overview", params={"client": "Klien Beta"}, headers=accounts.admin).json()
    assert by_client["summary"]["total_campaigns"] == 1
    assert [c["id"] for c in by_client["campaigns"]] == [meta["id"]]
    assert by_client["filters"]["client"] == "Klien Beta"
    assert by_client["filters"]["clients"] == ["Klien Alfa", "Klien Beta"]

    by_channel = client.get("/api/reports/overview", params={"channel": "Google Ads"}, headers=accounts.admin).json()
    assert [c["id"] for c in by_channel["campaigns"]] == [google["id"]]
    assert [item["channel"] for item in by_channel["by_channel"]] == ["Google Ads"]

    by_both = client.get("/api/reports/overview", params={"channel": "Meta Ads", "client": "Klien Alfa"}, headers=accounts.admin).json()
    assert by_both["summary"]["total_campaigns"] == 0
    assert by_both["period_series"] == []

    ranged = client.get("/api/reports/overview", params={"from": "2026-12-01", "to": "2026-12-10"}, headers=accounts.admin).json()
    assert ranged["period"] == {"from": "2026-12-01", "to": "2026-12-10"}
    assert len(ranged["period_series"]) == 10
    assert any(point["anomalies"] > 0 for point in client.get("/api/reports/overview", headers=accounts.admin).json()["period_series"])


def test_overview_export_csv(client, accounts):
    google, meta = seed_two_campaigns(client, accounts)
    response = client.get("/api/reports/overview/export", headers=accounts.admin)
    assert response.status_code == 200
    assert response.headers["content-type"].startswith("text/csv")
    assert "laporan-keseluruhan-2026-11-21-2026-12-20.csv" in response.headers["content-disposition"]
    assert response.content.startswith(b"\xef\xbb\xbf")
    rows = list(csv.reader(io.StringIO(response.content.decode("utf-8-sig"))))
    assert rows[0][:5] == ["nama_kampanye", "klien", "kanal", "status_kampanye", "status_monitoring"]
    assert len(rows) == 3
    assert {row[0] for row in rows[1:]} == {"Google Performa", "Meta Prospek"}
    assert all(row[4] in {"Normal", "Anomali", "Belum Dianalisis", "Data Belum Cukup"} for row in rows[1:])

    filtered = client.get("/api/reports/overview/export", params={"client": "Klien Beta"}, headers=accounts.admin)
    filtered_rows = list(csv.reader(io.StringIO(filtered.content.decode("utf-8-sig"))))
    assert len(filtered_rows) == 2 and filtered_rows[1][0] == "Meta Prospek"


def test_campaign_report_and_export(client, accounts):
    google, meta = seed_two_campaigns(client, accounts)
    run = client.post("/api/analysis/run", json={"campaign_ids": [google["id"]]}, headers=accounts.staff).json()["campaigns"][0]

    report = client.get(f"/api/reports/campaign/{google['id']}", headers=accounts.staff)
    assert report.status_code == 200
    body = report.json()
    assert body["campaign"]["id"] == google["id"]
    assert body["period"] == {"from": "2026-11-11", "to": "2026-12-20"}
    summary = body["summary"]
    assert summary["records_count"] == 40
    assert summary["analyzed_count"] == 40
    assert summary["unanalyzed_count"] == 0
    assert summary["anomalies_count"] == run["anomalies_found"]
    assert summary["normal_count"] == 40 - run["anomalies_found"]
    assert sum(summary["by_severity"].values()) == run["anomalies_found"]
    assert sum(summary["follow_up_counts"].values()) == run["anomalies_found"]
    assert summary["open_anomalies"] == run["anomalies_found"]
    assert summary["ctr"] > 0 and summary["cpc"] > 0 and summary["cpa"] > 0 and summary["cvr"] > 0
    assert len(body["series"]) == 40
    assert body["analysis"]["model"] == "IsolationForest"
    assert body["analysis"]["last_analyzed_at"]
    assert body["analysis"]["last_analyzed_by_name"] == "Staff Pengujian"
    assert body["anomalies"]
    assert all(item["campaign_name"] == "Google Performa" for item in body["anomalies"])
    assert any(item["date"] == "2026-12-18" for item in body["anomalies"])

    ranged = client.get(
        f"/api/reports/campaign/{google['id']}",
        params={"from": "2026-12-14", "to": "2026-12-20"},
        headers=accounts.admin,
    ).json()
    assert ranged["period"] == {"from": "2026-12-14", "to": "2026-12-20"}
    assert ranged["summary"]["records_count"] == 7
    assert len(ranged["series"]) == 7

    fresh = create_campaign(client, accounts.admin, name="Kampanye Baru Dianalisis")
    add_series(client, accounts.staff, fresh["id"], days=3)
    unanalyzed = client.get(f"/api/reports/campaign/{fresh['id']}", headers=accounts.staff).json()
    assert unanalyzed["summary"]["analyzed_count"] == 0
    assert unanalyzed["summary"]["unanalyzed_count"] == 3
    assert unanalyzed["analysis"]["last_analyzed_at"] is None
    assert len(unanalyzed["series"]) == 3
    assert all(item["detection"] is None for item in unanalyzed["series"])
    assert meta["id"] != fresh["id"]

    assert client.get("/api/reports/campaign/tidak-ada", headers=accounts.staff).json()["detail"]["code"] == "campaign_not_found"
    bad_range = client.get(
        f"/api/reports/campaign/{google['id']}",
        params={"from": "2026-12-20", "to": "2026-12-01"},
        headers=accounts.staff,
    )
    assert bad_range.status_code == 422

    export = client.get(f"/api/reports/campaign/{google['id']}/export", headers=accounts.staff)
    assert export.status_code == 200
    assert "laporan-kampanye-" in export.headers["content-disposition"]
    assert export.content.startswith(b"\xef\xbb\xbf")
    rows = list(csv.reader(io.StringIO(export.content.decode("utf-8-sig"))))
    assert rows[0] == [
        "tanggal",
        "biaya_rp",
        "impresi",
        "klik",
        "konversi",
        "ctr_persen",
        "cpc_rp",
        "cpa_rp",
        "conversion_rate_persen",
        "status_anomali",
        "skor_anomali",
        "tingkat_keparahan",
        "alasan",
        "saran_evaluasi",
        "status_tindak_lanjut",
        "catatan_tindak_lanjut",
        "dianalisis_pada",
    ]
    assert len(rows) == 41
    anomaly_row = next(row for row in rows[1:] if row[0] == "2026-12-18")
    assert anomaly_row[9] == "Ya"
    assert anomaly_row[11] in {"Rendah", "Sedang", "Tinggi"}
    assert anomaly_row[12] and anomaly_row[13]
    assert anomaly_row[14] == "Baru"
    normal_row = next(row for row in rows[1:] if row[9] == "Tidak")
    assert normal_row[12] == "" and normal_row[11] == ""

    ranged_export = client.get(
        f"/api/reports/campaign/{google['id']}/export",
        params={"from": "2026-12-14", "to": "2026-12-20"},
        headers=accounts.admin,
    )
    ranged_rows = list(csv.reader(io.StringIO(ranged_export.content.decode("utf-8-sig"))))
    assert len(ranged_rows) == 8
    assert "2026-12-14-2026-12-20.csv" in ranged_export.headers["content-disposition"]


def test_meta_options_and_model_evaluation(client, accounts):
    google, meta = seed_two_campaigns(client, accounts)
    options = client.get("/api/meta/options", headers=accounts.staff)
    assert options.status_code == 200
    body = options.json()
    assert body["limits"] == {"min_analysis_days": 14}
    assert body["data_period"] == {"min_date": "2026-11-11", "max_date": "2026-12-20"}
    assert set(body["channels"]) == {"Google Ads", "Meta Ads", "YouTube Ads", "TikTok Ads", "Lainnya"}
    assert body["clients"] == ["Klien Alfa", "Klien Beta"]
    by_id = {item["id"]: item for item in body["campaigns"]}
    assert by_id[google["id"]]["monitoring_status"] == "anomaly"
    assert by_id[meta["id"]]["data_days"] == 40

    evaluation = client.get("/api/meta/model-evaluation", headers=accounts.staff)
    assert evaluation.status_code == 200
    report = evaluation.json()
    assert report["target"]["passed"] is True
    assert report["overall"]["recall"] >= 0.80
    assert {"precision", "recall", "f1"} <= set(report["overall"].keys())


def test_unknown_endpoint_returns_consistent_error(client):
    response = client.get("/api/tidak-ada")
    assert response.status_code == 404
    assert response.json()["detail"]["code"] == "http_error"
    assert response.json()["detail"]["message"] == "Endpoint tidak ditemukan."
