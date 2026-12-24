"""Format error API yang konsisten untuk seluruh endpoint."""
from __future__ import annotations

import logging
from typing import Any

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

logger = logging.getLogger("campaign-monitor.api")


class AppError(Exception):
    def __init__(
        self,
        status_code: int,
        code: str,
        message: str,
        fields: dict[str, str] | None = None,
    ) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.code = code
        self.message = message
        self.fields = fields or {}

    def to_payload(self) -> dict[str, Any]:
        detail: dict[str, Any] = {"code": self.code, "message": self.message}
        if self.fields:
            detail["fields"] = self.fields
        return {"detail": detail}


def _translate_validation_error(error: dict[str, Any]) -> str:
    kind = error.get("type", "")
    ctx = error.get("ctx") or {}
    if kind == "missing":
        return "Kolom ini wajib diisi."
    if kind in {"float_parsing", "int_parsing", "float_type", "int_type", "decimal_parsing"}:
        return "Nilai harus berupa angka."
    if kind == "greater_than_equal":
        limit = ctx.get("ge")
        return f"Nilai tidak boleh kurang dari {limit}."
    if kind == "greater_than":
        limit = ctx.get("gt")
        return f"Nilai harus lebih dari {limit}."
    if kind == "less_than_equal":
        limit = ctx.get("le")
        return f"Nilai tidak boleh lebih dari {limit}."
    if kind == "string_too_short":
        limit = ctx.get("min_length")
        return f"Teks minimal {limit} karakter."
    if kind == "string_too_long":
        limit = ctx.get("max_length")
        return f"Teks maksimal {limit} karakter."
    if kind == "too_short":
        limit = ctx.get("min_length")
        return f"Minimal pilih {limit} item."
    if kind in {"literal_error", "enum"}:
        return "Pilihan tidak valid."
    if kind == "value_error":
        msg = str(ctx.get("error", error.get("msg", "Nilai tidak valid.")))
        return msg.removeprefix("Value error, ")
    return "Nilai tidak valid."


def _field_name(location: tuple[Any, ...] | list[Any]) -> str:
    parts = [str(part) for part in location if part not in {"body", "query", "path", "header"}]
    return ".".join(parts) or "form"


def register_exception_handlers(app: FastAPI) -> None:
    @app.exception_handler(AppError)
    async def handle_app_error(_: Request, exc: AppError) -> JSONResponse:
        return JSONResponse(status_code=exc.status_code, content=exc.to_payload())

    @app.exception_handler(RequestValidationError)
    async def handle_validation_error(_: Request, exc: RequestValidationError) -> JSONResponse:
        fields: dict[str, str] = {}
        for error in exc.errors():
            name = _field_name(error.get("loc", ()))
            if name not in fields:
                fields[name] = _translate_validation_error(error)
        payload = AppError(
            422,
            "validation_error",
            "Data yang dikirim tidak valid. Periksa kembali isian Anda.",
            fields,
        )
        return JSONResponse(status_code=422, content=payload.to_payload())

    @app.exception_handler(StarletteHTTPException)
    async def handle_http_error(_: Request, exc: StarletteHTTPException) -> JSONResponse:
        detail = exc.detail
        if isinstance(detail, dict) and "message" in detail:
            content = {"detail": {"code": detail.get("code", "http_error"), "message": detail["message"]}}
        else:
            messages = {
                404: "Endpoint tidak ditemukan.",
                405: "Metode tidak diizinkan untuk endpoint ini.",
            }
            content = {
                "detail": {
                    "code": "http_error",
                    "message": messages.get(exc.status_code, str(detail)),
                }
            }
        return JSONResponse(status_code=exc.status_code, content=content, headers=getattr(exc, "headers", None))

    @app.exception_handler(Exception)
    async def handle_unexpected(_: Request, exc: Exception) -> JSONResponse:
        logger.exception("Unhandled error: %s", exc)
        content = AppError(
            500,
            "internal_error",
            "Terjadi kesalahan pada server. Silakan coba lagi beberapa saat.",
        ).to_payload()
        return JSONResponse(status_code=500, content=content)
