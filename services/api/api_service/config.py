"""Konfigurasi layanan API lokal."""
from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path

from dotenv import load_dotenv

ROOT_DIR = Path(__file__).resolve().parents[3]
load_dotenv(ROOT_DIR / ".env")

DEFAULT_DEV_SECRET = "dev-only-secret-ganti-di-produksi-minimal-32-karakter"


def _resolve_path(value: str) -> Path:
    path = Path(value)
    return path if path.is_absolute() else (ROOT_DIR / path)


def _env_int(name: str, default: int) -> int:
    try:
        return int(os.getenv(name, str(default)))
    except ValueError:
        return default


def _env_float(name: str, default: float) -> float:
    try:
        return float(os.getenv(name, str(default)))
    except ValueError:
        return default


@dataclass
class Settings:
    root_dir: Path = ROOT_DIR
    database_path: Path = ROOT_DIR / "data" / "app.db"
    app_secret: str = DEFAULT_DEV_SECRET
    access_token_expire_minutes: int = 480
    ai_service_url: str = "http://127.0.0.1:8001"
    ai_timeout_seconds: float = 20.0
    ai_min_days: int = 14
    cors_origins: list[str] = field(default_factory=lambda: ["http://localhost:5173", "http://127.0.0.1:5173"])
    reports_dir: Path = ROOT_DIR / "reports"
    is_dev_secret: bool = False


def load_settings() -> Settings:
    origins_raw = os.getenv("CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173")
    secret = os.getenv("APP_SECRET", DEFAULT_DEV_SECRET)
    settings = Settings(
        root_dir=ROOT_DIR,
        database_path=_resolve_path(os.getenv("DATABASE_PATH", "data/app.db")),
        app_secret=secret,
        access_token_expire_minutes=_env_int("ACCESS_TOKEN_EXPIRE_MINUTES", 480),
        ai_service_url=os.getenv("AI_SERVICE_URL", "http://127.0.0.1:8001").rstrip("/"),
        ai_timeout_seconds=_env_float("AI_TIMEOUT_SECONDS", 20.0),
        ai_min_days=max(2, _env_int("AI_MIN_DAYS", 14)),
        cors_origins=[item.strip() for item in origins_raw.split(",") if item.strip()],
        reports_dir=ROOT_DIR / "reports",
        is_dev_secret=(secret == DEFAULT_DEV_SECRET),
    )
    return settings
