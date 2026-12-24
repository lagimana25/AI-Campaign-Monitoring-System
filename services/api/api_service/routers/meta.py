"""Endpoint metadata untuk filter dan opsi form."""
from __future__ import annotations

import json
from typing import Any

from fastapi import APIRouter, Depends, Request

from ..config import Settings
from ..db import get_db
from ..domain import (
    CAMPAIGN_STATUS_LABELS,
    MONITORING_LABELS,
    channel_options,
    client_options,
    dataset_period,
    monitoring_status,
)
from ..errors import AppError
from ..security import get_current_user

router = APIRouter(prefix="/meta", tags=["meta"])


@router.get("/options")
def get_options(
    request: Request,
    _: dict[str, Any] = Depends(get_current_user),
    conn: Any = Depends(get_db),
) -> dict[str, Any]:
    settings: Settings = request.app.state.settings
    rows = conn.execute(
        """
        SELECT c.*,
               (SELECT COUNT(*) FROM performance_records pr WHERE pr.campaign_id = c.id) AS data_days,
               (SELECT COUNT(*) FROM detection_results dr WHERE dr.campaign_id = c.id) AS detection_count,
               (SELECT COUNT(*) FROM detection_results dr WHERE dr.campaign_id = c.id AND dr.is_anomaly = 1) AS anomaly_count,
               (SELECT COUNT(*) FROM detection_results dr
                 WHERE dr.campaign_id = c.id AND dr.is_anomaly = 1 AND dr.follow_up_status <> 'done') AS open_anomaly_count
        FROM campaigns c
        ORDER BY CASE c.status WHEN 'active' THEN 0 ELSE 1 END, c.name COLLATE NOCASE
        """
    ).fetchall()
    campaigns: list[dict[str, Any]] = []
    for row in rows:
        status = monitoring_status(
            int(row["data_days"] or 0),
            int(row["detection_count"] or 0),
            int(row["open_anomaly_count"] or 0),
            settings.ai_min_days,
        )
        campaigns.append(
            {
                "id": row["id"],
                "name": row["name"],
                "client_name": row["client_name"],
                "channel": row["channel"],
                "start_date": row["start_date"],
                "end_date": row["end_date"],
                "status": row["status"],
                "status_label": CAMPAIGN_STATUS_LABELS.get(row["status"], row["status"]),
                "data_days": int(row["data_days"] or 0),
                "monitoring_status": status,
                "monitoring_status_label": MONITORING_LABELS[status],
            }
        )
    min_date, max_date = dataset_period(conn)
    return {
        "channels": channel_options(),
        "clients": client_options(conn),
        "campaigns": campaigns,
        "data_period": {"min_date": min_date, "max_date": max_date},
        "limits": {"min_analysis_days": settings.ai_min_days},
    }


@router.get("/model-evaluation")
def get_model_evaluation(
    request: Request,
    _: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    settings: Settings = request.app.state.settings
    path = settings.reports_dir / "model_evaluation.json"
    if not path.exists():
        raise AppError(
            404,
            "evaluation_not_found",
            "Laporan evaluasi model belum tersedia. Jalankan skrip evaluasi terlebih dahulu.",
        )
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise AppError(500, "evaluation_unreadable", "Laporan evaluasi model tidak dapat dibaca.") from exc
