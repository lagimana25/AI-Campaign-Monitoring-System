"""Endpoint menjalankan analisis AI (Isolation Forest) untuk kampanye terpilih."""
from __future__ import annotations

import uuid
from typing import Any

from fastapi import APIRouter, Depends, Request

from .. import ai_client
from ..ai_client import AIServiceError
from ..config import Settings
from ..db import get_db, transaction, utc_now
from ..domain import FOLLOW_UP_LABELS, SEVERITY_LABELS
from ..errors import AppError
from ..schemas import AnalysisRunRequest
from ..security import require_staff

router = APIRouter(prefix="/analysis", tags=["analysis"])


def _resolve_campaigns(conn: Any, payload: AnalysisRunRequest) -> list[Any]:
    if payload.all_campaigns:
        rows = conn.execute("SELECT * FROM campaigns ORDER BY name COLLATE NOCASE").fetchall()
        if not rows:
            raise AppError(422, "no_campaigns", "Belum ada kampanye yang dapat dianalisis.")
        return rows

    placeholders = ", ".join("?" for _ in payload.campaign_ids)
    rows = conn.execute(f"SELECT * FROM campaigns WHERE id IN ({placeholders})", payload.campaign_ids).fetchall()
    by_id = {row["id"]: row for row in rows}
    missing = [cid for cid in payload.campaign_ids if cid not in by_id]
    if missing:
        raise AppError(
            404,
            "campaign_not_found",
            "Salah satu kampanye yang dipilih tidak ditemukan. Muat ulang daftar kampanye.",
        )
    return [by_id[cid] for cid in payload.campaign_ids]


def _load_records(conn: Any, campaign_id: str, date_from: str | None, date_to: str | None) -> list[Any]:
    sql = "SELECT * FROM performance_records WHERE campaign_id = ?"
    params: list[Any] = [campaign_id]
    if date_from:
        sql += " AND record_date >= ?"
        params.append(date_from)
    if date_to:
        sql += " AND record_date <= ?"
        params.append(date_to)
    sql += " ORDER BY record_date ASC"
    return conn.execute(sql, params).fetchall()


def _delete_previous_results(
    conn: Any,
    campaign_id: str,
    date_from: str | None,
    date_to: str | None,
) -> None:
    if date_from is None and date_to is None:
        conn.execute("DELETE FROM detection_results WHERE campaign_id = ?", (campaign_id,))
        return
    sub = "SELECT id FROM performance_records WHERE campaign_id = ?"
    params: list[Any] = [campaign_id]
    if date_from:
        sub += " AND record_date >= ?"
        params.append(date_from)
    if date_to:
        sub += " AND record_date <= ?"
        params.append(date_to)
    conn.execute(f"DELETE FROM detection_results WHERE record_id IN ({sub})", params)


def _insufficient_result(
    campaign: Any,
    days_available: int,
    minimum_days: int,
    date_from: str | None,
    date_to: str | None,
    records_count: int = 0,
) -> dict[str, Any]:
    range_note = ""
    if date_from or date_to:
        range_note = " pada rentang yang dipilih"
    return {
        "campaign_id": campaign["id"],
        "campaign_name": campaign["name"],
        "client_name": campaign["client_name"],
        "channel": campaign["channel"],
        "status": "insufficient_data",
        "status_label": "Data Belum Cukup",
        "days_analyzed": days_available,
        "records_analyzed": 0,
        "records_in_range": records_count,
        "minimum_days": minimum_days,
        "anomalies_found": 0,
        "by_severity": {"low": 0, "medium": 0, "high": 0},
        "anomalies": [],
        "message": (
            f"Data belum cukup{range_note}: tersedia {days_available} hari, "
            f"minimal {minimum_days} hari untuk analisis."
        ),
    }


@router.post("/run")
def run_analysis(
    payload: AnalysisRunRequest,
    request: Request,
    staff: dict[str, Any] = Depends(require_staff),
    conn: Any = Depends(get_db),
) -> dict[str, Any]:
    settings: Settings = request.app.state.settings
    campaigns = _resolve_campaigns(conn, payload)
    date_from = payload.date_from.isoformat() if payload.date_from else None
    date_to = payload.date_to.isoformat() if payload.date_to else None

    selected: list[dict[str, Any]] = []
    for campaign in campaigns:
        rows = _load_records(conn, campaign["id"], date_from, date_to)
        days_count = len({row["record_date"] for row in rows})
        selected.append({"campaign": campaign, "rows": rows, "days": days_count})

    # Panggil layanan AI untuk semua kampanye yang memenuhi syarat sebelum menulis apa pun
    # ke database, sehingga kegagalan layanan AI tidak menghasilkan data setengah jadi.
    ai_responses: dict[str, dict[str, Any]] = {}
    for item in selected:
        if item["days"] < settings.ai_min_days:
            continue
        campaign = item["campaign"]
        ai_payload = {
            "campaign_id": campaign["id"],
            "records": [
                {
                    "record_id": row["id"],
                    "date": row["record_date"],
                    "cost": float(row["cost"]),
                    "impressions": int(row["impressions"]),
                    "clicks": int(row["clicks"]),
                    "conversions": int(row["conversions"]),
                }
                for row in item["rows"]
            ],
        }
        try:
            response = ai_client.analyze_campaign(
                base_url=settings.ai_service_url,
                payload=ai_payload,
                timeout=settings.ai_timeout_seconds,
            )
        except AIServiceError as exc:
            if exc.unavailable:
                raise AppError(
                    503,
                    "ai_unavailable",
                    exc.message,
                    {"ai_service": "Layanan AI tidak tersedia. Fitur lain tetap dapat digunakan."},
                ) from exc
            raise AppError(422, "ai_rejected", exc.message) from exc
        ai_responses[campaign["id"]] = response

    analyzed_at = utc_now()
    totals = {
        "campaigns_requested": len(selected),
        "campaigns_analyzed": 0,
        "campaigns_insufficient": 0,
        "records_analyzed": 0,
        "anomalies_found": 0,
    }
    campaign_results: list[dict[str, Any]] = []

    with transaction(conn):
        for item in selected:
            campaign = item["campaign"]
            rows = item["rows"]
            days_count = item["days"]

            if days_count < settings.ai_min_days:
                totals["campaigns_insufficient"] += 1
                campaign_results.append(
                    _insufficient_result(
                        campaign,
                        days_count,
                        settings.ai_min_days,
                        date_from,
                        date_to,
                        records_count=len(rows),
                    )
                )
                continue

            ai = ai_responses.get(campaign["id"], {})
            if ai.get("status") != "analyzed":
                # Layanan AI dapat mengembalikan insufficient_data jika aturannya berbeda.
                totals["campaigns_insufficient"] += 1
                campaign_results.append(
                    _insufficient_result(
                        campaign,
                        int(ai.get("days_analyzed", days_count)),
                        settings.ai_min_days,
                        date_from,
                        date_to,
                        records_count=len(rows),
                    )
                )
                continue

            raw_results = ai.get("results")
            if not isinstance(raw_results, list):
                raise AppError(502, "ai_invalid_response", "Respons layanan AI tidak lengkap.")
            result_by_record = {str(entry.get("record_id")): entry for entry in raw_results if isinstance(entry, dict)}
            expected_ids = {row["id"] for row in rows}
            if set(result_by_record.keys()) != expected_ids:
                raise AppError(
                    502,
                    "ai_invalid_response",
                    "Jumlah atau ID hasil analisis dari layanan AI tidak sesuai dengan data yang dikirim.",
                )

            _delete_previous_results(conn, campaign["id"], date_from, date_to)

            detections: list[dict[str, Any]] = []
            anomalies: list[dict[str, Any]] = []
            by_severity = {"low": 0, "medium": 0, "high": 0}
            anomalies_found = 0

            for row in rows:
                entry = result_by_record[row["id"]]
                severity = str(entry.get("severity", "low"))
                if severity not in SEVERITY_LABELS:
                    raise AppError(502, "ai_invalid_response", "Tingkat keparahan dari layanan AI tidak dikenal.")
                is_anomaly = bool(entry.get("is_anomaly"))
                detection_id = str(uuid.uuid4())
                conn.execute(
                    """
                    INSERT INTO detection_results
                        (id, campaign_id, record_id, is_anomaly, anomaly_score, severity, reason,
                         recommendation, follow_up_status, follow_up_note, analyzed_by, analyzed_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'new', NULL, ?, ?)
                    """,
                    (
                        detection_id,
                        campaign["id"],
                        row["id"],
                        1 if is_anomaly else 0,
                        float(entry.get("anomaly_score", 0.0)),
                        severity,
                        str(entry.get("reason") or ""),
                        str(entry.get("recommendation") or ""),
                        staff["id"],
                        analyzed_at,
                    ),
                )
                detection = {
                    "id": detection_id,
                    "campaign_id": campaign["id"],
                    "campaign_name": campaign["name"],
                    "client_name": campaign["client_name"],
                    "channel": campaign["channel"],
                    "record_id": row["id"],
                    "date": row["record_date"],
                    "record_date": row["record_date"],
                    "is_anomaly": is_anomaly,
                    "anomaly_score": round(float(entry.get("anomaly_score", 0.0)), 6),
                    "severity": severity,
                    "severity_label": SEVERITY_LABELS[severity],
                    "reason": str(entry.get("reason") or ""),
                    "recommendation": str(entry.get("recommendation") or ""),
                    "follow_up_status": "new",
                    "follow_up_label": FOLLOW_UP_LABELS["new"],
                    "follow_up_note": None,
                    "analyzed_by": staff["id"],
                    "analyzed_by_name": staff["full_name"],
                    "analyzed_at": analyzed_at,
                }
                detections.append(detection)
                if is_anomaly:
                    anomalies_found += 1
                    by_severity[severity] += 1
                    anomalies.append(detection)

            anomalies.sort(key=lambda item: item["date"], reverse=True)
            summary_from_ai = ai.get("summary") or {}
            totals["campaigns_analyzed"] += 1
            totals["records_analyzed"] += len(rows)
            totals["anomalies_found"] += anomalies_found
            campaign_results.append(
                {
                    "campaign_id": campaign["id"],
                    "campaign_name": campaign["name"],
                    "client_name": campaign["client_name"],
                    "channel": campaign["channel"],
                    "status": "analyzed",
                    "status_label": "Selesai Dianalisis",
                    "days_analyzed": int(summary_from_ai.get("days_analyzed", days_count)),
                    "records_analyzed": len(rows),
                    "records_in_range": len(rows),
                    "minimum_days": settings.ai_min_days,
                    "anomalies_found": anomalies_found,
                    "by_severity": by_severity,
                    "model": ai.get("model", {}),
                    "anomalies": anomalies,
                    "results": detections,
                }
            )

    return {
        "message": (
            f"Analisis selesai: {totals['records_analyzed']} baris diproses, "
            f"{totals['anomalies_found']} anomali ditemukan."
        ),
        "analyzed_at": analyzed_at,
        "analyzed_by": {
            "id": staff["id"],
            "full_name": staff["full_name"],
            "role": staff["role"],
        },
        "period": {"date_from": date_from, "date_to": date_to},
        "totals": totals,
        "campaigns": campaign_results,
    }
