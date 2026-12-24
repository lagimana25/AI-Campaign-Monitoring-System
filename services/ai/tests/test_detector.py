"""Pengujian unit mesin deteksi Isolation Forest (services/ai)."""

from __future__ import annotations

import csv
import time
from datetime import date, timedelta
from pathlib import Path

import pytest

from ai_service.detector import (
    FEATURE_NAMES,
    RECOMMENDATIONS,
    InsufficientDataError,
    ModelConfig,
    TooManyRecordsError,
    analyze_records,
    choose_recommendation,
    evaluate_predictions,
)

ROOT = Path(__file__).resolve().parents[3]
SIM_DIR = ROOT / "data" / "simulated"


def make_days(count: int, start: date = date(2026, 1, 1)) -> list[str]:
    return [(start + timedelta(days=index)).isoformat() for index in range(count)]


def baseline_records(
    count: int = 24,
    *,
    start: date = date(2026, 1, 1),
    cost: float = 5_000_000,
    impressions: int = 40_000,
    clicks: int = 900,
    conversions: int = 30,
) -> list[dict]:
    records = []
    for index, day in enumerate(make_days(count, start)):
        wave = (index % 4) * 0.04 - 0.06
        records.append(
            {
                "record_id": f"r-{index:03d}",
                "date": day,
                "cost": round(cost * (1 + wave), 2),
                "impressions": int(impressions * (1 + wave)),
                "clicks": int(clicks * (1 + wave)),
                "conversions": max(1, round(conversions * (1 + wave))),
            }
        )
    return records


def test_feature_names_match_prd():
    assert FEATURE_NAMES == [
        "cost",
        "impressions",
        "clicks",
        "conversions",
        "ctr",
        "cpc",
        "cpa",
        "cvr",
        "cost_change_pct",
        "conversions_change_pct",
    ]


def test_zero_division_metrics_are_safe():
    records = baseline_records(20)
    # Baris tanpa impresi/klik/konversi -> seluruh metrik turunan harus 0, tidak error.
    records[5] = {
        "record_id": "zero",
        "date": records[5]["date"],
        "cost": 250_000,
        "impressions": 0,
        "clicks": 0,
        "conversions": 0,
    }
    # Klik 0 tetapi konversi > 0 -> CTR, CPC, CVR 0; CPA = biaya / konversi.
    records[6] = {
        "record_id": "no-click",
        "date": records[6]["date"],
        "cost": 500_000,
        "impressions": 1_000,
        "clicks": 0,
        "conversions": 5,
    }
    result = analyze_records(records)
    by_id = {item["record_id"]: item for item in result["results"]}

    zero = by_id["zero"]["metrics"]
    assert zero["ctr"] == 0.0 and zero["cpc"] == 0.0 and zero["cpa"] == 0.0 and zero["cvr"] == 0.0

    no_click = by_id["no-click"]["metrics"]
    assert no_click["ctr"] == 0.0
    assert no_click["cpc"] == 0.0
    assert no_click["cvr"] == 0.0
    assert no_click["cpa"] == 100_000.0


def test_derived_metrics_are_computed_correctly():
    records = baseline_records(20)
    records[3] = {
        "record_id": "metric-check",
        "date": records[3]["date"],
        "cost": 1_000_000,
        "impressions": 50_000,
        "clicks": 1_000,
        "conversions": 40,
    }
    result = analyze_records(records)
    metrics = next(item["metrics"] for item in result["results"] if item["record_id"] == "metric-check")
    assert metrics["ctr"] == pytest.approx(0.02)
    assert metrics["cpc"] == pytest.approx(1_000.0)
    assert metrics["cpa"] == pytest.approx(25_000.0)
    assert metrics["cvr"] == pytest.approx(0.04)


def test_insufficient_data_below_14_days():
    with pytest.raises(InsufficientDataError) as excinfo:
        analyze_records(baseline_records(13))
    assert "minimal 14" in str(excinfo.value)
    assert excinfo.value.days == 13


def test_exactly_14_days_is_accepted():
    result = analyze_records(baseline_records(14))
    assert result["status"] == "analyzed"
    assert len(result["results"]) == 14
    assert result["summary"]["days_analyzed"] == 14


def test_seven_day_change_features():
    records = baseline_records(16)
    for index in range(8):
        records[index]["cost"] = 100_000
        records[index]["conversions"] = 10
    # Hari ke-8 (indeks 7) dibanding rata-rata 7 hari sebelumnya (indeks 0..6).
    records[7]["cost"] = 200_000
    records[7]["conversions"] = 15
    result = analyze_records(records)
    row = next(item for item in result["results"] if item["record_id"] == "r-007")
    assert row["metrics"]["cost_change_pct"] == pytest.approx(100.0, abs=0.1)
    assert row["metrics"]["conversions_change_pct"] == pytest.approx(50.0, abs=0.1)

    first = next(item for item in result["results"] if item["record_id"] == "r-000")
    assert first["metrics"]["cost_change_pct"] == 0.0
    assert first["metrics"]["conversions_change_pct"] == 0.0


def test_change_ignores_history_older_than_seven_calendar_days():
    days = make_days(14, start=date(2026, 1, 10))
    records = baseline_records(14, start=date(2026, 1, 10))
    # Tambahkan satu baris jauh di awal (9 hari sebelum hari pertama rentang).
    records.insert(
        0,
        {
            "record_id": "old",
            "date": "2026-01-01",
            "cost": 99_000_000,
            "impressions": 1_000_000,
            "clicks": 10_000,
            "conversions": 999,
        },
    )
    result = analyze_records(records)
    first_in_window = next(item for item in result["results"] if item["record_id"] == "r-000")
    assert first_in_window["metrics"]["cost_change_pct"] == 0.0
    assert first_in_window["metrics"]["conversions_change_pct"] == 0.0
    assert days[0] == "2026-01-10"


def test_model_metadata_matches_prd():
    result = analyze_records(baseline_records(20))
    model = result["model"]
    assert model["name"] == "IsolationForest"
    assert model["library"] == "scikit-learn"
    assert model["n_estimators"] == 100
    assert model["contamination"] == 0.07
    assert model["random_state"] == 42
    assert model["scaling"] == "StandardScaler"
    assert model["features"] == FEATURE_NAMES


def test_contamination_is_clamped_to_prd_range():
    assert ModelConfig(contamination=0.5).contamination == 0.10
    assert ModelConfig(contamination=0.01).contamination == 0.05
    assert ModelConfig(contamination=0.08).contamination == 0.08


def test_anomaly_has_lower_score_and_is_deterministic():
    records = baseline_records(30)
    records[20] = {
        "record_id": "spike",
        "date": records[20]["date"],
        "cost": 30_000_000,
        "impressions": 41_000,
        "clicks": 920,
        "conversions": 2,
    }
    first = analyze_records(records)
    second = analyze_records(records)
    assert [r["anomaly_score"] for r in first["results"]] == [r["anomaly_score"] for r in second["results"]]
    assert [r["is_anomaly"] for r in first["results"]] == [r["is_anomaly"] for r in second["results"]]

    by_id = {item["record_id"]: item for item in first["results"]}
    assert by_id["spike"]["is_anomaly"] is True
    normal_scores = [item["anomaly_score"] for item in first["results"] if not item["is_anomaly"]]
    assert by_id["spike"]["anomaly_score"] < max(normal_scores)


def test_results_sorted_by_date_and_complete_keys():
    records = list(reversed(baseline_records(16)))
    result = analyze_records(records)
    dates = [item["date"] for item in result["results"]]
    assert dates == sorted(dates)
    expected_keys = {
        "record_id",
        "date",
        "is_anomaly",
        "anomaly_score",
        "decision_score",
        "severity",
        "reason",
        "recommendation",
        "top_features",
        "metrics",
    }
    for item in result["results"]:
        assert expected_keys <= set(item.keys())
        assert item["severity"] in {"low", "medium", "high"}
        assert item["reason"].strip()
        assert item["recommendation"].strip()
    for key in ("days_analyzed", "records_analyzed", "anomalies_found", "by_severity", "anomaly_rate"):
        assert key in result["summary"]


def test_recommendation_templates_cover_prd_patterns():
    assert choose_recommendation("cost_up_conversion_down") == "Periksa target audiens, bidding, dan efektivitas materi iklan."
    assert choose_recommendation("low_ctr") == "Evaluasi materi kreatif dan relevansi pesan."
    assert choose_recommendation("high_clicks_low_conversion") == "Periksa landing page dan alur pembelian."
    assert choose_recommendation("cost_crash") == "Periksa apakah iklan berhenti tayang atau anggaran habis."
    assert choose_recommendation("tidak-dikenal") == RECOMMENDATIONS["fallback"]


def test_severity_uses_quantiles_and_high_is_rarest():
    records = baseline_records(60)
    # Sisipkan tiga anomali ekstrem dengan tingkat keparahan berbeda.
    records[25] = {**records[25], "cost": 25_000_000, "conversions": 1}
    records[40] = {**records[40], "impressions": 200_000, "clicks": 950, "conversions": 31}
    records[50] = {**records[50], "cost": 9_000_000, "conversions": 22}
    result = analyze_records(records)
    model = result["model"]
    severity_rank = {"low": 1, "medium": 2, "high": 3}
    anomalies = [item for item in result["results"] if item["is_anomaly"]]
    assert anomalies
    for item in anomalies:
        if item["anomaly_score"] <= model["high_threshold"]:
            expected = "high"
        elif item["anomaly_score"] <= model["medium_threshold"]:
            expected = "medium"
        else:
            expected = "low"
        assert item["severity"] == expected
    # Skor lebih rendah = lebih abnormal: rata-rata skor high < medium < low.
    groups = {key: [a["anomaly_score"] for a in anomalies if a["severity"] == key] for key in severity_rank}
    present = [key for key in ("high", "medium", "low") if groups[key]]
    averages = [sum(groups[key]) / len(groups[key]) for key in present]
    assert averages == sorted(averages)
    assert result["summary"]["by_severity"] == {key: len(groups[key]) for key in severity_rank}
    assert result["summary"]["anomalies_found"] == len(anomalies)


def test_input_validation_errors():
    records = baseline_records(15)
    bad = [dict(item) for item in records]
    bad[0]["cost"] = -1
    with pytest.raises(ValueError, match="tidak boleh negatif"):
        analyze_records(bad)

    bad = [dict(item) for item in records]
    bad[0]["clicks"] = bad[0]["impressions"] + 1
    with pytest.raises(ValueError, match="klik"):
        analyze_records(bad)

    bad = [dict(item) for item in records]
    bad[0]["impressions"] = 1000.5
    with pytest.raises(ValueError, match="bilangan bulat"):
        analyze_records(bad)

    bad = [dict(item) for item in records]
    bad[0]["date"] = "2026-13-40"
    with pytest.raises(ValueError, match="Tanggal tidak valid"):
        analyze_records(bad)

    bad = [dict(item) for item in records]
    bad[0]["cost"] = float("nan")
    with pytest.raises(ValueError, match="finite"):
        analyze_records(bad)

    with pytest.raises(ValueError):
        analyze_records([])


def test_too_many_records_rejected():
    with pytest.raises(TooManyRecordsError):
        analyze_records(baseline_records(30), ModelConfig(max_rows=20))


def test_analysis_of_1000_rows_under_10_seconds():
    records = baseline_records(1000)
    started = time.perf_counter()
    result = analyze_records(records)
    elapsed = time.perf_counter() - started
    assert len(result["results"]) == 1000
    assert elapsed < 10.0, f"Analisis 1000 baris memakan {elapsed:.2f} detik"


def test_recall_on_simulated_dataset_at_least_80_percent():
    with (SIM_DIR / "performance.csv").open(encoding="utf-8", newline="") as handle:
        performance = list(csv.DictReader(handle))
    with (SIM_DIR / "ground_truth.csv").open(encoding="utf-8", newline="") as handle:
        truth_rows = list(csv.DictReader(handle))

    truth_by_campaign: dict[str, set[str]] = {}
    for row in truth_rows:
        truth_by_campaign.setdefault(row["campaign_id"], set()).add(row["date"])

    by_campaign: dict[str, list[dict]] = {}
    for row in performance:
        by_campaign.setdefault(row["campaign_id"], []).append(
            {
                "record_id": f"{row['campaign_id']}:{row['date']}",
                "date": row["date"],
                "cost": float(row["cost"]),
                "impressions": int(row["impressions"]),
                "clicks": int(row["clicks"]),
                "conversions": int(row["conversions"]),
            }
        )

    tp = fp = fn = 0
    for campaign_id, records in by_campaign.items():
        result = analyze_records(records)
        truth_dates = truth_by_campaign.get(campaign_id, set())
        truth_map = {date: date in truth_dates for date in (r["date"] for r in records)}
        counts = evaluate_predictions(truth_dates, result["results"])
        tp += counts["tp"]
        fp += counts["fp"]
        fn += counts["fn"]
        assert sum(truth_map.values()) == len(truth_dates)

    recall = tp / (tp + fn)
    precision = tp / (tp + fp)
    assert len(truth_rows) == 28
    assert recall >= 0.80, f"Recall {recall:.2%} di bawah target 80%"
    assert precision > 0.5
