"""Endpoint ringkasan dashboard."""
from __future__ import annotations

from datetime import date, timedelta
from typing import Any

from fastapi import APIRouter, Depends, Query, Request

from ..config import Settings
from ..db import get_db
from ..domain import (
    MONITORING_LABELS,
    SEVERITY_LABELS,
    dataset_period,
    list_campaign_stats,
    normalize_channel_filter,
    resolve_period,
    serialize_campaign,
)
from ..security import get_current_user
from .detections import serialize_detection

router = APIRouter(prefix="/dashboard", tags=["dashboard"])

STATUS_SORT = {"anomaly": 0, "insufficient_data": 1, "not_analyzed": 2, "normal": 3}


def _delta_pct(current: float, previous: float) -> float | None:
    if previous == 0:
        return None
    return round((current - previous) / previous * 100.0, 1)


def _channel_clause(channel: str | None, column: str = "c.channel") -> tuple[str, list[Any]]:
    if channel is None:
        return "", []
    return f" AND {column} = ?", [channel]


@router.get("")
def get_dashboard(
    request: Request,
    date_from: date | None = Query(default=None, alias="from"),
    date_to: date | None = Query(default=None, alias="to"),
    channel: str | None = None,
    _: dict[str, Any] = Depends(get_current_user),
    conn: Any = Depends(get_db),
) -> dict[str, Any]:
    settings: Settings = request.app.state.settings
    channel_filter = normalize_channel_filter(channel)
    period_start, period_end = resolve_period(conn, date_from, date_to, default_days=30)
    start_date = date.fromisoformat(period_start)
    end_date = date.fromisoformat(period_end)

    available_min, available_max = dataset_period(conn)

    ch_sql, ch_params = _channel_clause(channel_filter)

    active_row = conn.execute(
        "SELECT COUNT(*) AS total FROM campaigns c WHERE c.status = 'active'" + ch_sql,
        ch_params,
    ).fetchone()
    active_campaigns = int(active_row["total"])

    current = conn.execute(
        """
        SELECT COALESCE(SUM(pr.cost), 0) AS cost,
               COALESCE(SUM(pr.conversions), 0) AS conversions,
               COALESCE(SUM(pr.clicks), 0) AS clicks,
               COALESCE(SUM(pr.impressions), 0) AS impressions,
               COUNT(*) AS data_rows
        FROM performance_records pr
        JOIN campaigns c ON c.id = pr.campaign_id
        WHERE pr.record_date BETWEEN ? AND ?
        """
        + ch_sql,
        [period_start, period_end, *ch_params],
    ).fetchone()

    period_days = (end_date - start_date).days + 1
    previous_end = start_date - timedelta(days=1)
    previous_start = previous_end - timedelta(days=period_days - 1)
    previous = conn.execute(
        """
        SELECT COALESCE(SUM(pr.cost), 0) AS cost,
               COALESCE(SUM(pr.conversions), 0) AS conversions
        FROM performance_records pr
        JOIN campaigns c ON c.id = pr.campaign_id
        WHERE pr.record_date BETWEEN ? AND ?
        """
        + ch_sql,
        [previous_start.isoformat(), previous_end.isoformat(), *ch_params],
    ).fetchone()

    anomalies_row = conn.execute(
        """
        SELECT COUNT(*) AS total
        FROM detection_results dr
        JOIN performance_records pr ON pr.id = dr.record_id
        JOIN campaigns c ON c.id = dr.campaign_id
        WHERE dr.is_anomaly = 1
          AND dr.follow_up_status <> 'done'
          AND pr.record_date BETWEEN ? AND ?
        """
        + ch_sql,
        [period_start, period_end, *ch_params],
    ).fetchone()
    active_anomalies = int(anomalies_row["total"])

    trend_rows = conn.execute(
        """
        SELECT pr.record_date AS date,
               SUM(pr.cost) AS cost,
               SUM(pr.conversions) AS conversions,
               SUM(pr.clicks) AS clicks,
               SUM(pr.impressions) AS impressions
        FROM performance_records pr
        JOIN campaigns c ON c.id = pr.campaign_id
        WHERE pr.record_date BETWEEN ? AND ?
        """
        + ch_sql
        + " GROUP BY pr.record_date ORDER BY pr.record_date ASC",
        [period_start, period_end, *ch_params],
    ).fetchall()
    trend = [
        {
            "date": row["date"],
            "cost": round(float(row["cost"]), 2),
            "conversions": int(row["conversions"]),
            "clicks": int(row["clicks"]),
            "impressions": int(row["impressions"]),
        }
        for row in trend_rows
    ]

    campaign_rows = list_campaign_stats(conn, channel=channel_filter)
    period_rows = conn.execute(
        """
        SELECT pr.campaign_id,
               COALESCE(SUM(pr.cost), 0) AS cost,
               COALESCE(SUM(pr.conversions), 0) AS conversions,
               COALESCE(SUM(pr.clicks), 0) AS clicks,
               COALESCE(SUM(pr.impressions), 0) AS impressions
        FROM performance_records pr
        JOIN campaigns c ON c.id = pr.campaign_id
        WHERE pr.record_date BETWEEN ? AND ?
        """
        + ch_sql
        + " GROUP BY pr.campaign_id",
        [period_start, period_end, *ch_params],
    ).fetchall()
    period_by_campaign = {row["campaign_id"]: row for row in period_rows}

    campaigns: list[dict[str, Any]] = []
    for row in campaign_rows:
        item = serialize_campaign(row, settings.ai_min_days)
        period_row = period_by_campaign.get(item["id"])
        item["period_cost"] = round(float(period_row["cost"]), 2) if period_row else 0.0
        item["period_conversions"] = int(period_row["conversions"]) if period_row else 0
        item["period_clicks"] = int(period_row["clicks"]) if period_row else 0
        item["period_impressions"] = int(period_row["impressions"]) if period_row else 0
        campaigns.append(item)
    campaigns.sort(
        key=lambda item: (
            STATUS_SORT.get(item["monitoring_status"], 9),
            0 if item["status"] == "active" else 1,
            item["name"].lower(),
        )
    )

    alert_rows = conn.execute(
        """
        SELECT dr.*, pr.record_date, c.name AS campaign_name, c.client_name, c.channel,
               u.full_name AS analyzed_by_name
        FROM detection_results dr
        JOIN performance_records pr ON pr.id = dr.record_id
        JOIN campaigns c ON c.id = dr.campaign_id
        LEFT JOIN users u ON u.id = dr.analyzed_by
        WHERE dr.is_anomaly = 1
          AND dr.follow_up_status <> 'done'
          AND pr.record_date BETWEEN ? AND ?
        """
        + ch_sql
        + """
        ORDER BY CASE dr.severity WHEN 'high' THEN 3 WHEN 'medium' THEN 2 ELSE 1 END DESC,
                 pr.record_date DESC, dr.analyzed_at DESC
        LIMIT 6
        """,
        [period_start, period_end, *ch_params],
    ).fetchall()

    current_cost = float(current["cost"])
    current_conversions = int(current["conversions"])
    previous_cost = float(previous["cost"])
    previous_conversions = int(previous["conversions"])

    return {
        "period": {
            "from": period_start,
            "to": period_end,
            "days": period_days,
        },
        "available_period": {"from": available_min, "to": available_max},
        "filters": {
            "channel": channel_filter or "all",
            "channels": ["Google Ads", "Meta Ads", "YouTube Ads", "TikTok Ads", "Lainnya"],
        },
        "summary": {
            "active_campaigns": active_campaigns,
            "total_cost": round(current_cost, 2),
            "total_conversions": current_conversions,
            "active_anomalies": active_anomalies,
            "total_clicks": int(current["clicks"]),
            "total_impressions": int(current["impressions"]),
            "data_rows": int(current["data_rows"]),
            "cost_change_pct": _delta_pct(current_cost, previous_cost),
            "conversions_change_pct": _delta_pct(float(current_conversions), float(previous_conversions)),
            "previous_period": {
                "from": previous_start.isoformat(),
                "to": previous_end.isoformat(),
                "total_cost": round(previous_cost, 2),
                "total_conversions": previous_conversions,
            },
        },
        "trend": trend,
        "campaigns": campaigns,
        "alerts": {
            "total": active_anomalies,
            "limit": 6,
            "items": [serialize_detection(row) for row in alert_rows],
            "severity_labels": SEVERITY_LABELS,
            "monitoring_labels": MONITORING_LABELS,
        },
    }
