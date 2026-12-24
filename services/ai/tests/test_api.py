"""Pengujian kontrak HTTP layanan AI (`POST /analyze`, `GET /health`)."""

from __future__ import annotations

from datetime import date, timedelta

import pytest
from fastapi.testclient import TestClient

from ai_service.main import app

client = TestClient(app)


def payload(count: int = 20, **overrides) -> dict:
    records = []
    for index in range(count):
        day = date(2026, 1, 1) + timedelta(days=index)
        wave = (index % 3) * 0.03
        records.append(
            {
                "record_id": f"rec-{index:03d}",
                "date": day.isoformat(),
                "cost": 4_000_000 * (1 + wave),
                "impressions": 30_000,
                "clicks": 750,
                "conversions": 25,
            }
        )
    return {"campaign_id": "camp-test", "records": records, **overrides}


def test_health():
    response = client.get("/health")
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ok"
    assert body["model"] == "IsolationForest"
    assert body["config"]["contamination"] == 0.07
    assert body["config"]["min_days"] == 14


def test_analyze_success():
    response = client.post("/analyze", json=payload(20))
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "analyzed"
    assert body["campaign_id"] == "camp-test"
    assert len(body["results"]) == 20
    assert body["summary"]["records_analyzed"] == 20
    assert body["model"]["features"][0] == "cost"
    first = body["results"][0]
    assert first["record_id"] == "rec-000"
    assert -1.0 <= first["decision_score"] <= 1.0


def test_analyze_insufficient_data_returns_200_with_status():
    response = client.post("/analyze", json=payload(13))
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "insufficient_data"
    assert body["days_analyzed"] == 13
    assert body["minimum_days"] == 14
    assert "belum cukup" in body["message"].lower()
    assert body["results"] == []


def test_analyze_rejects_clicks_greater_than_impressions():
    body = payload(15)
    body["records"][3]["clicks"] = body["records"][3]["impressions"] + 1
    response = client.post("/analyze", json=body)
    assert response.status_code == 422
    assert "klik" in response.text.lower()


def test_analyze_rejects_negative_values_and_empty_records():
    negative = payload(15)
    negative["records"][0]["cost"] = -5
    assert client.post("/analyze", json=negative).status_code == 422

    empty = payload(15)
    empty["records"] = []
    assert client.post("/analyze", json=empty).status_code == 422


def test_analyze_rejects_invalid_date():
    body = payload(15)
    body["records"][0]["date"] = "bukan-tanggal"
    assert client.post("/analyze", json=body).status_code == 422


def test_analyze_too_many_rows_returns_413(monkeypatch):
    monkeypatch.setenv("AI_MAX_ROWS", "15")
    response = client.post("/analyze", json=payload(16))
    assert response.status_code == 413
    assert "melebihi batas" in response.json()["detail"].lower()


def test_analyze_is_deterministic_across_calls():
    body = payload(25)
    body["records"][10]["cost"] = 25_000_000
    body["records"][10]["conversions"] = 2
    first = client.post("/analyze", json=body).json()
    second = client.post("/analyze", json=body).json()
    assert [r["anomaly_score"] for r in first["results"]] == [r["anomaly_score"] for r in second["results"]]
    assert [r["is_anomaly"] for r in first["results"]] == [r["is_anomaly"] for r in second["results"]]
    assert first["summary"]["anomalies_found"] == second["summary"]["anomalies_found"]
