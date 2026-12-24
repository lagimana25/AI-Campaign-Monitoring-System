"""Entry point layanan API untuk hosting online (container/PaaS).

Menjalankan seed data dummy secara otomatis hanya bila database masih kosong,
lalu menjalankan Uvicorn pada host 0.0.0.0 dan port dari environment ``PORT``.
Database yang sudah berisi data tidak diubah saat layanan restart.

Pemakaian lokal (opsional):
  python scripts/start_api.py
  SEED_DEMO_ON_EMPTY=0 python scripts/start_api.py
"""

from __future__ import annotations

import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SCRIPTS_DIR = ROOT / "scripts"
API_DIR = ROOT / "services" / "api"
for path in (SCRIPTS_DIR, API_DIR):
    if str(path) not in sys.path:
        sys.path.insert(0, str(path))


def _truthy(value: str) -> bool:
    return value.strip().lower() not in {"0", "false", "no", "off"}


def main() -> int:
    if _truthy(os.getenv("SEED_DEMO_ON_EMPTY", "1")):
        import seed_demo  # noqa: PLC0415

        seed_demo.main(["--if-empty"])

    import uvicorn  # noqa: PLC0415

    port = int(os.getenv("PORT", "8000"))
    uvicorn.run(
        "api_service.main:app",
        host="0.0.0.0",
        port=port,
        proxy_headers=True,
        forwarded_allow_ips=os.getenv("FORWARDED_ALLOW_IPS", "*"),
        log_level=os.getenv("LOG_LEVEL", "info"),
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
