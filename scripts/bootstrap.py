"""Menyiapkan lingkungan pengembangan AI Campaign Monitoring System dari nol.

Langkah yang dijalankan:
  1. Membuat virtual env Python ``.venv`` bila belum ada.
  2. Memasang dependensi Python dari ``requirements.txt``.
  3. Membuat ``.env`` dari ``.env.example`` dengan ``APP_SECRET`` acak (bila belum ada).
  4. Memasang dependensi frontend (``npm ci`` di ``apps/web``) bila ``node_modules`` belum ada.
  5. Mengisi database demo SQLite ``data/app.db`` (bila belum ada atau dengan ``--reseed``).
  6. Menjalankan evaluasi model dan menulis ``reports/model_evaluation.json``.

Pemakaian (dari root repositori):
  python scripts/bootstrap.py
  python scripts/bootstrap.py --reseed
  python scripts/bootstrap.py --skip-frontend
  python scripts/bootstrap.py --skip-evaluate

Setelah selesai, jalankan semua layanan dengan:  node scripts/dev.mjs
"""

from __future__ import annotations

import argparse
import os
import secrets
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
VENV_DIR = ROOT / ".venv"
VENV_PYTHON = VENV_DIR / ("Scripts/python.exe" if os.name == "nt" else "bin/python")
WEB_DIR = ROOT / "apps" / "web"
ENV_FILE = ROOT / ".env"
ENV_EXAMPLE = ROOT / ".env.example"
DB_FILE = ROOT / "data" / "app.db"

PYTHON_IMPORTS = (
    "fastapi, uvicorn, pydantic, multipart, httpx, jwt, dotenv, sklearn, numpy, pytest"
)


def info(message: str) -> None:
    print(f"[bootstrap] {message}", flush=True)


def run(command: list[str], cwd: Path = ROOT, check: bool = True) -> int:
    printable = " ".join(f'"{part}"' if " " in part else part for part in command)
    info(f"$ {printable}  (di {cwd.relative_to(ROOT) if cwd != ROOT else '.'})")
    completed = subprocess.run(command, cwd=str(cwd), check=False)
    if check and completed.returncode != 0:
        raise SystemExit(f"[bootstrap] Perintah gagal (kode {completed.returncode}): {printable}")
    return completed.returncode


def python_version_ok() -> bool:
    return sys.version_info >= (3, 10)


def ensure_venv() -> None:
    if VENV_PYTHON.exists():
        info(f"Virtual env sudah ada: {VENV_PYTHON.relative_to(ROOT)}")
        return
    info("Membuat virtual env .venv ...")
    run([sys.executable, "-m", "venv", str(VENV_DIR)])
    if not VENV_PYTHON.exists():
        raise SystemExit("[bootstrap] Gagal membuat virtual env. Pastikan modul 'venv' tersedia (di Debian/Ubuntu: sudo apt install python3-venv).")


def ensure_python_deps(force: bool) -> None:
    if not force and run([str(VENV_PYTHON), "-c", f"import {PYTHON_IMPORTS}"], check=False) == 0:
        info("Dependensi Python sudah terpasang.")
        return
    info("Memasang dependensi Python dari requirements.txt ...")
    run([str(VENV_PYTHON), "-m", "pip", "install", "--disable-pip-version-check", "-r", str(ROOT / "requirements.txt")])


def ensure_env_file() -> None:
    if ENV_FILE.exists():
        info(".env sudah ada; nilai rahasia yang ada tidak diubah.")
        return
    if not ENV_EXAMPLE.exists():
        raise SystemExit("[bootstrap] .env.example tidak ditemukan.")
    content = ENV_EXAMPLE.read_text(encoding="utf-8")
    secret = secrets.token_urlsafe(36)
    if "APP_SECRET=" in content:
        lines = []
        for line in content.splitlines():
            if line.startswith("APP_SECRET="):
                lines.append(f"APP_SECRET={secret}")
            else:
                lines.append(line)
        content = "\n".join(lines) + "\n"
    ENV_FILE.write_text(content, encoding="utf-8")
    info(".env dibuat dari .env.example dengan APP_SECRET acak.")


def ensure_frontend(reinstall: bool) -> None:
    if (WEB_DIR / "node_modules").exists() and not reinstall:
        info("Dependensi frontend sudah terpasang (apps/web/node_modules).")
        return
    npm = shutil.which("npm")
    if not npm:
        raise SystemExit("[bootstrap] npm tidak ditemukan di PATH. Pasang Node.js 20.19+ terlebih dahulu, lalu jalankan ulang skrip ini.")
    command = [npm, "ci"] if (WEB_DIR / "package-lock.json").exists() else [npm, "install"]
    run(command, cwd=WEB_DIR)


def ensure_database(reseed: bool) -> None:
    if DB_FILE.exists() and not reseed:
        info("Database demo data/app.db sudah ada (pakai --reseed untuk mengisi ulang data dummy).")
    else:
        info("Mengisi database demo (data dummy) ...")
        run([str(VENV_PYTHON), str(ROOT / "scripts" / "seed_demo.py")])


def evaluate_model() -> None:
    info("Menjalankan evaluasi model Isolation Forest ...")
    run([str(VENV_PYTHON), str(ROOT / "scripts" / "evaluate_model.py")])


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Siapkan lingkungan pengembangan AI Campaign Monitoring System.")
    parser.add_argument("--reseed", action="store_true", help="Kosongkan dan isi ulang database demo (data dummy).")
    parser.add_argument("--force-install", action="store_true", help="Pasang ulang dependensi Python walau sudah terpasang.")
    parser.add_argument("--reinstall-frontend", action="store_true", help="Jalankan ulang npm ci di apps/web.")
    parser.add_argument("--skip-frontend", action="store_true", help="Lewati pemasangan dependensi frontend.")
    parser.add_argument("--skip-evaluate", action="store_true", help="Lewati evaluasi model.")
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    if not python_version_ok():
        raise SystemExit(f"[bootstrap] Python 3.10+ dibutuhkan, versi saat ini {sys.version.split()[0]}.")

    info(f"Python {sys.version.split()[0]} | root {ROOT}")
    ensure_venv()
    ensure_python_deps(args.force_install)
    ensure_env_file()
    if args.skip_frontend:
        info("Melewati dependensi frontend (--skip-frontend).")
    else:
        ensure_frontend(args.reinstall_frontend)
    ensure_database(args.reseed)
    if args.skip_evaluate:
        info("Melewati evaluasi model (--skip-evaluate).")
    else:
        evaluate_model()

    print("")
    info("Selesai. Lingkungan siap digunakan.")
    info("Jalankan layanan:  node scripts/dev.mjs   (atau: npm run dev)")
    info("Buka aplikasi   :  http://127.0.0.1:5173")
    info("Akun demo       :  admin@monitor.local / Admin123!  |  staff@monitor.local / Staff123!")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
