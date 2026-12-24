"""Evaluasi model Isolation Forest pada dataset simulasi berlabel.

Menggunakan jalur inferensi yang sama dengan layanan AI (`analyze_records`),
lalu menghitung precision, recall, F1, dan recall per jenis anomali.

Output: reports/model_evaluation.json
"""

from __future__ import annotations

import csv
import json
import os
import sys
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "services" / "ai"))

from ai_service.detector import ModelConfig, analyze_records, evaluate_predictions  # noqa: E402

SIM_DIR = ROOT / "data" / "simulated"
REPORT_PATH = ROOT / "reports" / "model_evaluation.json"


def load_csv(path: Path) -> list[dict[str, str]]:
    with path.open(encoding="utf-8", newline="") as handle:
        return list(csv.DictReader(handle))


def to_record(row: dict[str, str]) -> dict[str, Any]:
    return {
        "record_id": f"{row['campaign_id']}:{row['date']}",
        "date": row["date"],
        "cost": float(row["cost"]),
        "impressions": int(row["impressions"]),
        "clicks": int(row["clicks"]),
        "conversions": int(row["conversions"]),
    }


def combine_metrics(tp: int, fp: int, fn: int, tn: int) -> dict[str, Any]:
    precision = tp / (tp + fp) if (tp + fp) else 0.0
    recall = tp / (tp + fn) if (tp + fn) else 0.0
    f1 = (2 * precision * recall / (precision + recall)) if (precision + recall) else 0.0
    total = tp + fp + fn + tn
    accuracy = (tp + tn) / total if total else 0.0
    return {
        "tp": tp,
        "fp": fp,
        "fn": fn,
        "tn": tn,
        "precision": round(precision, 4),
        "recall": round(recall, 4),
        "f1": round(f1, 4),
        "accuracy": round(accuracy, 4),
    }


def main() -> int:
    campaigns_rows = load_csv(SIM_DIR / "campaigns.csv")
    performance_rows = load_csv(SIM_DIR / "performance.csv")
    truth_rows = load_csv(SIM_DIR / "ground_truth.csv")
    if not performance_rows or not truth_rows:
        print("Dataset belum tersedia. Jalankan: python scripts/generate_data.py")
        return 1

    contamination = float(os.getenv("AI_CONTAMINATION", "0.07"))
    min_days = int(os.getenv("AI_MIN_DAYS", "14"))
    config = ModelConfig(contamination=contamination, min_days=min_days)

    records_by_campaign: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for row in performance_rows:
        records_by_campaign[row["campaign_id"]].append(to_record(row))

    truth_by_campaign: dict[str, list[dict[str, str]]] = defaultdict(list)
    for row in truth_rows:
        truth_by_campaign[row["campaign_id"]].append(row)

    campaigns_by_id = {row["id"]: row for row in campaigns_rows}

    per_campaign: list[dict[str, Any]] = []
    predictions_by_campaign: dict[str, list[dict[str, Any]]] = {}
    totals = {"tp": 0, "fp": 0, "fn": 0, "tn": 0}
    false_negatives: list[dict[str, Any]] = []
    false_positives: list[dict[str, Any]] = []

    for cid, records in records_by_campaign.items():
        result = analyze_records(records, config)
        predictions = result["results"]
        predictions_by_campaign[cid] = predictions
        truth_dates = [t["date"] for t in truth_by_campaign.get(cid, [])]
        metrics = evaluate_predictions(truth_dates, predictions)
        for key in totals:
            totals[key] += metrics[key]
        campaign = campaigns_by_id[cid]
        per_campaign.append(
            {
                "campaign_id": cid,
                "name": campaign["name"],
                "channel": campaign["channel"],
                "records": len(records),
                "injected_anomalies": len(truth_dates),
                "days_analyzed": result["summary"]["days_analyzed"],
                "anomalies_detected": result["summary"]["anomalies_found"],
                **metrics,
            }
        )

        truth_map = {t["date"]: t for t in truth_by_campaign.get(cid, [])}
        pred_map = {p["date"]: p for p in predictions}
        for date_value, truth in truth_map.items():
            pred = pred_map[date_value]
            if not pred["is_anomaly"]:
                false_negatives.append(
                    {
                        "campaign": campaign["name"],
                        "date": date_value,
                        "anomaly_type": truth["anomaly_type"],
                        "anomaly_score": pred["anomaly_score"],
                        "reason": pred["reason"],
                    }
                )
        for pred in predictions:
            if pred["is_anomaly"] and pred["date"] not in truth_map:
                false_positives.append(
                    {
                        "campaign": campaign["name"],
                        "date": pred["date"],
                        "anomaly_score": pred["anomaly_score"],
                        "severity": pred["severity"],
                        "reason": pred["reason"],
                    }
                )

    overall = combine_metrics(**totals)

    # Recall per jenis anomali yang disisipkan.
    type_stats: dict[str, dict[str, int]] = defaultdict(lambda: {"injected": 0, "detected": 0})
    for truth in truth_rows:
        key = truth["anomaly_type"]
        type_stats[key]["injected"] += 1
        pred_map = {p["date"]: p for p in predictions_by_campaign[truth["campaign_id"]]}
        if pred_map[truth["date"]]["is_anomaly"]:
            type_stats[key]["detected"] += 1
    per_type = [
        {
            "anomaly_type": key,
            "label": next(t["anomaly_label"] for t in truth_rows if t["anomaly_type"] == key),
            "injected": stats["injected"],
            "detected": stats["detected"],
            "recall": round(stats["detected"] / stats["injected"], 4) if stats["injected"] else 0.0,
        }
        for key, stats in sorted(type_stats.items())
    ]

    # Recall per kanal.
    channel_stats: dict[str, dict[str, int]] = defaultdict(lambda: {"injected": 0, "detected": 0})
    for truth in truth_rows:
        channel = campaigns_by_id[truth["campaign_id"]]["channel"]
        channel_stats[channel]["injected"] += 1
        pred_map = {p["date"]: p for p in predictions_by_campaign[truth["campaign_id"]]}
        if pred_map[truth["date"]]["is_anomaly"]:
            channel_stats[channel]["detected"] += 1
    per_channel = [
        {
            "channel": channel,
            "injected": stats["injected"],
            "detected": stats["detected"],
            "recall": round(stats["detected"] / stats["injected"], 4) if stats["injected"] else 0.0,
        }
        for channel, stats in sorted(channel_stats.items())
    ]

    report = {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "dataset": {
            "campaigns": len(campaigns_rows),
            "records": len(performance_rows),
            "injected_anomalies": len(truth_rows),
            "anomaly_rate": round(len(truth_rows) / len(performance_rows), 4),
            "source": "data/simulated (data dummy deterministik)",
        },
        "model": {
            "name": "IsolationForest",
            "library": "scikit-learn",
            "n_estimators": config.n_estimators,
            "contamination": config.contamination,
            "random_state": config.random_state,
            "min_days": config.min_days,
            "features": result["model"]["features"],
            "scaling": "StandardScaler",
        },
        "target": {
            "recall_min": 0.80,
            "passed": overall["recall"] >= 0.80,
        },
        "overall": overall,
        "per_campaign": per_campaign,
        "per_anomaly_type": per_type,
        "per_channel": per_channel,
        "false_negatives": false_negatives,
        "false_positives": false_positives,
    }

    REPORT_PATH.parent.mkdir(parents=True, exist_ok=True)
    REPORT_PATH.write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8")

    print("Evaluasi Model Isolation Forest")
    print(f"  Data          : {report['dataset']['records']} baris, {report['dataset']['injected_anomalies']} anomali ({report['dataset']['anomaly_rate'] * 100:.2f}%)")
    print(f"  Precision     : {overall['precision'] * 100:.2f}%  (TP={overall['tp']}, FP={overall['fp']})")
    print(f"  Recall        : {overall['recall'] * 100:.2f}%  (TP={overall['tp']}, FN={overall['fn']})  target >= 80% -> {'LULUS' if report['target']['passed'] else 'BELUM'}")
    print(f"  F1-score      : {overall['f1'] * 100:.2f}%")
    print("  Recall per jenis anomali:")
    for item in per_type:
        print(f"    - {item['anomaly_type']:<26} {item['detected']}/{item['injected']} ({item['recall'] * 100:.1f}%)")
    print(f"  Laporan JSON  : {REPORT_PATH}")
    return 0 if report["target"]["passed"] else 2


if __name__ == "__main__":
    raise SystemExit(main())
