"""Endpoint input data performa manual dan impor CSV."""
from __future__ import annotations

import csv
import io
import math
import re
import uuid
from datetime import date, timedelta
from typing import Any

from fastapi import APIRouter, Depends, File, Form, Query, Response, UploadFile

from ..db import get_db, transaction, utc_now
from ..domain import serialize_performance_row
from ..errors import AppError
from ..schemas import PerformanceCreate
from ..security import get_current_user, require_staff

router = APIRouter(prefix="/performance", tags=["performance"])
campaign_router = APIRouter(prefix="/campaigns", tags=["performance"])

REQUIRED_COLUMNS = ["campaign_id", "date", "cost", "impressions", "clicks", "conversions"]
DATE_PATTERN = re.compile(r"^\d{4}-\d{2}-\d{2}$")
MAX_CSV_BYTES = 2 * 1024 * 1024
MAX_CSV_ROWS = 5000

CHANNEL_SAMPLE_BASE = {
    "Google Ads": {"cost": 6_400_000, "impressions": 30_000, "clicks": 1_800, "conversions": 84},
    "Meta Ads": {"cost": 5_400_000, "impressions": 88_000, "clicks": 1_760, "conversions": 67},
    "YouTube Ads": {"cost": 4_300_000, "impressions": 205_000, "clicks": 1_520, "conversions": 38},
    "TikTok Ads": {"cost": 4_800_000, "impressions": 142_000, "clicks": 1_820, "conversions": 56},
    "Lainnya": {"cost": 3_500_000, "impressions": 45_000, "clicks": 900, "conversions": 27},
}


def _get_campaign_or_404(conn: Any, campaign_id: str) -> Any:
    row = conn.execute("SELECT * FROM campaigns WHERE id = ?", (campaign_id,)).fetchone()
    if row is None:
        raise AppError(404, "campaign_not_found", "Kampanye tidak ditemukan.")
    return row


def _fetch_record(conn: Any, record_id: str) -> Any:
    return conn.execute(
        """
        SELECT pr.*, u.full_name AS input_by_name
        FROM performance_records pr
        LEFT JOIN users u ON u.id = pr.input_by
        WHERE pr.id = ?
        """,
        (record_id,),
    ).fetchone()


def _record_response(conn: Any, record_id: str, campaign_name: str) -> dict[str, Any]:
    row = _fetch_record(conn, record_id)
    data = serialize_performance_row(row)
    data["campaign_name"] = campaign_name
    return data


@router.post("", status_code=201)
def create_performance(
    payload: PerformanceCreate,
    staff: dict[str, Any] = Depends(require_staff),
    conn: Any = Depends(get_db),
) -> dict[str, Any]:
    campaign = _get_campaign_or_404(conn, payload.campaign_id)
    date_string = payload.date.isoformat()
    existing = conn.execute(
        "SELECT id FROM performance_records WHERE campaign_id = ? AND record_date = ?",
        (campaign["id"], date_string),
    ).fetchone()

    if existing is not None and not payload.overwrite:
        raise AppError(
            409,
            "duplicate_record",
            f"Data performa {campaign['name']} untuk tanggal {date_string} sudah ada. Konfirmasi untuk menimpa data lama.",
            {"date": "Data pada tanggal ini sudah ada."},
        )

    now = utc_now()
    overwritten = existing is not None
    record_id = existing["id"] if overwritten else str(uuid.uuid4())
    with transaction(conn):
        if overwritten:
            conn.execute(
                """
                UPDATE performance_records
                SET cost = ?, impressions = ?, clicks = ?, conversions = ?, input_by = ?, updated_at = ?
                WHERE id = ?
                """,
                (
                    float(payload.cost),
                    int(payload.impressions),
                    int(payload.clicks),
                    int(payload.conversions),
                    staff["id"],
                    now,
                    record_id,
                ),
            )
            # Data berubah, maka hasil deteksi lama untuk record ini tidak lagi berlaku.
            conn.execute("DELETE FROM detection_results WHERE record_id = ?", (record_id,))
        else:
            conn.execute(
                """
                INSERT INTO performance_records
                    (id, campaign_id, record_date, cost, impressions, clicks, conversions, input_by, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    record_id,
                    campaign["id"],
                    date_string,
                    float(payload.cost),
                    int(payload.impressions),
                    int(payload.clicks),
                    int(payload.conversions),
                    staff["id"],
                    now,
                    now,
                ),
            )

    record = _record_response(conn, record_id, campaign["name"])
    return {
        "message": (
            f"Data performa tanggal {date_string} berhasil ditimpa."
            if overwritten
            else f"Data performa tanggal {date_string} berhasil disimpan."
        ),
        "overwritten": overwritten,
        "record": record,
    }


@campaign_router.get("/{campaign_id}/performance")
def list_campaign_performance(
    campaign_id: str,
    date_from: date | None = None,
    date_to: date | None = None,
    limit: int = Query(default=0, ge=0, le=5000),
    _: dict[str, Any] = Depends(get_current_user),
    conn: Any = Depends(get_db),
) -> dict[str, Any]:
    campaign = _get_campaign_or_404(conn, campaign_id)
    if date_from and date_to and date_from > date_to:
        raise AppError(422, "invalid_date_range", "Tanggal awal tidak boleh setelah tanggal akhir.")

    query = """
        SELECT pr.*, u.full_name AS input_by_name
        FROM performance_records pr
        LEFT JOIN users u ON u.id = pr.input_by
        WHERE pr.campaign_id = ?
    """
    params: list[Any] = [campaign_id]
    if date_from:
        query += " AND pr.record_date >= ?"
        params.append(date_from.isoformat())
    if date_to:
        query += " AND pr.record_date <= ?"
        params.append(date_to.isoformat())
    query += " ORDER BY pr.record_date ASC"
    rows = conn.execute(query, params).fetchall()
    total = len(rows)
    if limit and len(rows) > limit:
        rows = rows[-limit:]
    return {
        "campaign": {"id": campaign["id"], "name": campaign["name"], "channel": campaign["channel"]},
        "total": total,
        "records": [serialize_performance_row(row) for row in rows],
    }


def _decode_csv(content: bytes) -> str:
    if not content:
        raise AppError(422, "empty_csv", "File CSV kosong. Unggah file yang berisi data performa.")
    if len(content) > MAX_CSV_BYTES:
        raise AppError(
            413,
            "file_too_large",
            f"Ukuran file melebihi batas {MAX_CSV_BYTES // (1024 * 1024)} MB.",
        )
    try:
        return content.decode("utf-8-sig")
    except UnicodeDecodeError as exc:
        raise AppError(
            422,
            "invalid_encoding",
            "File harus berupa CSV teks dengan encoding UTF-8.",
        ) from exc


def _parse_csv_table(text: str) -> list[tuple[int, dict[str, str]]]:
    reader = csv.reader(io.StringIO(text))
    all_rows = list(reader)
    if not all_rows:
        raise AppError(422, "empty_csv", "File CSV kosong. Unggah file yang berisi data performa.")
    header_raw = all_rows[0]
    header = [cell.strip().lower() for cell in header_raw]
    if len(set(header)) != len(header):
        raise AppError(422, "invalid_csv_header", "Header CSV mengandung nama kolom ganda.")
    missing = [col for col in REQUIRED_COLUMNS if col not in header]
    if missing:
        raise AppError(
            422,
            "invalid_csv_header",
            "Kolom CSV tidak lengkap. Kolom wajib: campaign_id, date, cost, impressions, clicks, conversions.",
            {"csv." + col: "Kolom wajib tidak ditemukan." for col in missing},
        )
    index = {col: header.index(col) for col in REQUIRED_COLUMNS}
    data_rows: list[tuple[int, dict[str, str]]] = []
    for row_number, raw in enumerate(all_rows[1:], start=2):
        if not raw or all(str(cell).strip() == "" for cell in raw):
            continue
        values = {
            col: (str(raw[index[col]]).strip() if index[col] < len(raw) else "")
            for col in REQUIRED_COLUMNS
        }
        data_rows.append((row_number, values))
    if not data_rows:
        raise AppError(422, "empty_csv", "File CSV tidak memiliki baris data.")
    if len(data_rows) > MAX_CSV_ROWS:
        raise AppError(
            413,
            "too_many_rows",
            f"Jumlah baris data melebihi batas {MAX_CSV_ROWS} baris per unggahan.",
        )
    return data_rows


def _parse_numeric(
    text: str,
    label: str,
    *,
    integer: bool = False,
) -> tuple[float | int | None, str | None]:
    if text == "":
        return None, f"{label} wajib diisi."
    if "," in text and "." in text:
        return None, f"{label} harus berupa angka tanpa pemisah ribuan."
    try:
        value = float(text)
    except ValueError:
        return None, f"{label} harus berupa angka."
    if not math.isfinite(value):
        return None, f"{label} harus berupa angka yang valid."
    if integer:
        if value != int(value):
            return None, f"{label} harus berupa bilangan bulat."
        value = int(value)
    if value < 0:
        return None, f"{label} tidak boleh negatif."
    return value, None


def _validate_csv_rows(
    conn: Any,
    rows: list[tuple[int, dict[str, str]]],
    *,
    overwrite: bool,
) -> tuple[dict[str, Any], list[dict[str, Any]]]:
    campaign_map = {
        row["id"]: row["name"]
        for row in conn.execute("SELECT id, name FROM campaigns").fetchall()
    }
    parsed_rows: list[dict[str, Any]] = []
    seen_in_file: dict[tuple[str, str], int] = {}

    for row_number, values in rows:
        errors: list[str] = []
        campaign_id = values["campaign_id"]
        campaign_name = campaign_map.get(campaign_id)
        if not campaign_id:
            errors.append("campaign_id wajib diisi.")
        elif campaign_name is None:
            errors.append("Kampanye dengan campaign_id tersebut tidak ditemukan.")

        date_text = values["date"]
        parsed_date: date | None = None
        if not date_text:
            errors.append("Tanggal wajib diisi.")
        elif not DATE_PATTERN.match(date_text):
            errors.append("Tanggal harus menggunakan format YYYY-MM-DD.")
        else:
            try:
                parsed_date = date.fromisoformat(date_text)
            except ValueError:
                errors.append("Tanggal tidak valid (periksa bulan dan hari).")

        cost, err = _parse_numeric(values["cost"], "Biaya")
        if err:
            errors.append(err)
        impressions, err = _parse_numeric(values["impressions"], "Impressi", integer=True)
        if err:
            errors.append(err)
        clicks, err = _parse_numeric(values["clicks"], "Klik", integer=True)
        if err:
            errors.append(err)
        conversions, err = _parse_numeric(values["conversions"], "Konversi", integer=True)
        if err:
            errors.append(err)

        if isinstance(clicks, int) and isinstance(impressions, int) and clicks > impressions:
            errors.append("Jumlah klik tidak boleh melebihi impresi.")

        duplicate_key = (campaign_id, date_text)
        if campaign_id and parsed_date is not None:
            if duplicate_key in seen_in_file:
                errors.append(f"Duplikat di dalam file (sudah muncul pada baris {seen_in_file[duplicate_key]}).")
            else:
                seen_in_file[duplicate_key] = row_number

        existing_id: str | None = None
        if campaign_name is not None and parsed_date is not None:
            existing = conn.execute(
                "SELECT id FROM performance_records WHERE campaign_id = ? AND record_date = ?",
                (campaign_id, parsed_date.isoformat()),
            ).fetchone()
            if existing is not None:
                existing_id = existing["id"]
                if not overwrite:
                    errors.append(
                        f"Data untuk kampanye ini pada tanggal {parsed_date.isoformat()} sudah ada. Aktifkan opsi timpa untuk mengganti."
                    )
        parsed_rows.append(
            {
                "row_number": row_number,
                "campaign_id": campaign_id or None,
                "campaign_name": campaign_name,
                "date": parsed_date.isoformat() if parsed_date is not None else (date_text or None),
                "cost": float(cost) if cost is not None else None,
                "impressions": impressions,
                "clicks": clicks,
                "conversions": conversions,
                "valid": len(errors) == 0,
                "errors": errors,
                "will_overwrite": bool(existing_id is not None and overwrite and len(errors) == 0),
            }
        )

    valid_rows = sum(1 for row in parsed_rows if row["valid"])
    summary = {
        "total_rows": len(parsed_rows),
        "valid_rows": valid_rows,
        "invalid_rows": len(parsed_rows) - valid_rows,
        "will_overwrite": sum(1 for row in parsed_rows if row["will_overwrite"]),
        "overwrite_enabled": overwrite,
    }
    return summary, parsed_rows


async def _process_upload(
    conn: Any,
    file: UploadFile,
    overwrite: bool,
) -> tuple[dict[str, Any], list[dict[str, Any]]]:
    content = await file.read()
    text = _decode_csv(content)
    raw_rows = _parse_csv_table(text)
    return _validate_csv_rows(conn, raw_rows, overwrite=overwrite)


@router.post("/import/preview")
async def preview_csv_import(
    file: UploadFile = File(...),
    overwrite: bool = Form(False),
    staff: dict[str, Any] = Depends(require_staff),
    conn: Any = Depends(get_db),
) -> dict[str, Any]:
    _ = staff
    try:
        summary, rows = await _process_upload(conn, file, overwrite)
    finally:
        await file.close()
    return {
        "message": (
            f"{summary['valid_rows']} baris valid dan {summary['invalid_rows']} baris tidak valid ditemukan."
        ),
        "summary": summary,
        "rows": rows,
    }


@router.post("/import/commit")
async def commit_csv_import(
    file: UploadFile = File(...),
    overwrite: bool = Form(False),
    staff: dict[str, Any] = Depends(require_staff),
    conn: Any = Depends(get_db),
) -> dict[str, Any]:
    try:
        summary, rows = await _process_upload(conn, file, overwrite)
    finally:
        await file.close()

    if summary["valid_rows"] == 0:
        raise AppError(
            422,
            "no_valid_rows",
            "Tidak ada baris valid yang dapat disimpan. Perbaiki CSV atau aktifkan opsi timpa lalu unggah ulang.",
        )

    inserted = 0
    overwritten = 0
    now = utc_now()
    with transaction(conn):
        for row in rows:
            if not row["valid"]:
                continue
            existing = conn.execute(
                "SELECT id FROM performance_records WHERE campaign_id = ? AND record_date = ?",
                (row["campaign_id"], row["date"]),
            ).fetchone()
            if existing is not None:
                if not overwrite:
                    continue
                conn.execute(
                    """
                    UPDATE performance_records
                    SET cost = ?, impressions = ?, clicks = ?, conversions = ?, input_by = ?, updated_at = ?
                    WHERE id = ?
                    """,
                    (
                        row["cost"],
                        row["impressions"],
                        row["clicks"],
                        row["conversions"],
                        staff["id"],
                        now,
                        existing["id"],
                    ),
                )
                conn.execute("DELETE FROM detection_results WHERE record_id = ?", (existing["id"],))
                overwritten += 1
            else:
                conn.execute(
                    """
                    INSERT INTO performance_records
                        (id, campaign_id, record_date, cost, impressions, clicks, conversions, input_by, created_at, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        str(uuid.uuid4()),
                        row["campaign_id"],
                        row["date"],
                        row["cost"],
                        row["impressions"],
                        row["clicks"],
                        row["conversions"],
                        staff["id"],
                        now,
                        now,
                    ),
                )
                inserted += 1

    invalid_rows = [
        {
            "row_number": row["row_number"],
            "campaign_id": row["campaign_id"],
            "campaign_name": row["campaign_name"],
            "date": row["date"],
            "errors": row["errors"],
        }
        for row in rows
        if not row["valid"]
    ]
    return {
        "message": (
            f"{inserted + overwritten} baris valid berhasil disimpan "
            f"({inserted} baru, {overwritten} ditimpa); {len(invalid_rows)} baris tidak valid dilewati."
        ),
        "summary": {
            **summary,
            "inserted": inserted,
            "overwritten": overwritten,
            "saved": inserted + overwritten,
            "skipped_invalid": len(invalid_rows),
        },
        "invalid_rows": invalid_rows,
    }


@router.get("/sample-csv")
def download_sample_csv(
    campaign_id: str = Query(..., min_length=1),
    _: dict[str, Any] = Depends(require_staff),
    conn: Any = Depends(get_db),
) -> Response:
    campaign = _get_campaign_or_404(conn, campaign_id)
    existing_dates = {
        row["record_date"]
        for row in conn.execute(
            "SELECT record_date FROM performance_records WHERE campaign_id = ?",
            (campaign_id,),
        ).fetchall()
    }
    last = conn.execute(
        """
        SELECT * FROM performance_records WHERE campaign_id = ?
        ORDER BY record_date DESC LIMIT 1
        """,
        (campaign_id,),
    ).fetchone()
    if last is not None:
        base = {
            "cost": float(last["cost"]),
            "impressions": int(last["impressions"]),
            "clicks": int(last["clicks"]),
            "conversions": int(last["conversions"]),
        }
        anchor = date.fromisoformat(last["record_date"])
    else:
        base = dict(CHANNEL_SAMPLE_BASE.get(campaign["channel"], CHANNEL_SAMPLE_BASE["Lainnya"]))
        anchor = date.fromisoformat(campaign["end_date"])

    cursor = anchor + timedelta(days=1)
    valid_dates: list[date] = []
    guard = 0
    while len(valid_dates) < 4 and guard < 120:
        iso = cursor.isoformat()
        if iso not in existing_dates:
            valid_dates.append(cursor)
        cursor += timedelta(days=1)
        guard += 1

    multipliers = [1.0, 1.02, 0.99, 1.01]
    output_rows: list[list[Any]] = []
    for day, mult in zip(valid_dates, multipliers):
        cost = round(base["cost"] * mult / 1000) * 1000
        impressions = max(1, round(base["impressions"] * mult))
        clicks = min(impressions, max(1, round(base["clicks"] * mult)))
        conversions = max(0, round(base["conversions"] * mult))
        output_rows.append([campaign_id, day.isoformat(), cost, impressions, clicks, conversions])

    invalid_day_1 = cursor
    cursor += timedelta(days=1)
    invalid_day_2 = cursor
    output_rows.append(
        [campaign_id, invalid_day_1.isoformat(), int(base["cost"]), int(base["impressions"]), int(base["impressions"]) + 1500, int(base["conversions"])]
    )
    output_rows.append(
        [campaign_id, invalid_day_2.isoformat(), -250000, int(base["impressions"]), int(base["clicks"]), int(base["conversions"])]
    )

    buffer = io.StringIO()
    writer = csv.writer(buffer)
    writer.writerow(REQUIRED_COLUMNS)
    writer.writerows(output_rows)
    filename = f"contoh-performa-{campaign_id[:8]}.csv"
    return Response(
        content="\ufeff" + buffer.getvalue(),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
