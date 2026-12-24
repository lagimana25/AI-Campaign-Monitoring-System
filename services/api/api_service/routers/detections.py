"""Endpoint daftar hasil deteksi dan pembaruan tindak lanjut anomali."""
from __future__ import annotations

from datetime import date
from typing import Any

from fastapi import APIRouter, Depends, Query

from ..db import get_db, transaction
from ..domain import FOLLOW_UP_LABELS, SEVERITY_LABELS
from ..errors import AppError
from ..schemas import FollowUpUpdate
from ..security import get_current_user, require_staff

router = APIRouter(prefix="/detections", tags=["detections"])

DETECTION_SELECT = """
SELECT dr.*, pr.record_date, c.name AS campaign_name, c.client_name, c.channel,
       u.full_name AS analyzed_by_name
FROM detection_results dr
JOIN performance_records pr ON pr.id = dr.record_id
JOIN campaigns c ON c.id = dr.campaign_id
LEFT JOIN users u ON u.id = dr.analyzed_by
"""


def serialize_detection(row: Any) -> dict[str, Any]:
    severity = row["severity"]
    follow_up = row["follow_up_status"]
    return {
        "id": row["id"],
        "campaign_id": row["campaign_id"],
        "campaign_name": row["campaign_name"],
        "client_name": row["client_name"],
        "channel": row["channel"],
        "record_id": row["record_id"],
        "date": row["record_date"],
        "record_date": row["record_date"],
        "is_anomaly": bool(row["is_anomaly"]),
        "anomaly_score": round(float(row["anomaly_score"]), 6),
        "severity": severity,
        "severity_label": SEVERITY_LABELS.get(severity, severity),
        "reason": row["reason"],
        "recommendation": row["recommendation"],
        "follow_up_status": follow_up,
        "follow_up_label": FOLLOW_UP_LABELS.get(follow_up, follow_up),
        "follow_up_note": row["follow_up_note"],
        "analyzed_by": row["analyzed_by"],
        "analyzed_by_name": row["analyzed_by_name"],
        "analyzed_at": row["analyzed_at"],
    }


def _fetch_detection(conn: Any, detection_id: str) -> Any:
    return conn.execute(DETECTION_SELECT + " WHERE dr.id = ?", (detection_id,)).fetchone()


@router.get("")
def list_detections(
    campaign_id: str | None = None,
    severity: str | None = None,
    follow_up_status: str | None = None,
    date_from: date | None = None,
    date_to: date | None = None,
    only_anomalies: bool = True,
    limit: int = Query(default=200, ge=1, le=1000),
    _: dict[str, Any] = Depends(get_current_user),
    conn: Any = Depends(get_db),
) -> dict[str, Any]:
    if date_from and date_to and date_from > date_to:
        raise AppError(422, "invalid_date_range", "Tanggal awal tidak boleh setelah tanggal akhir.")

    sql = DETECTION_SELECT + " WHERE 1 = 1"
    params: list[Any] = []
    if campaign_id:
        sql += " AND dr.campaign_id = ?"
        params.append(campaign_id)
    if only_anomalies:
        sql += " AND dr.is_anomaly = 1"
    if severity:
        if severity not in SEVERITY_LABELS:
            raise AppError(422, "invalid_severity", "Tingkat keparahan tidak dikenal.")
        sql += " AND dr.severity = ?"
        params.append(severity)
    if follow_up_status:
        if follow_up_status not in FOLLOW_UP_LABELS:
            raise AppError(422, "invalid_follow_up_status", "Status tindak lanjut tidak dikenal.")
        sql += " AND dr.follow_up_status = ?"
        params.append(follow_up_status)
    if date_from:
        sql += " AND pr.record_date >= ?"
        params.append(date_from.isoformat())
    if date_to:
        sql += " AND pr.record_date <= ?"
        params.append(date_to.isoformat())
    sql += """
        ORDER BY pr.record_date DESC,
                 CASE dr.severity WHEN 'high' THEN 3 WHEN 'medium' THEN 2 ELSE 1 END DESC,
                 dr.analyzed_at DESC
        LIMIT ?
    """
    params.append(limit)
    rows = conn.execute(sql, params).fetchall()
    return {"detections": [serialize_detection(row) for row in rows], "count": len(rows)}


@router.patch("/{detection_id}/follow-up")
def update_follow_up(
    detection_id: str,
    payload: FollowUpUpdate,
    _: dict[str, Any] = Depends(require_staff),
    conn: Any = Depends(get_db),
) -> dict[str, Any]:
    existing = conn.execute("SELECT * FROM detection_results WHERE id = ?", (detection_id,)).fetchone()
    if existing is None:
        raise AppError(404, "detection_not_found", "Hasil deteksi tidak ditemukan.")
    if not bool(existing["is_anomaly"]):
        raise AppError(
            400,
            "not_anomaly",
            "Status tindak lanjut hanya dapat diubah untuk baris anomali.",
        )
    note = payload.follow_up_note
    if note is not None:
        note = note.strip() or None

    with transaction(conn):
        conn.execute(
            "UPDATE detection_results SET follow_up_status = ?, follow_up_note = ? WHERE id = ?",
            (payload.follow_up_status, note, detection_id),
        )
    row = _fetch_detection(conn, detection_id)
    return {
        "message": "Status tindak lanjut berhasil diperbarui.",
        "detection": serialize_detection(row),
    }
