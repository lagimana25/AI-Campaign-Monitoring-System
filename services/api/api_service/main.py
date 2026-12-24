"""Aplikasi FastAPI layanan API lokal AI Campaign Monitoring System."""
from __future__ import annotations

import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from .config import Settings, load_settings
from .db import init_db
from .errors import register_exception_handlers
from .routers import (
    analysis,
    auth,
    campaigns,
    dashboard,
    detections,
    meta,
    performance,
    reports,
    users,
)

SERVICE_NAME = "ai-campaign-monitor-api"
SERVICE_VERSION = "1.0.0"

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
logger = logging.getLogger("campaign-monitor.api")


def create_app(settings: Settings | None = None) -> FastAPI:
    app_settings = settings or load_settings()

    @asynccontextmanager
    async def lifespan(_: FastAPI):
        init_db(app_settings.database_path)
        if app_settings.is_dev_secret:
            logger.warning(
                "APP_SECRET masih memakai nilai pengembangan. Set APP_SECRET di .env untuk produksi."
            )
        yield

    app = FastAPI(
        title="AI Campaign Monitoring System API",
        version=SERVICE_VERSION,
        description=(
            "API lokal untuk autentikasi, kampanye, data performa, analisis AI, "
            "tindak lanjut anomali, dashboard, dan laporan."
        ),
        docs_url="/api/docs",
        redoc_url=None,
        openapi_url="/api/openapi.json",
        lifespan=lifespan,
    )
    app.state.settings = app_settings

    app.add_middleware(
        CORSMiddleware,
        allow_origins=app_settings.cors_origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    register_exception_handlers(app)

    @app.get("/api/health", tags=["meta"])
    def health() -> dict[str, str]:
        return {
            "status": "ok",
            "service": SERVICE_NAME,
            "version": SERVICE_VERSION,
        }

    for router in (
        auth.router,
        users.router,
        campaigns.router,
        performance.router,
        performance.campaign_router,
        analysis.router,
        detections.router,
        dashboard.router,
        reports.router,
        meta.router,
    ):
        app.include_router(router, prefix="/api")

    return app


app = create_app()
