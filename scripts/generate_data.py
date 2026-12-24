"""Membuat dataset simulasi deterministik untuk AI Campaign Monitoring System.

Output:
  data/simulated/campaigns.csv
  data/simulated/performance.csv
  data/simulated/ground_truth.csv
  data/examples/performance_upload_demo.csv

Seluruh nama klien, kampanye, dan angka adalah fiktif (data dummy).
"""

from __future__ import annotations

import csv
import random
import uuid
from dataclasses import dataclass
from datetime import date, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SIM_DIR = ROOT / "data" / "simulated"
EXAMPLE_DIR = ROOT / "data" / "examples"

DATA_END = date(2026, 12, 20)
UUID_NAMESPACE = uuid.UUID("7f1c2d5e-5a0c-4c64-9d7e-0a11c0ffee01")

CHANNEL_BASE = {
    "Google Ads": {"impressions": 31000, "ctr": 0.061, "cvr": 0.049, "cpc": 3750},
    "Meta Ads": {"impressions": 88000, "ctr": 0.020, "cvr": 0.039, "cpc": 3050},
    "YouTube Ads": {"impressions": 205000, "ctr": 0.0074, "cvr": 0.025, "cpc": 2600},
    "TikTok Ads": {"impressions": 142000, "ctr": 0.0128, "cvr": 0.031, "cpc": 2800},
}


@dataclass(frozen=True)
class CampaignSpec:
    slug: str
    name: str
    client_name: str
    channel: str
    days: int
    status: str
    end_date: date
    anomalies: int
    seed: int
    scale: float = 1.0


CAMPAIGN_SPECS = [
    CampaignSpec("c01", "Always-On Performance Q4", "Nusantara Retail", "Google Ads", 60, "active", DATA_END, 4, 101, 1.08),
    CampaignSpec("c02", "Year-End Sale Conversion", "Sinar Kopi Nusantara", "Meta Ads", 52, "active", DATA_END, 3, 102, 0.96),
    CampaignSpec("c03", "Brand Video Boost", "Aksara Living", "YouTube Ads", 45, "active", DATA_END, 3, 103, 1.02),
    CampaignSpec("c04", "Gen Z Discovery Push", "Rasa Lokal", "TikTok Ads", 40, "active", DATA_END, 2, 104, 1.12),
    CampaignSpec("c05", "Search Demand Capture", "Nusantara Retail", "Google Ads", 55, "active", DATA_END, 4, 105, 0.86),
    CampaignSpec("c06", "Retargeting Cart Recovery", "Sinar Kopi Nusantara", "Meta Ads", 48, "active", DATA_END, 3, 106, 0.82),
    CampaignSpec("c07", "High-Intent Search", "Aksara Living", "Google Ads", 50, "active", DATA_END, 3, 107, 0.93),
    CampaignSpec("c08", "Short Video Awareness", "Rasa Lokal", "YouTube Ads", 38, "active", DATA_END, 2, 108, 1.06),
    CampaignSpec("c09", "Festival Campaign", "Sinar Kopi Nusantara", "TikTok Ads", 35, "finished", date(2026, 12, 5), 2, 109, 0.98),
    CampaignSpec("c10", "Mid-Season Promo", "Aksara Living", "Meta Ads", 32, "finished", date(2026, 11, 25), 2, 110, 0.9),
]

ANOMALY_TYPES = [
    "cost_spike_conv_drop",
    "ctr_collapse",
    "click_surge_low_conv",
    "cost_crash",
]

ANOMALY_LABELS = {
    "cost_spike_conv_drop": "Biaya naik, konversi turun",
    "ctr_collapse": "CTR anjlok, impresi naik",
    "click_surge_low_conv": "Klik tinggi, konversi turun",
    "cost_crash": "Biaya turun drastis",
}

DOW_TRAFFIC = [0.94, 1.03, 1.05, 1.07, 1.01, 0.86, 0.81]
DOW_CONVERSION = [0.95, 1.02, 1.04, 1.06, 1.00, 0.90, 0.86]


def campaign_id(slug: str) -> str:
    return str(uuid.uuid5(UUID_NAMESPACE, f"campaign:{slug}"))


def rng_scale(rng: random.Random, spread: float) -> float:
    return max(0.78, min(1.22, rng.gauss(1.0, spread)))


def generate_rows(spec: CampaignSpec, start_index: int) -> tuple[list[dict], list[dict], int]:
    rng = random.Random(spec.seed)
    base = CHANNEL_BASE[spec.channel]
    start_date = spec.end_date - timedelta(days=spec.days - 1)
    cid = campaign_id(spec.slug)

    # Variasi dasar antarkampanye agar setiap kampanye punya "kepribadian" data.
    base_impr = base["impressions"] * spec.scale
    base_ctr = base["ctr"] * rng.uniform(0.9, 1.12)
    base_cvr = base["cvr"] * rng.uniform(0.9, 1.1)
    base_cpc = base["cpc"] * rng.uniform(0.92, 1.08)

    baseline: list[dict] = []
    for idx in range(spec.days):
        day = start_date + timedelta(days=idx)
        dow = day.weekday()
        impressions = round(base_impr * DOW_TRAFFIC[dow] * rng_scale(rng, 0.055))
        impressions = max(100, impressions)
        ctr = base_ctr * rng_scale(rng, 0.06)
        clicks = max(1, round(impressions * ctr))
        clicks = min(clicks, impressions)
        cvr = base_cvr * DOW_CONVERSION[dow] * rng_scale(rng, 0.075)
        conversions = max(1, round(clicks * cvr))
        cpc = base_cpc * rng_scale(rng, 0.035)
        cost = round(clicks * cpc / 1000) * 1000
        baseline.append(
            {
                "campaign_id": cid,
                "campaign_slug": spec.slug,
                "date": day.isoformat(),
                "cost": float(cost),
                "impressions": int(impressions),
                "clicks": int(clicks),
                "conversions": int(conversions),
                "_day_index": idx,
            }
        )

    # Pilih posisi anomali: tidak di 8 hari pertama, berjarak minimal 8 hari,
    # dan tidak saling berdekatan agar jendela 7 hari sebelumnya tetap bersih.
    positions: list[int] = []
    if spec.anomalies > 0 and spec.days > 16:
        slot = (spec.days - 9) / spec.anomalies
        for i in range(spec.anomalies):
            candidate = 8 + round(slot * (i + 0.55) + rng.uniform(-1.5, 1.5))
            candidate = max(8, min(spec.days - 2, candidate))
            while any(abs(candidate - p) < 8 for p in positions) and candidate < spec.days - 2:
                candidate += 1
            if not any(abs(candidate - p) < 8 for p in positions):
                positions.append(candidate)
    positions.sort()

    truth: list[dict] = []
    for order, pos in enumerate(positions):
        row = baseline[pos]
        atype = ANOMALY_TYPES[(start_index + order) % len(ANOMALY_TYPES)]
        cost, impr, clicks, conv = (
            float(row["cost"]),
            int(row["impressions"]),
            int(row["clicks"]),
            int(row["conversions"]),
        )

        if atype == "cost_spike_conv_drop":
            cost = round(cost * rng.uniform(1.58, 1.86) / 1000) * 1000
            conv = max(0, round(conv * rng.uniform(0.58, 0.70)))
            clicks = max(1, round(clicks * rng.uniform(0.93, 0.98)))
        elif atype == "ctr_collapse":
            impr = round(impr * rng.uniform(1.34, 1.48))
            clicks = max(1, round(clicks * rng.uniform(0.56, 0.66)))
            cost = round(cost * rng.uniform(0.90, 1.02) / 1000) * 1000
            conv = max(0, round(conv * rng.uniform(0.62, 0.75)))
        elif atype == "click_surge_low_conv":
            clicks = min(impr, max(1, round(clicks * rng.uniform(1.36, 1.50))))
            cost = round(cost * rng.uniform(0.94, 1.08) / 1000) * 1000
            conv = max(0, round(conv * rng.uniform(0.60, 0.72)))
        elif atype == "cost_crash":
            cost = round(cost * rng.uniform(0.22, 0.33) / 1000) * 1000
            impr = round(impr * rng.uniform(0.52, 0.64))
            clicks = min(impr, max(1, round(clicks * rng.uniform(0.52, 0.64))))
            conv = max(0, round(conv * rng.uniform(0.45, 0.60)))

        row.update({"cost": float(cost), "impressions": int(impr), "clicks": int(clicks), "conversions": int(conv)})
        row["_anomaly_type"] = atype
        truth.append(
            {
                "campaign_id": cid,
                "campaign_slug": spec.slug,
                "date": row["date"],
                "anomaly_type": atype,
                "anomaly_label": ANOMALY_LABELS[atype],
            }
        )

    return baseline, truth, len(positions)


def write_csv(path: Path, fieldnames: list[str], rows: list[dict]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=fieldnames)
        writer.writeheader()
        for row in rows:
            writer.writerow({key: row.get(key, "") for key in fieldnames})


def main() -> None:
    campaigns: list[dict] = []
    performance: list[dict] = []
    ground_truth: list[dict] = []
    anomaly_counter = 0

    for spec in CAMPAIGN_SPECS:
        rows, truth, injected = generate_rows(spec, anomaly_counter)
        anomaly_counter += injected
        start_date = spec.end_date - timedelta(days=spec.days - 1)
        base_total_cost = sum(r["cost"] for r in rows)
        budget = round(base_total_cost * 1.12 / 1_000_000) * 1_000_000
        campaigns.append(
            {
                "slug": spec.slug,
                "id": campaign_id(spec.slug),
                "name": spec.name,
                "client_name": spec.client_name,
                "channel": spec.channel,
                "start_date": start_date.isoformat(),
                "end_date": spec.end_date.isoformat(),
                "total_budget": float(budget),
                "status": spec.status,
                "data_days": spec.days,
                "expected_anomalies": injected,
            }
        )
        for row in rows:
            performance.append(
                {
                    "campaign_id": row["campaign_id"],
                    "date": row["date"],
                    "cost": f"{row['cost']:.0f}",
                    "impressions": row["impressions"],
                    "clicks": row["clicks"],
                    "conversions": row["conversions"],
                }
            )
        ground_truth.extend(truth)

    performance.sort(key=lambda r: (r["campaign_id"], r["date"]))
    write_csv(
        SIM_DIR / "campaigns.csv",
        ["slug", "id", "name", "client_name", "channel", "start_date", "end_date", "total_budget", "status", "data_days", "expected_anomalies"],
        campaigns,
    )
    write_csv(
        SIM_DIR / "performance.csv",
        ["campaign_id", "date", "cost", "impressions", "clicks", "conversions"],
        performance,
    )
    write_csv(
        SIM_DIR / "ground_truth.csv",
        ["campaign_id", "campaign_slug", "date", "anomaly_type", "anomaly_label"],
        ground_truth,
    )

    # Contoh CSV unggahan: 4 baris valid + 2 baris tidak valid (untuk demonstrasi pratinjau).
    example_campaign = campaign_id("c04")
    example_rows = [
        {"campaign_id": example_campaign, "date": "2026-12-21", "cost": "5250000", "impressions": "152000", "clicks": "2010", "conversions": "61"},
        {"campaign_id": example_campaign, "date": "2026-12-22", "cost": "5380000", "impressions": "154500", "clicks": "2035", "conversions": "59"},
        {"campaign_id": example_campaign, "date": "2026-12-23", "cost": "5300000", "impressions": "150800", "clicks": "1980", "conversions": "57"},
        {"campaign_id": example_campaign, "date": "2026-12-24", "cost": "5450000", "impressions": "151000", "clicks": "2005", "conversions": "60"},
        {"campaign_id": example_campaign, "date": "2026-12-25", "cost": "5300000", "impressions": "149000", "clicks": "150000", "conversions": "58"},
        {"campaign_id": example_campaign, "date": "2026-12-26", "cost": "-100000", "impressions": "148000", "clicks": "1900", "conversions": "55"},
    ]
    write_csv(
        EXAMPLE_DIR / "performance_upload_demo.csv",
        ["campaign_id", "date", "cost", "impressions", "clicks", "conversions"],
        example_rows,
    )

    print(f"Kampanye : {len(campaigns)}")
    print(f"Baris    : {len(performance)}")
    print(f"Anomali  : {len(ground_truth)} ({len(ground_truth) / len(performance) * 100:.2f}% dari baris)")
    print(f"Output   : {SIM_DIR}")


if __name__ == "__main__":
    main()
