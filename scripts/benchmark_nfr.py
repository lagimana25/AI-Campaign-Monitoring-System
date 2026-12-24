"""Benchmark NFR: dashboard < 3 detik dan analisis 1.000 baris < 10 detik.

Dijalankan terhadap layanan yang sedang hidup (default http://127.0.0.1:8000):

    .\\.venv\\Scripts\\python.exe scripts\\benchmark_nfr.py
    .\\.venv\\Scripts\\python.exe scripts\\benchmark_nfr.py --api http://127.0.0.1:8000 --runs 9

Skrip ini MENGUBAH database sementara waktu:
  1. Membuat kampanye sementara "Bench 1000 Baris (sementara)".
  2. Mengimpor CSV 1.000 baris (commit) lalu menjalankan analisis 1.000 baris 3x.
  3. Menghapus kembali kampanye sementara itu (cascade ke performa & deteksi).

Data seed lain tidak disentuh. Bila skrip terhenti di tengah jalan, jalankan
``python scripts/bootstrap.py --reseed`` untuk mengembalikan seed bersih.
Output: JSON berisi ringkasan min/median/max (ms) tiap pengukuran.
"""

from __future__ import annotations

import argparse
import csv
import io
import json
import os
import random
import statistics
import time
from datetime import date, timedelta
from typing import Any

import httpx

BENCH_NAME = "Bench 1000 Baris (sementara)"
BENCH_CLIENT = "Bench NFR"


def summarize(samples: list[float]) -> dict[str, float]:
    return {
        "runs": len(samples),
        "min_ms": round(min(samples), 1),
        "median_ms": round(statistics.median(samples), 1),
        "max_ms": round(max(samples), 1),
    }


def build_csv(campaign_id: str, total_rows: int = 1000) -> bytes:
    rng = random.Random(20261221)
    start = date(2024, 1, 1)
    buffer = io.StringIO()
    writer = csv.writer(buffer, lineterminator="\n")
    writer.writerow(["campaign_id", "date", "cost", "impressions", "clicks", "conversions"])
    for i in range(total_rows):
        d = start + timedelta(days=i)
        weekend = d.weekday() >= 5
        cost = 5_000_000 * (0.86 if weekend else 1.08) * (1 + rng.uniform(-0.06, 0.06))
        impressions = int(62_000 * (0.9 if weekend else 1.05) * (1 + rng.uniform(-0.05, 0.05)))
        ctr = 0.031 * (1 + rng.uniform(-0.08, 0.08))
        clicks = max(0, min(impressions, int(impressions * ctr)))
        cvr = 0.029 * (1 + rng.uniform(-0.1, 0.1))
        conversions = max(0, int(clicks * cvr))
        if i in range(120, total_rows, 97):  # ~9 anomali: lonjakan biaya + konversi turun
            cost *= 1.75
            conversions = int(conversions * 0.35)
        elif i % 131 == 0:
            clicks = min(int(clicks * 1.9), impressions)
            conversions = int(conversions * 0.5)
        writer.writerow([campaign_id, d.isoformat(), round(cost), impressions, clicks, conversions])
    return buffer.getvalue().encode("utf-8")


def main() -> int:
    parser = argparse.ArgumentParser(description="Benchmark NFR AI Campaign Monitoring System.")
    parser.add_argument("--api", default=os.getenv("API_URL", "http://127.0.0.1:8000"), help="Base URL API lokal")
    parser.add_argument("--runs", type=int, default=9, help="Jumlah pengulangan untuk endpoint baca (default 9)")
    args = parser.parse_args()

    client = httpx.Client(base_url=args.api.rstrip("/"), timeout=120.0)

    def login(email: str, password: str) -> dict[str, str]:
        response = client.post("/api/auth/login", json={"email": email, "password": password})
        response.raise_for_status()
        return {"Authorization": f"Bearer {response.json()['access_token']}"}

    def timed(method: str, url: str, headers: dict[str, str] | None = None, **kwargs: Any) -> tuple[httpx.Response, float]:
        start = time.perf_counter()
        response = client.request(method, url, headers=headers, **kwargs)
        return response, (time.perf_counter() - start) * 1000

    try:
        admin = login("admin@monitor.local", "Admin123!")
        staff = login("staff@monitor.local", "Staff123!")
    except httpx.HTTPError as exc:
        print(f"Gagal login ke API {args.api}: {exc}. Pastikan layanan berjalan (node scripts/dev.mjs).")
        return 1

    results: dict[str, Any] = {"api": args.api}

    # 1) Endpoint baca: dashboard, laporan, ekspor, me, login.
    reads = [
        ("dashboard_default", "GET", "/api/dashboard", admin),
        ("dashboard_filtered", "GET", "/api/dashboard?channel=Google+Ads&from=2026-12-01&to=2026-12-10", admin),
        ("reports_overview", "GET", "/api/reports/overview", admin),
        ("reports_campaign_alwayson", "GET", "/api/reports/campaign/257cd1ea-963c-5867-9ec5-220445a1eea9", admin),
        ("reports_overview_export", "GET", "/api/reports/overview/export", admin),
        ("reports_campaign_export", "GET", "/api/reports/campaign/257cd1ea-963c-5867-9ec5-220445a1eea9/export", admin),
        ("auth_me", "GET", "/api/auth/me", staff),
    ]
    read_results: dict[str, Any] = {}
    for label, method, path, headers in reads:
        samples: list[float] = []
        status = None
        size = None
        for _ in range(args.runs):
            response, ms = timed(method, path, headers=headers)
            status, size = response.status_code, len(response.content)
            samples.append(ms)
        read_results[label] = {**summarize(samples), "status": status, "bytes": size}
    login_samples: list[float] = []
    for _ in range(args.runs):
        response, ms = timed("POST", "/api/auth/login", json={"email": "admin@monitor.local", "password": "Admin123!"})
        login_samples.append(ms)
    read_results["auth_login"] = {**summarize(login_samples), "status": response.status_code}
    results["reads"] = read_results

    # 2) Analisis 1.000 baris end-to-end: buat kampanye sementara -> impor CSV -> analisis 3x.
    campaign_id: str | None = None
    try:
        response = client.post(
            "/api/campaigns",
            headers=admin,
            json={
                "name": BENCH_NAME,
                "client_name": BENCH_CLIENT,
                "channel": "Google Ads",
                "start_date": "2024-01-01",
                "end_date": "2027-12-31",
                "total_budget": 5_000_000_000,
                "status": "active",
            },
        )
        response.raise_for_status()
        campaign_id = response.json()["campaign"]["id"]

        csv_bytes = build_csv(campaign_id)
        response, import_ms = timed(
            "POST",
            "/api/performance/import/commit",
            headers=staff,
            files={"file": ("bench-1000.csv", csv_bytes, "text/csv")},
            data={"overwrite": "true"},
        )
        response.raise_for_status()
        import_body = response.json()

        analysis_samples: list[float] = []
        analysis_body: dict[str, Any] | None = None
        last_status: int | None = None
        for _ in range(3):
            response, ms = timed(
                "POST",
                "/api/analysis/run",
                headers=staff,
                json={
                    "campaign_ids": [campaign_id],
                    "all_campaigns": False,
                    "date_from": "2024-01-01",
                    "date_to": (date(2024, 1, 1) + timedelta(days=999)).isoformat(),
                },
            )
            last_status = response.status_code
            if response.status_code != 200:
                print("ANALYSIS ERROR", response.status_code, response.text[:500])
                break
            analysis_samples.append(ms)
            analysis_body = response.json()

        analysis: dict[str, Any] = {"status": last_status}
        if analysis_samples:
            analysis.update(summarize(analysis_samples))
        if analysis_body:
            analysis["body_excerpt"] = {
                key: analysis_body[key] for key in ("status", "message", "totals") if key in analysis_body
            }
        results["nfr_analysis_1000_rows"] = {
            "csv_bytes": len(csv_bytes),
            "import_commit": {
                "status": 200,
                "elapsed_ms": round(import_ms, 1),
                "message": import_body.get("message"),
                "summary": import_body.get("summary"),
            },
            "analysis": analysis,
        }
    finally:
        if campaign_id:
            cleanup, _ = timed("DELETE", f"/api/campaigns/{campaign_id}", headers=admin)
            results["benchmark_campaign_removed"] = cleanup.status_code == 200 and cleanup.json().get("deleted_id") == campaign_id
        client.close()

    print(json.dumps(results, indent=2, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
