"""Mengekspor dataset demo bersih + akun demo ke berkas JSON untuk seed lokal frontend.

Sumber tidak diubah. Jalankan setelah database lokal berada pada kondisi seed bersih:
    python scripts/export_web_seed.py
"""

from __future__ import annotations

import csv
import json
import sqlite3
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DB_PATH = ROOT / "data" / "app.db"
SIM_DIR = ROOT / "data" / "simulated"
OUT_DIR = ROOT / "apps" / "web" / "src" / "lib" / "local"


def dump_db() -> dict[str, object]:
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    try:
        def rows(sql: str) -> list[dict[str, object]]:
            return [dict(row) for row in conn.execute(sql).fetchall()]

        users = rows(
            "SELECT id, full_name, email, password_hash, role, created_at "
            "FROM users ORDER BY CASE role WHEN 'admin' THEN 0 ELSE 1 END, full_name COLLATE NOCASE"
        )
        campaigns = rows("SELECT * FROM campaigns ORDER BY name COLLATE NOCASE")
        performance = rows(
            "SELECT * FROM performance_records ORDER BY campaign_id, record_date"
        )
        detections = rows(
            "SELECT * FROM detection_results ORDER BY campaign_id, record_id"
        )
    finally:
        conn.close()

    return {
        "schema_version": 1,
        "users": users,
        "campaigns": campaigns,
        "performance_records": performance,
        "detection_results": detections,
    }


def load_csv(path: Path) -> list[dict[str, str]]:
    with path.open(encoding="utf-8", newline="") as handle:
        return list(csv.DictReader(handle))


def dump_evaluation_dataset() -> dict[str, object]:
    campaigns = load_csv(SIM_DIR / "campaigns.csv")
    performance = load_csv(SIM_DIR / "performance.csv")
    ground_truth = load_csv(SIM_DIR / "ground_truth.csv")
    return {
        "campaigns": campaigns,
        "performance": performance,
        "ground_truth": ground_truth,
    }


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    seed = dump_db()
    (OUT_DIR / "seedData.json").write_text(
        json.dumps(seed, ensure_ascii=False, separators=(",", ":")), encoding="utf-8"
    )
    evaluation = dump_evaluation_dataset()
    (OUT_DIR / "evaluationDataset.json").write_text(
        json.dumps(evaluation, ensure_ascii=False, separators=(",", ":")), encoding="utf-8"
    )
    print(
        "Seed frontend diekspor:",
        len(seed["users"]), "pengguna,",
        len(seed["campaigns"]), "kampanye,",
        len(seed["performance_records"]), "performa,",
        len(seed["detection_results"]), "deteksi.",
    )


if __name__ == "__main__":
    main()
