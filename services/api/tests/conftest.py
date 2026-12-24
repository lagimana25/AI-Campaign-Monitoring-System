"""Fixture pengujian layanan API lokal (database SQLite sementara + layanan AI nyata)."""

from __future__ import annotations

import socket
import subprocess
import sys
import time
from pathlib import Path
from types import SimpleNamespace

import httpx
import pytest
from fastapi.testclient import TestClient

TESTS_DIR = Path(__file__).resolve().parent
ROOT = TESTS_DIR.parents[2]
for path in (ROOT / "services" / "api", ROOT / "services" / "ai", TESTS_DIR):
    if str(path) not in sys.path:
        sys.path.insert(0, str(path))

from api_helpers import ADMIN, STAFF, insert_user, login_headers  # noqa: E402
from api_service.config import Settings  # noqa: E402
from api_service.main import create_app  # noqa: E402


def _free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])


@pytest.fixture(scope="session")
def ai_url():
    """Menjalankan layanan AI sungguhan (uvicorn) untuk pengujian integrasi."""
    port = _free_port()
    process = subprocess.Popen(
        [
            sys.executable,
            "-m",
            "uvicorn",
            "ai_service.main:app",
            "--host",
            "127.0.0.1",
            "--port",
            str(port),
            "--log-level",
            "warning",
        ],
        cwd=str(ROOT / "services" / "ai"),
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    base_url = f"http://127.0.0.1:{port}"
    deadline = time.time() + 40
    while time.time() < deadline:
        if process.poll() is not None:
            raise RuntimeError("Layanan AI berhenti sebelum siap.")
        try:
            if httpx.get(f"{base_url}/health", timeout=1.0).status_code == 200:
                break
        except httpx.HTTPError:
            time.sleep(0.2)
    else:
        process.terminate()
        raise RuntimeError("Layanan AI tidak siap dalam 40 detik.")
    yield base_url
    process.terminate()
    try:
        process.wait(timeout=5)
    except subprocess.TimeoutExpired:
        process.kill()


@pytest.fixture
def db_path(tmp_path: Path) -> Path:
    return tmp_path / "test.db"


@pytest.fixture
def settings(db_path: Path, ai_url: str) -> Settings:
    return Settings(
        root_dir=ROOT,
        database_path=db_path,
        app_secret="rahasia-pengujian-0123456789abcdef0123456789abcdef",
        access_token_expire_minutes=60,
        ai_service_url=ai_url,
        ai_timeout_seconds=15.0,
        ai_min_days=14,
        cors_origins=["http://localhost:5173"],
        reports_dir=ROOT / "reports",
        is_dev_secret=False,
    )


@pytest.fixture
def app(settings: Settings):
    return create_app(settings)


@pytest.fixture
def client(app):
    with TestClient(app) as test_client:
        yield test_client


@pytest.fixture
def accounts(client: TestClient, db_path: Path) -> SimpleNamespace:
    admin_id = insert_user(db_path, email=ADMIN["email"], password=ADMIN["password"], role="admin", full_name=ADMIN["full_name"])
    staff_id = insert_user(db_path, email=STAFF["email"], password=STAFF["password"], role="marketing_staff", full_name=STAFF["full_name"])
    return SimpleNamespace(
        admin=login_headers(client, ADMIN["email"], ADMIN["password"]),
        staff=login_headers(client, STAFF["email"], STAFF["password"]),
        admin_id=admin_id,
        staff_id=staff_id,
    )
