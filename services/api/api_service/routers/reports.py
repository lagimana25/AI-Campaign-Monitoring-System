"""Endpoint laporan per kampanye, laporan keseluruhan, dan ekspor CSV."""
from __future__ import annotations

import csv
import io
from datetime import date
from typing import Any

from fastapi import APIRouter, Depends, Query, Request, Response

from ..config import Settings
from ..db import get_db
from ..domain import (
    FOLLOW_UP_LABELS,
    SEVERITY_LABELS,
    compute_metrics,
    get_campaign_stats,
    list_campaign_stats,
    normalize_channel_filter,
    resolve_period,
    serialize_campaign,
)
from ..errors import AppError
from ..schemas import CHANNELS
from ..security import get_current_user, require_admin

router = APIRouter(prefix="/reports", tags=["reports"])

STATUS_KEYS = ("normal", "anomaly", "not_analyzed", "insufficient_data")
STATUS_SORT = {"anomaly": 0, "insufficient_data": 1, "not_analyzed": 2, "normal": 3}


def _csv_response(filename: str, rows: list[list[Any]]) -> Response:
    buffer = io.StringIO()
    writer = csv.writer(buffer, lineterminator="\n")
    writer.writerows(rows)
    return Response(
        content="\ufeff" + buffer.getvalue(),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


def _detection_from_report_row(row: Any) -> dict[str, Any] | None:
    if not row["detection_id"]:
        return None
    severity = row["severity"]
    follow_up = row["follow_up_status"]
    return {
        "id": row["detection_id"],
        "record_id": row["id"],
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
        "analyzed_by_name": row["analyzed_by_name"],
        "analyzed_at": row["analyzed_at"],
    }


def _campaign_report(
    conn: Any,
    campaign_id: str,
    date_from: date | None,
    date_to: date | None,
    min_days: int,
) -> dict[str, Any]:
    stats = get_campaign_stats(conn, campaign_id)
    if stats is None:
        raise AppError(404, "campaign_not_found", "Kampanye tidak ditemukan.")
    campaign = serialize_campaign(stats, min_days)

    # Jika rentang tidak diberikan, gunakan seluruh data kampanye.
    if date_from is None or date_to is None:
        bounds = conn.execute(
            "SELECT MIN(record_date) AS min_date, MAX(record_date) AS max_date FROM performance_records WHERE campaign_id = ?",
            (campaign_id,),
        ).fetchone()
        if date_from is None and bounds["min_date"] is not None:
            date_from = date.fromisoformat(bounds["min_date"])
        if date_to is None and bounds["max_date"] is not None:
            date_to = date.fromisoformat(bounds["max_date"])
    if date_from and date_to and date_from > date_to:
        raise AppError(
            422,
            "invalid_date_range",
            "Tanggal awal tidak boleh setelah tanggal akhir.",
            {"date_from": "Tanggal awal melewati tanggal akhir."},
        )

    sql = """
        SELECT pr.*, u.full_name AS input_by_name,
               dr.id AS detection_id, dr.is_anomaly, dr.anomaly_score, dr.severity,
               dr.reason, dr.recommendation, dr.follow_up_status, dr.follow_up_note,
               dr.analyzed_at, du.full_name AS analyzed_by_name
        FROM performance_records pr
        LEFT JOIN users u ON u.id = pr.input_by
        LEFT JOIN detection_results dr ON dr.record_id = pr.id
        LEFT JOIN users du ON du.id = dr.analyzed_by
        WHERE pr.campaign_id = ?
    """
    params: list[Any] = [campaign_id]
    if date_from:
        sql += " AND pr.record_date >= ?"
        params.append(date_from.isoformat())
    if date_to:
        sql += " AND pr.record_date <= ?"
        params.append(date_to.isoformat())
    sql += " ORDER BY pr.record_date ASC"
    rows = conn.execute(sql, params).fetchall()

    series: list[dict[str, Any]] = []
    anomalies: list[dict[str, Any]] = []
    totals = {"cost": 0.0, "impressions": 0, "clicks": 0, "conversions": 0}
    analyzed_count = 0
    normal_count = 0
    by_severity = {"low": 0, "medium": 0, "high": 0}
    follow_up_counts = {"new": 0, "reviewing": 0, "done": 0}
    open_anomalies = 0
    last_analysis: dict[str, Any] | None = None

    for row in rows:
        metrics = compute_metrics(row["cost"], row["impressions"], row["clicks"], row["conversions"])
        detection = _detection_from_report_row(row)
        series.append(
            {
                "record_id": row["id"],
                "date": row["record_date"],
                "cost": round(float(row["cost"]), 2),
                "impressions": int(row["impressions"]),
                "clicks": int(row["clicks"]),
                "conversions": int(row["conversions"]),
                **metrics,
                "detection": detection,
            }
        )
        totals["cost"] += float(row["cost"])
        totals["impressions"] += int(row["impressions"])
        totals["clicks"] += int(row["clicks"])
        totals["conversions"] += int(row["conversions"])
        if detection is not None:
            analyzed_count += 1
            if detection["is_anomaly"]:
                by_severity[detection["severity"]] += 1
                follow_up_counts[detection["follow_up_status"]] += 1
                if detection["follow_up_status"] != "done":
                    open_anomalies += 1
                anomalies.append({**detection, "campaign_id": campaign_id, "campaign_name": campaign["name"]})
            else:
                normal_count += 1
            if last_analysis is None or (detection["analyzed_at"] or "") > (last_analysis.get("analyzed_at") or ""):
                last_analysis = {
                    "analyzed_at": detection["analyzed_at"],
                    "analyzed_by_name": detection["analyzed_by_name"],
                }

    anomalies.sort(key=lambda item: item["date"], reverse=True)
    metrics_total = compute_metrics(
        totals["cost"], totals["impressions"], totals["clicks"], totals["conversions"]
    )
    records_count = len(rows)
    period_from = date_from.isoformat() if date_from else None
    period_to = date_to.isoformat() if date_to else None

    return {
        "campaign": campaign,
        "period": {"from": period_from, "to": period_to},
        "summary": {
            "cost": round(totals["cost"], 2),
            "impressions": totals["impressions"],
            "clicks": totals["clicks"],
            "conversions": totals["conversions"],
            **metrics_total,
            "records_count": records_count,
            "analyzed_count": analyzed_count,
            "unanalyzed_count": records_count - analyzed_count,
            "normal_count": normal_count,
            "anomalies_count": len(anomalies),
            "open_anomalies": open_anomalies,
            "by_severity": by_severity,
            "follow_up_counts": follow_up_counts,
        },
        "series": series,
        "anomalies": anomalies,
        "analysis": {
            "model": "IsolationForest",
            "last_analyzed_at": last_analysis["analyzed_at"] if last_analysis else None,
            "last_analyzed_by_name": last_analysis["analyzed_by_name"] if last_analysis else None,
        },
    }


@router.get("/overview")
def get_overview(
    request: Request,
    date_from: date | None = Query(default=None, alias="from"),
    date_to: date | None = Query(default=None, alias="to"),
    channel: str | None = None,
    client: str | None = None,
    _: dict[str, Any] = Depends(require_admin),
    conn: Any = Depends(get_db),
) -> dict[str, Any]:
    return _build_overview(request, conn, date_from, date_to, channel, client)


def _build_overview(
    request: Request,
    conn: Any,
    date_from: date | None,
    date_to: date | None,
    channel: str | None,
    client: str | None,
) -> dict[str, Any]:
    settings: Settings = request.app.state.settings
    channel_filter = normalize_channel_filter(channel)
    client_filter = client.strip() if client and client.strip() and client.strip().lower() != "all" else None
    period_start, period_end = resolve_period(conn, date_from, date_to, default_days=30)

    campaign_rows = list_campaign_stats(conn, channel=channel_filter, client=client_filter)
    campaigns_base = [serialize_campaign(row, settings.ai_min_days) for row in campaign_rows]

    filters_sql = ""
    filter_params: list[Any] = []
    if channel_filter:
        filters_sql += " AND c.channel = ?"
        filter_params.append(channel_filter)
    if client_filter:
        filters_sql += " AND c.client_name = ?"
        filter_params.append(client_filter)

    performance_rows = conn.execute(
        """
        SELECT pr.campaign_id,
               COALESCE(SUM(pr.cost), 0) AS cost,
               COALESCE(SUM(pr.conversions), 0) AS conversions,
               COALESCE(SUM(pr.clicks), 0) AS clicks,
               COALESCE(SUM(pr.impressions), 0) AS impressions,
               COUNT(*) AS records_count
        FROM performance_records pr
        JOIN campaigns c ON c.id = pr.campaign_id
        WHERE pr.record_date BETWEEN ? AND ?
        """
        + filters_sql
        + " GROUP BY pr.campaign_id",
        [period_start, period_end, *filter_params],
    ).fetchall()
    perf_by_campaign = {row["campaign_id"]: row for row in performance_rows}

    anomaly_rows = conn.execute(
        """
        SELECT dr.campaign_id,
               COUNT(*) AS anomalies,
               SUM(CASE WHEN dr.follow_up_status <> 'done' THEN 1 ELSE 0 END) AS open_anomalies
        FROM detection_results dr
        JOIN performance_records pr ON pr.id = dr.record_id
        JOIN campaigns c ON c.id = dr.campaign_id
        WHERE dr.is_anomaly = 1 AND pr.record_date BETWEEN ? AND ?
        """
        + filters_sql
        + " GROUP BY dr.campaign_id",
        [period_start, period_end, *filter_params],
    ).fetchall()
    anomaly_by_campaign = {row["campaign_id"]: row for row in anomaly_rows}

    campaigns: list[dict[str, Any]] = []
    for campaign in campaigns_base:
        perf = perf_by_campaign.get(campaign["id"])
        anomaly = anomaly_by_campaign.get(campaign["id"])
        campaigns.append(
            {
                "id": campaign["id"],
                "name": campaign["name"],
                "client_name": campaign["client_name"],
                "channel": campaign["channel"],
                "status": campaign["status"],
                "status_label": campaign["status_label"],
                "monitoring_status": campaign["monitoring_status"],
                "monitoring_status_label": campaign["monitoring_status_label"],
                "data_days": campaign["data_days"],
                "period_cost": round(float(perf["cost"]), 2) if perf else 0.0,
                "period_conversions": int(perf["conversions"]) if perf else 0,
                "period_clicks": int(perf["clicks"]) if perf else 0,
                "period_impressions": int(perf["impressions"]) if perf else 0,
                "period_records": int(perf["records_count"]) if perf else 0,
                "period_anomalies": int(anomaly["anomalies"]) if anomaly else 0,
                "open_anomalies": int(anomaly["open_anomalies"] or 0) if anomaly else 0,
                "analysis_last_analyzed_at": campaign["last_analyzed_at"],
            }
        )

    status_counts = {key: 0 for key in STATUS_KEYS}
    for item in campaigns:
        status_counts[item["monitoring_status"]] += 1

    total_cost = sum(item["period_cost"] for item in campaigns)
    total_conversions = sum(item["period_conversions"] for item in campaigns)
    total_anomalies = sum(item["period_anomalies"] for item in campaigns)
    total_open = sum(item["open_anomalies"] for item in campaigns)

    channel_order = {name: index for index, name in enumerate(CHANNELS)}
    by_channel_map: dict[str, dict[str, Any]] = {}
    for item in campaigns:
        bucket = by_channel_map.setdefault(
            item["channel"],
            {
                "channel": item["channel"],
                "total_campaigns": 0,
                "normal": 0,
                "anomaly": 0,
                "not_analyzed": 0,
                "insufficient_data": 0,
                "period_cost": 0.0,
                "period_conversions": 0,
                "period_anomalies": 0,
                "open_anomalies": 0,
            },
        )
        bucket["total_campaigns"] += 1
        bucket[item["monitoring_status"]] += 1
        bucket["period_cost"] = round(bucket["period_cost"] + item["period_cost"], 2)
        bucket["period_conversions"] += item["period_conversions"]
        bucket["period_anomalies"] += item["period_anomalies"]
        bucket["open_anomalies"] += item["open_anomalies"]
    by_channel = sorted(by_channel_map.values(), key=lambda item: channel_order.get(item["channel"], 99))

    daily_perf = conn.execute(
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
        + filters_sql
        + " GROUP BY pr.record_date ORDER BY pr.record_date ASC",
        [period_start, period_end, *filter_params],
    ).fetchall()
    daily_anomalies = conn.execute(
        """
        SELECT pr.record_date AS date, COUNT(*) AS anomalies
        FROM detection_results dr
        JOIN performance_records pr ON pr.id = dr.record_id
        JOIN campaigns c ON c.id = dr.campaign_id
        WHERE dr.is_anomaly = 1 AND pr.record_date BETWEEN ? AND ?
        """
        + filters_sql
        + " GROUP BY pr.record_date",
        [period_start, period_end, *filter_params],
    ).fetchall()
    anomaly_date_map = {row["date"]: int(row["anomalies"]) for row in daily_anomalies}
    period_series = [
        {
            "date": row["date"],
            "cost": round(float(row["cost"]), 2),
            "conversions": int(row["conversions"]),
            "clicks": int(row["clicks"]),
            "impressions": int(row["impressions"]),
            "anomalies": anomaly_date_map.get(row["date"], 0),
        }
        for row in daily_perf
    ]

    campaigns.sort(
        key=lambda item: (
            STATUS_SORT.get(item["monitoring_status"], 9),
            item["channel"],
            item["name"].lower(),
        )
    )

    # Opsi klien harus menampilkan seluruh klien yang ada, bukan hanya hasil filter.
    all_clients = [
        row["client_name"]
        for row in conn.execute("SELECT DISTINCT client_name FROM campaigns ORDER BY client_name COLLATE NOCASE").fetchall()
    ]

    return {
        "period": {"from": period_start, "to": period_end},
        "filters": {
            "channel": channel_filter or "all",
            "client": client_filter or "all",
            "channels": list(CHANNELS),
            "clients": all_clients,
        },
        "summary": {
            "total_campaigns": len(campaigns),
            "normal_campaigns": status_counts["normal"],
            "anomaly_campaigns": status_counts["anomaly"],
            "not_analyzed_campaigns": status_counts["not_analyzed"],
            "insufficient_campaigns": status_counts["insufficient_data"],
            "total_cost": round(total_cost, 2),
            "total_conversions": total_conversions,
            "total_anomalies": total_anomalies,
            "open_anomalies": total_open,
        },
        "by_channel": by_channel,
        "period_series": period_series,
        "campaigns": campaigns,
    }


@router.get("/overview/export")
def export_overview(
    request: Request,
    date_from: date | None = Query(default=None, alias="from"),
    date_to: date | None = Query(default=None, alias="to"),
    channel: str | None = None,
    client: str | None = None,
    _: dict[str, Any] = Depends(require_admin),
    conn: Any = Depends(get_db),
) -> Response:
    data = _build_overview(request, conn, date_from, date_to, channel, client)
    rows: list[list[Any]] = [
        [
            "nama_kampanye",
            "klien",
            "kanal",
            "status_kampanye",
            "status_monitoring",
            "hari_data",
            "biaya_periode_rp",
            "konversi_periode",
            "klik_periode",
            "impresi_periode",
            "anomali_periode",
            "anomali_terbuka",
            "terakhir_dianalisis",
        ]
    ]
    for item in data["campaigns"]:
        rows.append(
            [
                item["name"],
                item["client_name"],
                item["channel"],
                item["status_label"],
                item["monitoring_status_label"],
                item["data_days"],
                f"{item['period_cost']:.0f}",
                item["period_conversions"],
                item["period_clicks"],
                item["period_impressions"],
                item["period_anomalies"],
                item["open_anomalies"],
                item["analysis_last_analyzed_at"] or "",
            ]
        )
    filename = f"laporan-keseluruhan-{data['period']['from']}-{data['period']['to']}.csv"
    return _csv_response(filename, rows)


@router.get("/campaign/{campaign_id}")
def get_campaign_report(
    campaign_id: str,
    request: Request,
    date_from: date | None = Query(default=None, alias="from"),
    date_to: date | None = Query(default=None, alias="to"),
    _: dict[str, Any] = Depends(get_current_user),
    conn: Any = Depends(get_db),
) -> dict[str, Any]:
    settings: Settings = request.app.state.settings
    return _campaign_report(conn, campaign_id, date_from, date_to, settings.ai_min_days)


@router.get("/campaign/{campaign_id}/export")
def export_campaign_report(
    campaign_id: str,
    request: Request,
    date_from: date | None = Query(default=None, alias="from"),
    date_to: date | None = Query(default=None, alias="to"),
    _: dict[str, Any] = Depends(get_current_user),
    conn: Any = Depends(get_db),
) -> Response:
    settings: Settings = request.app.state.settings
    report = _campaign_report(conn, campaign_id, date_from, date_to, settings.ai_min_days)
    header = [
        "tanggal",
        "biaya_rp",
        "impresi",
        "klik",
        "konversi",
        "ctr_persen",
        "cpc_rp",
        "cpa_rp",
        "conversion_rate_persen",
        "status_anomali",
        "skor_anomali",
        "tingkat_keparahan",
        "alasan",
        "saran_evaluasi",
        "status_tindak_lanjut",
        "catatan_tindak_lanjut",
        "dianalisis_pada",
    ]
    rows: list[list[Any]] = [header]
    for item in report["series"]:
        detection = item["detection"]
        if detection is None:
            status_label = "Belum dianalisis"
            severity_label = ""
            reason = ""
            recommendation = ""
            score = ""
            follow_up_label = ""
            note = ""
            analyzed_at = ""
        elif detection["is_anomaly"]:
            status_label = "Ya"
            severity_label = detection["severity_label"]
            reason = detection["reason"]
            recommendation = detection["recommendation"]
            score = f"{detection['anomaly_score']:.6f}"
            follow_up_label = detection["follow_up_label"]
            note = detection["follow_up_note"] or ""
            analyzed_at = detection["analyzed_at"] or ""
        else:
            status_label = "Tidak"
            severity_label = ""
            reason = ""
            recommendation = ""
            score = f"{detection['anomaly_score']:.6f}"
            follow_up_label = ""
            note = ""
            analyzed_at = detection["analyzed_at"] or ""
        rows.append(
            [
                item["date"],
                f"{item['cost']:.0f}",
                item["impressions"],
                item["clicks"],
                item["conversions"],
                f"{item['ctr'] * 100:.2f}",
                f"{item['cpc']:.2f}",
                f"{item['cpa']:.2f}",
                f"{item['cvr'] * 100:.2f}",
                status_label,
                score,
                severity_label,
                reason,
                recommendation,
                follow_up_label,
                note,
                analyzed_at,
            ]
        )
    period = report["period"]
    suffix = f"{period['from'] or 'awal'}-{period['to'] or 'akhir'}"
    filename = f"laporan-kampanye-{campaign_id[:8]}-{suffix}.csv"
    return _csv_response(filename, rows)
