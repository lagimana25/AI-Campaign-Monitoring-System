"""Memuat dataset simulasi ke database lokal, termasuk hasil analisis awal.

Menjalankan ulang skrip ini akan mereset seluruh tabel runtime lokal dan mengisi
kembali data dummy. Gunakan: python scripts/seed_demo.py [--if-empty]

Opsi --if-empty hanya mengisi database yang seluruh tabelnya masih kosong; database
yang sudah berisi data (mis. database online yang persisten) tidak diubah.
"""

from __future__ import annotations

import argparse
import csv
import os
import sys
import uuid
from collections import defaultdict
from datetime import date, timedelta
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "services" / "ai"))
sys.path.insert(0, str(ROOT / "services" / "api"))
sys.path.insert(0, str(ROOT / "scripts"))

from ai_service.detector import ModelConfig, analyze_records  # noqa: E402
from api_service.config import load_settings  # noqa: E402
from api_service.db import connect, init_db, transaction  # noqa: E402
from api_service.security import hash_password  # noqa: E402

SIM_DIR = ROOT / "data" / "simulated"
NS = uuid.UUID("7f1c2d5e-5a0c-4c64-9d7e-0a11c0ffee01")


def stable_id(kind: str, key: str) -> str:
    return str(uuid.uuid5(NS, f"{kind}:{key}"))


USERS = [
    {
        "id": stable_id("user", "admin"),
        "full_name": "Rina Wulandari",
        "email": "admin@monitor.local",
        "password": "Admin123!",
        "role": "admin",
        "created_at": "2026-10-15T08:00:00+00:00",
    },
    {
        "id": stable_id("user", "admin2"),
        "full_name": "Bagas Pratama",
        "email": "bagas@monitor.local",
        "password": "Admin123!",
        "role": "admin",
        "created_at": "2026-10-15T08:05:00+00:00",
    },
    {
        "id": stable_id("user", "staff"),
        "full_name": "Alya Putri",
        "email": "staff@monitor.local",
        "password": "Staff123!",
        "role": "marketing_staff",
        "created_at": "2026-10-15T08:10:00+00:00",
    },
    {
        "id": stable_id("user", "staff2"),
        "full_name": "Dimas Saputra",
        "email": "dimas@monitor.local",
        "password": "Staff123!",
        "role": "marketing_staff",
        "created_at": "2026-10-15T08:15:00+00:00",
    },
]


def load_csv(path: Path) -> list[dict[str, str]]:
    with path.open(encoding="utf-8", newline="") as handle:
        return list(csv.DictReader(handle))


def ensure_dataset() -> None:
    required = [SIM_DIR / "campaigns.csv", SIM_DIR / "performance.csv", SIM_DIR / "ground_truth.csv"]
    if all(path.exists() for path in required):
        return
    print("Dataset simulasi belum lengkap; membuat ulang data simulasi...")
    import generate_data  # noqa: PLC0415

    generate_data.main()


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Isi database demo AI Campaign Monitoring System.")
    parser.add_argument(
        "--if-empty",
        action="store_true",
        help="Hanya seed bila database belum memiliki data (aman untuk restart layanan online).",
    )
    return parser.parse_args(argv)


def has_existing_data(db_path: Path) -> bool:
    conn = connect(db_path)
    try:
        for table in ("users", "campaigns", "performance_records", "detection_results"):
            row = conn.execute(f"SELECT 1 FROM {table} LIMIT 1").fetchone()
            if row is not None:
                return True
        return False
    finally:
        conn.close()


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    ensure_dataset()
    settings = load_settings()
    init_db(settings.database_path)

    if args.if_empty and has_existing_data(settings.database_path):
        print(f"Seed dilewati: database sudah berisi data ({settings.database_path}).")
        return 0

    campaign_rows = load_csv(SIM_DIR / "campaigns.csv")
    performance_rows = load_csv(SIM_DIR / "performance.csv")

    admin_id = stable_id("user", "admin")
    staff_id = stable_id("user", "staff")

    records_by_campaign: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for row in performance_rows:
        cid = row["campaign_id"]
        record_id = stable_id("performance", f"{cid}:{row['date']}")
        records_by_campaign[cid].append(
            {
                "id": record_id,
                "campaign_id": cid,
                "date": row["date"],
                "cost": float(row["cost"]),
                "impressions": int(row["impressions"]),
                "clicks": int(row["clicks"]),
                "conversions": int(row["conversions"]),
            }
        )

    config = ModelConfig(
        contamination=float(os.getenv("AI_CONTAMINATION", "0.07")),
        min_days=int(os.getenv("AI_MIN_DAYS", "14")),
    )

    conn = connect(settings.database_path)
    total_detections = 0
    total_anomalies = 0
    follow_up_totals = {"new": 0, "reviewing": 0, "done": 0}
    try:
        with transaction(conn):
            conn.execute("DELETE FROM detection_results")
            conn.execute("DELETE FROM performance_records")
            conn.execute("DELETE FROM campaigns")
            conn.execute("DELETE FROM users")

            for user in USERS:
                conn.execute(
                    """
                    INSERT INTO users (id, full_name, email, password_hash, role, created_at)
                    VALUES (?, ?, ?, ?, ?, ?)
                    """,
                    (
                        user["id"],
                        user["full_name"],
                        user["email"],
                        hash_password(user["password"]),
                        user["role"],
                        user["created_at"],
                    ),
                )

            for campaign_index, campaign in enumerate(campaign_rows):
                start = date.fromisoformat(campaign["start_date"])
                created_at = f"{(start - timedelta(days=3)).isoformat()}T09:00:00+00:00"
                conn.execute(
                    """
                    INSERT INTO campaigns
                        (id, name, client_name, channel, start_date, end_date, total_budget, status,
                         created_by, created_at, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        campaign["id"],
                        campaign["name"],
                        campaign["client_name"],
                        campaign["channel"],
                        campaign["start_date"],
                        campaign["end_date"],
                        float(campaign["total_budget"]),
                        campaign["status"],
                        admin_id,
                        created_at,
                        created_at,
                    ),
                )
                for record in records_by_campaign[campaign["id"]]:
                    created = f"{record['date']}T17:00:00+00:00"
                    conn.execute(
                        """
                        INSERT INTO performance_records
                            (id, campaign_id, record_date, cost, impressions, clicks, conversions,
                             input_by, created_at, updated_at)
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                        """,
                        (
                            record["id"],
                            record["campaign_id"],
                            record["date"],
                            record["cost"],
                            record["impressions"],
                            record["clicks"],
                            record["conversions"],
                            staff_id,
                            created,
                            created,
                        ),
                    )

                result = analyze_records(
                    [
                        {
                            "record_id": record["id"],
                            "date": record["date"],
                            "cost": record["cost"],
                            "impressions": record["impressions"],
                            "clicks": record["clicks"],
                            "conversions": record["conversions"],
                        }
                        for record in records_by_campaign[campaign["id"]]
                    ],
                    config,
                )

                analyzed_at = f"{max(r['date'] for r in records_by_campaign[campaign['id']])}T21:00:00+00:00"
                anomaly_dates = sorted(item["date"] for item in result["results"] if item["is_anomaly"])
                follow_up_by_date: dict[str, tuple[str, str | None]] = {}
                # Setiap kampanye ketiga: seluruh anomali sudah selesai ditindaklanjuti
                # sehingga status monitoringnya kembali "Normal" (contoh siklus tindak lanjut tuntas).
                all_resolved = campaign_index % 3 == 2
                for index, anomaly_date in enumerate(anomaly_dates):
                    if all_resolved or index < len(anomaly_dates) - 2:
                        status = "done"
                        note = "Sudah dievaluasi bersama tim media buying; optimasi lanjutan dijadwalkan."
                    elif index == len(anomaly_dates) - 2:
                        status = "reviewing"
                        note = "Sedang ditinjau oleh tim performance marketing."
                    else:
                        status = "new"
                        note = None
                    follow_up_by_date[anomaly_date] = (status, note)
                    follow_up_totals[status] += 1

                for item in result["results"]:
                    if item["is_anomaly"]:
                        total_anomalies += 1
                        follow_up_status, follow_up_note = follow_up_by_date[item["date"]]
                    else:
                        follow_up_status, follow_up_note = "new", None
                    total_detections += 1
                    conn.execute(
                        """
                        INSERT INTO detection_results
                            (id, campaign_id, record_id, is_anomaly, anomaly_score, severity, reason,
                             recommendation, follow_up_status, follow_up_note, analyzed_by, analyzed_at)
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                        """,
                        (
                            stable_id("detection", f"{campaign['id']}:{item['date']}"),
                            campaign["id"],
                            item["record_id"],
                            1 if item["is_anomaly"] else 0,
                            float(item["anomaly_score"]),
                            item["severity"],
                            item["reason"],
                            item["recommendation"],
                            follow_up_status,
                            follow_up_note,
                            staff_id,
                            analyzed_at,
                        ),
                    )
    finally:
        conn.close()

    print("Seed data dummy selesai.")
    print(f"  Database          : {settings.database_path}")
    print(f"  Pengguna          : {len(USERS)}")
    print(f"  Kampanye          : {len(campaign_rows)}")
    print(f"  Baris performa    : {len(performance_rows)}")
    print(f"  Hasil deteksi     : {total_detections} ({total_anomalies} anomali)")
    print(f"  Tindak lanjut     : {follow_up_totals}")
    print("")
    print("Akun demo:")
    print("  Admin            : admin@monitor.local / Admin123!")
    print("  Admin 2          : bagas@monitor.local / Admin123!")
    print("  Marketing Staff  : staff@monitor.local / Staff123!")
    print("  Marketing Staff 2: dimas@monitor.local / Staff123!")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
