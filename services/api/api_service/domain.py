"""Logika domain bersama: label, metrik turunan, status monitoring, periode."""
from __future__ import annotations

from datetime import date, timedelta
from typing import Any, Iterable

from .errors import AppError
from .schemas import CHANNELS

SEVERITY_LABELS = {"low": "Rendah", "medium": "Sedang", "high": "Tinggi"}
SEVERITY_RANK = {"low": 1, "medium": 2, "high": 3}
FOLLOW_UP_LABELS = {"new": "Baru", "reviewing": "Sedang Ditinjau", "done": "Selesai"}
MONITORING_LABELS = {
    "normal": "Normal",
    "anomaly": "Anomali",
    "not_analyzed": "Belum Dianalisis",
    "insufficient_data": "Data Belum Cukup",
}
CAMPAIGN_STATUS_LABELS = {"active": "Aktif", "finished": "Selesai"}

DEFAULT_MIN_DAYS = 14


def compute_metrics(
    cost: float | int,
    impressions: int,
    clicks: int,
    conversions: int,
) -> dict[str, float]:
    """Menghitung CTR, CPC, CPA, dan conversion rate dengan pembagian nol aman."""
    cost_f = float(cost or 0)
    impressions_i = int(impressions or 0)
    clicks_i = int(clicks or 0)
    conversions_i = int(conversions or 0)
    return {
        "ctr": round(clicks_i / impressions_i, 6) if impressions_i > 0 else 0.0,
        "cpc": round(cost_f / clicks_i, 2) if clicks_i > 0 else 0.0,
        "cpa": round(cost_f / conversions_i, 2) if conversions_i > 0 else 0.0,
        "cvr": round(conversions_i / clicks_i, 6) if clicks_i > 0 else 0.0,
    }


def monitoring_status(data_days: int, detection_count: int, open_anomaly_count: int, min_days: int = DEFAULT_MIN_DAYS) -> str:
    """Status monitoring kampanye berdasarkan data dan hasil deteksi yang tersimpan.

    Kampanye berstatus "anomali" selama masih ada anomali yang belum selesai
    ditindaklanjuti (`follow_up_status != 'done'`). Jika seluruh anomali sudah
    selesai ditindaklanjuti, kampanye kembali berstatus "normal".
    """
    if data_days <= 0:
        return "not_analyzed"
    if data_days < min_days:
        return "insufficient_data"
    if detection_count <= 0:
        return "not_analyzed"
    return "anomaly" if open_anomaly_count > 0 else "normal"


CAMPAIGN_STATS_SQL = """
SELECT
    c.*,
    u.full_name AS created_by_name,
    (SELECT COUNT(*) FROM performance_records pr WHERE pr.campaign_id = c.id) AS data_days,
    (SELECT MIN(pr.record_date) FROM performance_records pr WHERE pr.campaign_id = c.id) AS first_data_date,
    (SELECT MAX(pr.record_date) FROM performance_records pr WHERE pr.campaign_id = c.id) AS last_data_date,
    (SELECT COUNT(*) FROM detection_results dr WHERE dr.campaign_id = c.id) AS detection_count,
    (SELECT COUNT(*) FROM detection_results dr WHERE dr.campaign_id = c.id AND dr.is_anomaly = 1) AS anomaly_count,
    (SELECT COUNT(*) FROM detection_results dr
      WHERE dr.campaign_id = c.id AND dr.is_anomaly = 1 AND dr.follow_up_status <> 'done') AS open_anomaly_count,
    (SELECT MAX(dr.analyzed_at) FROM detection_results dr WHERE dr.campaign_id = c.id) AS last_analyzed_at
FROM campaigns c
LEFT JOIN users u ON u.id = c.created_by
"""


def get_campaign_stats(conn: Any, campaign_id: str) -> Any | None:
    return conn.execute(CAMPAIGN_STATS_SQL + " WHERE c.id = ?", (campaign_id,)).fetchone()


def list_campaign_stats(
    conn: Any,
    *,
    channel: str | None = None,
    client: str | None = None,
    status: str | None = None,
) -> list[Any]:
    clauses: list[str] = []
    params: list[Any] = []
    if channel and channel != "all":
        clauses.append("c.channel = ?")
        params.append(channel)
    if client and client != "all":
        clauses.append("c.client_name = ?")
        params.append(client)
    if status and status != "all":
        clauses.append("c.status = ?")
        params.append(status)
    where = (" WHERE " + " AND ".join(clauses)) if clauses else ""
    return conn.execute(CAMPAIGN_STATS_SQL + where + " ORDER BY c.name COLLATE NOCASE", params).fetchall()


def serialize_campaign(row: Any, min_days: int = DEFAULT_MIN_DAYS) -> dict[str, Any]:
    mon_status = monitoring_status(
        int(row["data_days"] or 0),
        int(row["detection_count"] or 0),
        int(row["open_anomaly_count"] or 0),
        min_days,
    )
    return {
        "id": row["id"],
        "name": row["name"],
        "client_name": row["client_name"],
        "channel": row["channel"],
        "start_date": row["start_date"],
        "end_date": row["end_date"],
        "total_budget": round(float(row["total_budget"]), 2),
        "status": row["status"],
        "status_label": CAMPAIGN_STATUS_LABELS.get(row["status"], row["status"]),
        "created_by": row["created_by"],
        "created_by_name": row["created_by_name"],
        "created_at": row["created_at"],
        "updated_at": row["updated_at"],
        "data_days": int(row["data_days"] or 0),
        "first_data_date": row["first_data_date"],
        "last_data_date": row["last_data_date"],
        "detection_count": int(row["detection_count"] or 0),
        "anomaly_count": int(row["anomaly_count"] or 0),
        "open_anomaly_count": int(row["open_anomaly_count"] or 0),
        "last_analyzed_at": row["last_analyzed_at"],
        "monitoring_status": mon_status,
        "monitoring_status_label": MONITORING_LABELS[mon_status],
    }


def serialize_performance_row(row: Any) -> dict[str, Any]:
    metrics = compute_metrics(
        row["cost"], row["impressions"], row["clicks"], row["conversions"]
    )
    return {
        "id": row["id"],
        "campaign_id": row["campaign_id"],
        "date": row["record_date"],
        "cost": round(float(row["cost"]), 2),
        "impressions": int(row["impressions"]),
        "clicks": int(row["clicks"]),
        "conversions": int(row["conversions"]),
        **metrics,
        "input_by": row["input_by"],
        "input_by_name": row["input_by_name"] if "input_by_name" in row.keys() else None,
        "created_at": row["created_at"],
        "updated_at": row["updated_at"],
    }


def dataset_period(conn: Any) -> tuple[str | None, str | None]:
    row = conn.execute(
        "SELECT MIN(record_date) AS min_date, MAX(record_date) AS max_date FROM performance_records"
    ).fetchone()
    if row is None:
        return None, None
    return row["min_date"], row["max_date"]


def resolve_period(
    conn: Any,
    date_from: date | None,
    date_to: date | None,
    *,
    default_days: int = 30,
) -> tuple[str, str]:
    """Menentukan rentang tanggal. Default: N hari terakhir dari data yang tersedia."""
    min_date_raw, max_date_raw = dataset_period(conn)
    max_available = date.fromisoformat(max_date_raw) if max_date_raw else None

    if date_from is None and date_to is None:
        if max_available is None:
            today = date.today()
            return (today - timedelta(days=default_days - 1)).isoformat(), today.isoformat()
        start = max_available - timedelta(days=default_days - 1)
        return start.isoformat(), max_available.isoformat()

    if date_from is None and date_to is not None:
        start = date_to - timedelta(days=default_days - 1)
        return start.isoformat(), date_to.isoformat()

    if date_from is not None and date_to is None:
        if max_available is not None and max_available >= date_from:
            end = max_available
        else:
            end = date_from
        return date_from.isoformat(), end.isoformat()

    assert date_from is not None and date_to is not None
    if date_from > date_to:
        raise AppError(
            422,
            "invalid_date_range",
            "Tanggal awal tidak boleh setelah tanggal akhir.",
            {"date_from": "Tanggal awal melewati tanggal akhir."},
        )
    return date_from.isoformat(), date_to.isoformat()


def channel_options() -> list[str]:
    return list(CHANNELS)


def client_options(conn: Any) -> list[str]:
    rows = conn.execute(
        "SELECT DISTINCT client_name FROM campaigns ORDER BY client_name COLLATE NOCASE"
    ).fetchall()
    return [row["client_name"] for row in rows]


def normalize_channel_filter(channel: str | None) -> str | None:
    if channel is None:
        return None
    value = channel.strip()
    if not value or value.lower() == "all":
        return None
    if value not in CHANNELS:
        raise AppError(422, "invalid_channel", "Kanal iklan tidak dikenal.", {"channel": "Pilihan kanal tidak valid."})
    return value


def placeholders(count: int) -> str:
    return ", ".join("?" for _ in range(count))


def flatten_rows(rows: Iterable[Any]) -> list[dict[str, Any]]:
    return [dict(row) for row in rows]
