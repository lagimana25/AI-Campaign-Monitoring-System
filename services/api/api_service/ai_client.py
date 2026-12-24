"""Klien HTTP untuk layanan AI (services/ai)."""
from __future__ import annotations

from typing import Any

import httpx


class AIServiceError(Exception):
    def __init__(self, message: str, *, unavailable: bool = True) -> None:
        super().__init__(message)
        self.message = message
        self.unavailable = unavailable


def _extract_detail(response: httpx.Response) -> str:
    try:
        payload = response.json()
    except ValueError:
        return ""
    detail = payload.get("detail")
    if isinstance(detail, str):
        return detail
    if isinstance(detail, list) and detail:
        first = detail[0]
        if isinstance(first, dict):
            return str(first.get("msg", ""))
    if isinstance(detail, dict):
        return str(detail.get("message", ""))
    return ""


def analyze_campaign(
    *,
    base_url: str,
    payload: dict[str, Any],
    timeout: float = 20.0,
) -> dict[str, Any]:
    """Memanggil POST /analyze pada layanan AI.

    Raises:
        AIServiceError(unavailable=True) untuk gangguan koneksi/timeout/5xx.
        AIServiceError(unavailable=False) untuk payload ditolak (4xx).
    """
    url = f"{base_url.rstrip('/')}/analyze"
    try:
        response = httpx.post(url, json=payload, timeout=timeout)
    except httpx.TimeoutException as exc:
        raise AIServiceError(
            "Layanan AI tidak merespons tepat waktu. Silakan coba lagi."
        ) from exc
    except httpx.HTTPError as exc:
        raise AIServiceError(
            "Layanan AI tidak dapat dihubungi. Fitur lain tetap berjalan; silakan coba lagi."
        ) from exc

    if response.status_code >= 500:
        raise AIServiceError(
            "Layanan AI mengalami gangguan internal. Silakan coba lagi beberapa saat."
        )
    if response.status_code >= 400:
        detail = _extract_detail(response) or f"HTTP {response.status_code}"
        raise AIServiceError(f"Permintaan analisis ditolak layanan AI: {detail}", unavailable=False)

    try:
        data = response.json()
    except ValueError as exc:
        raise AIServiceError("Respons layanan AI tidak dapat dibaca.") from exc
    if not isinstance(data, dict) or "results" not in data:
        raise AIServiceError("Respons layanan AI tidak sesuai format yang diharapkan.")
    return data
