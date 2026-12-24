"""Endpoint pengelolaan dan pembacaan kampanye."""
from __future__ import annotations

import sqlite3
import uuid
from typing import Any

from fastapi import APIRouter, Depends, Request

from ..config import Settings
from ..db import get_db, transaction, utc_now
from ..domain import (
    FOLLOW_UP_LABELS,
    SEVERITY_LABELS,
    compute_metrics,
    get_campaign_stats,
    list_campaign_stats,
    normalize_channel_filter,
    serialize_campaign,
)
from ..errors import AppError
from ..schemas import CampaignCreate, CampaignUpdate
from ..security import get_current_user, require_admin

router = APIRouter(prefix="/campaigns", tags=["campaigns"])

STATUS_ORDER = {"anomaly": 0, "insufficient_data": 1, "not_analyzed": 2, "normal": 3}


def _campaign_or_404(conn: Any, campaign_id: str) -> Any:
    stats = get_campaign_stats(conn, campaign_id)
    if stats is None:
        raise AppError(404, "campaign_not_found", "Kampanye tidak ditemukan.")
    return stats


def _ensure_unique_name(conn: Any, name: str, client_name: str, exclude_id: str | None = None) -> None:
    query = "SELECT id FROM campaigns WHERE name = ? COLLATE NOCASE AND client_name = ? COLLATE NOCASE"
    params: list[Any] = [name.strip(), client_name.strip()]
    if exclude_id:
        query += " AND id <> ?"
        params.append(exclude_id)
    existing = conn.execute(query, params).fetchone()
    if existing is not None:
        raise AppError(
            409,
            "campaign_exists",
            f"Kampanye bernama '{name.strip()}' untuk klien '{client_name.strip()}' sudah ada.",
            {"name": "Nama kampanye harus unik untuk setiap klien."},
        )


def _detection_dict(row: Any, *, date_value: str) -> dict[str, Any]:
    severity = row["severity"]
    follow_up = row["follow_up_status"]
    return {
        "id": row["detection_id"],
        "campaign_id": row["campaign_id"],
        "record_id": row["id"],
        "date": date_value,
        "record_date": date_value,
        "is_anomaly": bool(row["is_anomaly"]),
        "anomaly_score": float(row["anomaly_score"]),
        "severity": severity,
        "severity_label": SEVERITY_LABELS.get(severity, severity),
        "reason": row["reason"],
        "recommendation": row["recommendation"],
        "follow_up_status": follow_up,
        "follow_up_label": FOLLOW_UP_LABELS.get(follow_up, follow_up),
        "follow_up_note": row["follow_up_note"],
        "analyzed_at": row["analyzed_at"],
    }


def _build_series_and_anomalies(conn: Any, campaign_id: str) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    rows = conn.execute(
        """
        SELECT pr.*,
               dr.id AS detection_id, dr.is_anomaly, dr.anomaly_score, dr.severity,
               dr.reason, dr.recommendation, dr.follow_up_status, dr.follow_up_note,
               dr.analyzed_at
        FROM performance_records pr
        LEFT JOIN detection_results dr ON dr.record_id = pr.id
        WHERE pr.campaign_id = ?
        ORDER BY pr.record_date ASC
        """,
        (campaign_id,),
    ).fetchall()
    series: list[dict[str, Any]] = []
    anomalies: list[dict[str, Any]] = []
    for row in rows:
        metrics = compute_metrics(row["cost"], row["impressions"], row["clicks"], row["conversions"])
        detection = _detection_dict(row, date_value=row["record_date"]) if row["detection_id"] else None
        series.append(
            {
                "record_id": row["id"],
                "date": row["record_date"],
                "cost": float(row["cost"]),
                "impressions": int(row["impressions"]),
                "clicks": int(row["clicks"]),
                "conversions": int(row["conversions"]),
                **metrics,
                "detection": detection,
            }
        )
        if detection and detection["is_anomaly"]:
            anomalies.append(detection)
    anomalies.sort(key=lambda item: item["date"], reverse=True)
    return series, anomalies


def _campaign_detail(conn: Any, campaign_id: str, min_days: int) -> dict[str, Any]:
    stats = _campaign_or_404(conn, campaign_id)
    campaign = serialize_campaign(stats, min_days)
    totals = conn.execute(
        """
        SELECT COALESCE(SUM(cost), 0) AS cost,
               COALESCE(SUM(impressions), 0) AS impressions,
               COALESCE(SUM(clicks), 0) AS clicks,
               COALESCE(SUM(conversions), 0) AS conversions,
               COUNT(*) AS records_count
        FROM performance_records WHERE campaign_id = ?
        """,
        (campaign_id,),
    ).fetchone()
    metrics = compute_metrics(totals["cost"], totals["impressions"], totals["clicks"], totals["conversions"])
    total_cost = float(totals["cost"])
    budget = float(campaign["total_budget"])
    severity_rows = conn.execute(
        """
        SELECT severity, COUNT(*) AS total FROM detection_results
        WHERE campaign_id = ? AND is_anomaly = 1 GROUP BY severity
        """,
        (campaign_id,),
    ).fetchall()
    severity_counts = {"low": 0, "medium": 0, "high": 0}
    for item in severity_rows:
        severity_counts[item["severity"]] = int(item["total"])
    series, anomalies = _build_series_and_anomalies(conn, campaign_id)
    return {
        "campaign": campaign,
        "summary": {
            "cost": round(total_cost, 2),
            "impressions": int(totals["impressions"]),
            "clicks": int(totals["clicks"]),
            "conversions": int(totals["conversions"]),
            "records_count": int(totals["records_count"]),
            **metrics,
            "budget_remaining": round(budget - total_cost, 2),
            "budget_used_pct": round((total_cost / budget * 100.0) if budget > 0 else 0.0, 1),
            "anomalies_by_severity": severity_counts,
        },
        "series": series,
        "anomalies": anomalies,
    }


@router.get("")
def list_campaigns(
    request: Request,
    search: str | None = None,
    channel: str | None = None,
    status: str | None = None,
    _: dict[str, Any] = Depends(get_current_user),
    conn: Any = Depends(get_db),
) -> dict[str, Any]:
    settings: Settings = request.app.state.settings
    channel_filter = normalize_channel_filter(channel)
    status_filter: str | None = None
    if status and status.lower() != "all":
        if status not in {"active", "finished"}:
            raise AppError(422, "invalid_status", "Status kampanye tidak dikenal.", {"status": "Pilih Aktif atau Selesai."})
        status_filter = status

    rows = list_campaign_stats(conn, channel=channel_filter, status=status_filter)
    campaigns = [serialize_campaign(row, settings.ai_min_days) for row in rows]
    if search and search.strip():
        keyword = search.strip().lower()
        campaigns = [
            item
            for item in campaigns
            if keyword in item["name"].lower() or keyword in item["client_name"].lower()
        ]
    campaigns.sort(
        key=lambda item: (
            STATUS_ORDER.get(item["monitoring_status"], 9),
            0 if item["status"] == "active" else 1,
            item["name"].lower(),
        )
    )
    return {"campaigns": campaigns, "total": len(campaigns)}


@router.get("/{campaign_id}")
def get_campaign(
    campaign_id: str,
    request: Request,
    _: dict[str, Any] = Depends(get_current_user),
    conn: Any = Depends(get_db),
) -> dict[str, Any]:
    settings: Settings = request.app.state.settings
    return _campaign_detail(conn, campaign_id, settings.ai_min_days)


@router.post("", status_code=201)
def create_campaign(
    payload: CampaignCreate,
    request: Request,
    admin: dict[str, Any] = Depends(require_admin),
    conn: Any = Depends(get_db),
) -> dict[str, Any]:
    settings: Settings = request.app.state.settings
    _ensure_unique_name(conn, payload.name, payload.client_name)
    campaign_id = str(uuid.uuid4())
    now = utc_now()
    try:
        with transaction(conn):
            conn.execute(
                """
                INSERT INTO campaigns
                    (id, name, client_name, channel, start_date, end_date, total_budget, status, created_by, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    campaign_id,
                    payload.name.strip(),
                    payload.client_name.strip(),
                    payload.channel,
                    payload.start_date.isoformat(),
                    payload.end_date.isoformat(),
                    float(payload.total_budget),
                    payload.status,
                    admin["id"],
                    now,
                    now,
                ),
            )
    except sqlite3.IntegrityError as exc:
        raise AppError(
            409,
            "campaign_exists",
            "Kampanye dengan nama dan klien tersebut sudah ada.",
        ) from exc
    return {
        "message": "Kampanye berhasil ditambahkan.",
        "campaign": serialize_campaign(_campaign_or_404(conn, campaign_id), settings.ai_min_days),
    }


@router.patch("/{campaign_id}")
def update_campaign(
    campaign_id: str,
    payload: CampaignUpdate,
    request: Request,
    _: dict[str, Any] = Depends(require_admin),
    conn: Any = Depends(get_db),
) -> dict[str, Any]:
    settings: Settings = request.app.state.settings
    current = _campaign_or_404(conn, campaign_id)
    updates = payload.model_dump(exclude_unset=True, exclude_none=True)
    if not updates:
        raise AppError(422, "empty_update", "Tidak ada perubahan yang dikirim.")

    merged = {
        "name": updates.get("name", current["name"]),
        "client_name": updates.get("client_name", current["client_name"]),
        "channel": updates.get("channel", current["channel"]),
        "start_date": updates.get("start_date", current["start_date"]),
        "end_date": updates.get("end_date", current["end_date"]),
        "total_budget": updates.get("total_budget", current["total_budget"]),
        "status": updates.get("status", current["status"]),
    }
    if not isinstance(merged["start_date"], str):
        merged["start_date"] = merged["start_date"].isoformat()
    if not isinstance(merged["end_date"], str):
        merged["end_date"] = merged["end_date"].isoformat()
    if merged["end_date"] < merged["start_date"]:
        raise AppError(
            422,
            "validation_error",
            "Tanggal selesai tidak boleh sebelum tanggal mulai.",
            {"end_date": "Tanggal selesai tidak boleh sebelum tanggal mulai."},
        )
    _ensure_unique_name(conn, merged["name"], merged["client_name"], exclude_id=campaign_id)

    now = utc_now()
    try:
        with transaction(conn):
            conn.execute(
                """
                UPDATE campaigns
                SET name = ?, client_name = ?, channel = ?, start_date = ?, end_date = ?,
                    total_budget = ?, status = ?, updated_at = ?
                WHERE id = ?
                """,
                (
                    str(merged["name"]).strip(),
                    str(merged["client_name"]).strip(),
                    merged["channel"],
                    merged["start_date"],
                    merged["end_date"],
                    float(merged["total_budget"]),
                    merged["status"],
                    now,
                    campaign_id,
                ),
            )
    except sqlite3.IntegrityError as exc:
        raise AppError(409, "campaign_exists", "Kampanye dengan nama dan klien tersebut sudah ada.") from exc
    return {
        "message": "Kampanye berhasil diperbarui.",
        "campaign": serialize_campaign(_campaign_or_404(conn, campaign_id), settings.ai_min_days),
    }


@router.delete("/{campaign_id}")
def delete_campaign(
    campaign_id: str,
    admin: dict[str, Any] = Depends(require_admin),
    conn: Any = Depends(get_db),
) -> dict[str, Any]:
    stats = _campaign_or_404(conn, campaign_id)
    data_rows = int(stats["data_days"] or 0)
    detection_rows = int(stats["detection_count"] or 0)
    with transaction(conn):
        conn.execute("DELETE FROM campaigns WHERE id = ?", (campaign_id,))
    return {
        "message": (
            f"Kampanye '{stats['name']}' beserta {data_rows} data performa dan "
            f"{detection_rows} hasil deteksi berhasil dihapus."
        ),
        "deleted_id": campaign_id,
        "deleted_performance_rows": data_rows,
        "deleted_detection_rows": detection_rows,
    }
