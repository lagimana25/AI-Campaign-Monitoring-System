"""FastAPI service untuk deteksi anomali Isolation Forest.

Endpoint:
  GET  /health
  POST /analyze
"""

from __future__ import annotations

import os
from datetime import date
from typing import Any

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, ConfigDict, Field, field_validator

from .detector import (
    InsufficientDataError,
    ModelConfig,
    TooManyRecordsError,
    analyze_records,
)

SERVICE_NAME = "ai-campaign-monitor"
SERVICE_VERSION = "1.0.0"


def load_config() -> ModelConfig:
    def env_float(name: str, default: float) -> float:
        try:
            return float(os.getenv(name, str(default)))
        except ValueError:
            return default

    def env_int(name: str, default: int) -> int:
        try:
            return int(os.getenv(name, str(default)))
        except ValueError:
            return default

    return ModelConfig(
        n_estimators=100,
        contamination=env_float("AI_CONTAMINATION", 0.07),
        random_state=42,
        min_days=env_int("AI_MIN_DAYS", 14),
        max_rows=env_int("AI_MAX_ROWS", 5000),
    )


class PerformanceRecordIn(BaseModel):
    model_config = ConfigDict(extra="ignore")

    record_id: str | None = None
    date: date
    cost: float = Field(ge=0, description="Biaya iklan harian (Rupiah)")
    impressions: int = Field(ge=0)
    clicks: int = Field(ge=0)
    conversions: int = Field(ge=0)

    @field_validator("record_id")
    @classmethod
    def strip_record_id(cls, value: str | None) -> str | None:
        if value is None:
            return None
        stripped = value.strip()
        return stripped or None


class AnalyzeRequest(BaseModel):
    model_config = ConfigDict(extra="ignore")

    campaign_id: str | None = None
    records: list[PerformanceRecordIn] = Field(min_length=1, max_length=5000)

    @field_validator("records")
    @classmethod
    def validate_clicks(cls, records: list[PerformanceRecordIn]) -> list[PerformanceRecordIn]:
        for idx, rec in enumerate(records):
            if rec.clicks > rec.impressions:
                raise ValueError(
                    f"Baris {idx + 1}: jumlah klik ({rec.clicks}) tidak boleh melebihi impresi ({rec.impressions})."
                )
        return records


app = FastAPI(
    title="AI Campaign Monitoring - Anomaly Detection Service",
    version=SERVICE_VERSION,
    description="Layanan deteksi anomali kampanye iklan menggunakan Isolation Forest (Scikit-learn).",
)


@app.get("/health")
def health() -> dict[str, Any]:
    cfg = load_config()
    return {
        "status": "ok",
        "service": SERVICE_NAME,
        "version": SERVICE_VERSION,
        "model": "IsolationForest",
        "config": {
            "n_estimators": cfg.n_estimators,
            "contamination": cfg.contamination,
            "random_state": cfg.random_state,
            "min_days": cfg.min_days,
            "max_rows": cfg.max_rows,
        },
    }


@app.post("/analyze")
def analyze(payload: AnalyzeRequest) -> dict[str, Any]:
    cfg = load_config()
    records: list[dict[str, Any]] = []
    for rec in payload.records:
        item = rec.model_dump()
        item["date"] = rec.date.isoformat()
        records.append(item)

    days_count = len({rec.date for rec in payload.records})
    try:
        result = analyze_records(records, cfg)
    except InsufficientDataError as exc:
        return {
            "status": "insufficient_data",
            "campaign_id": payload.campaign_id,
            "days_analyzed": exc.days,
            "minimum_days": exc.minimum,
            "message": str(exc),
            "model": {
                "name": "IsolationForest",
                "library": "scikit-learn",
                "n_estimators": cfg.n_estimators,
                "contamination": cfg.contamination,
                "random_state": cfg.random_state,
            },
            "summary": {
                "days_analyzed": days_count,
                "records_analyzed": 0,
                "anomalies_found": 0,
                "by_severity": {"low": 0, "medium": 0, "high": 0},
                "anomaly_rate": 0.0,
            },
            "results": [],
        }
    except TooManyRecordsError as exc:
        raise HTTPException(status_code=413, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    result["campaign_id"] = payload.campaign_id
    return result
