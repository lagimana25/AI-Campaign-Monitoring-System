"""Skema input Pydantic untuk layanan API."""
from __future__ import annotations

from datetime import date
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

Role = Literal["admin", "marketing_staff"]
Channel = Literal["Google Ads", "Meta Ads", "YouTube Ads", "TikTok Ads", "Lainnya"]
CampaignStatus = Literal["active", "finished"]
FollowUpStatus = Literal["new", "reviewing", "done"]

CHANNELS: tuple[str, ...] = ("Google Ads", "Meta Ads", "YouTube Ads", "TikTok Ads", "Lainnya")
ROLES: tuple[str, ...] = ("admin", "marketing_staff")
FOLLOW_UP_STATUSES: tuple[str, ...] = ("new", "reviewing", "done")


class LoginRequest(BaseModel):
    model_config = ConfigDict(extra="ignore")

    email: str = Field(min_length=3, max_length=254)
    password: str = Field(min_length=1, max_length=200)

    @field_validator("email")
    @classmethod
    def normalize_email(cls, value: str) -> str:
        return value.strip().lower()


class RegisterRequest(BaseModel):
    """Pendaftaran mandiri: role selalu Marketing Staff, bukan dipilih pengguna."""

    model_config = ConfigDict(extra="ignore")

    full_name: str = Field(min_length=2, max_length=100)
    email: str = Field(min_length=5, max_length=254)
    password: str = Field(min_length=8, max_length=128)

    @field_validator("full_name")
    @classmethod
    def clean_full_name(cls, value: str) -> str:
        cleaned = value.strip()
        if len(cleaned) < 2:
            raise ValueError("Nama lengkap minimal 2 karakter.")
        return cleaned

    @field_validator("email")
    @classmethod
    def clean_email(cls, value: str) -> str:
        email = value.strip().lower()
        if "@" not in email or "." not in email.split("@")[-1] or " " in email:
            raise ValueError("Format email tidak valid.")
        return email


class UserCreate(BaseModel):
    model_config = ConfigDict(extra="ignore")

    full_name: str = Field(min_length=2, max_length=100)
    email: str = Field(min_length=5, max_length=254)
    password: str = Field(min_length=8, max_length=128)
    role: Role

    @field_validator("full_name", "email")
    @classmethod
    def strip_text(cls, value: str) -> str:
        return value.strip()

    @field_validator("email")
    @classmethod
    def lower_email(cls, value: str) -> str:
        email = value.lower()
        if "@" not in email or "." not in email.split("@")[-1] or " " in email:
            raise ValueError("Format email tidak valid.")
        return email


class UserUpdate(BaseModel):
    model_config = ConfigDict(extra="ignore")

    full_name: str | None = Field(default=None, min_length=2, max_length=100)
    role: Role | None = None
    password: str | None = Field(default=None, min_length=8, max_length=128)

    @field_validator("full_name")
    @classmethod
    def strip_name(cls, value: str | None) -> str | None:
        return value.strip() if value is not None else None


class CampaignBase(BaseModel):
    model_config = ConfigDict(extra="ignore", str_strip_whitespace=True)

    name: str = Field(min_length=3, max_length=120)
    client_name: str = Field(min_length=2, max_length=100)
    channel: Channel
    start_date: date
    end_date: date
    total_budget: float = Field(gt=0, le=1_000_000_000_000_000)
    status: CampaignStatus = "active"

    @model_validator(mode="after")
    def validate_dates(self) -> "CampaignBase":
        if self.end_date < self.start_date:
            raise ValueError("Tanggal selesai tidak boleh sebelum tanggal mulai.")
        return self


class CampaignCreate(CampaignBase):
    pass


class CampaignUpdate(BaseModel):
    model_config = ConfigDict(extra="ignore", str_strip_whitespace=True)

    name: str | None = Field(default=None, min_length=3, max_length=120)
    client_name: str | None = Field(default=None, min_length=2, max_length=100)
    channel: Channel | None = None
    start_date: date | None = None
    end_date: date | None = None
    total_budget: float | None = Field(default=None, gt=0, le=1_000_000_000_000_000)
    status: CampaignStatus | None = None


class PerformanceCreate(BaseModel):
    model_config = ConfigDict(extra="ignore")

    campaign_id: str = Field(min_length=1, max_length=64)
    date: date
    cost: float = Field(ge=0, le=1_000_000_000_000_000)
    impressions: int = Field(ge=0, le=1_000_000_000_000)
    clicks: int = Field(ge=0, le=1_000_000_000_000)
    conversions: int = Field(ge=0, le=1_000_000_000_000)
    overwrite: bool = False

    @model_validator(mode="after")
    def validate_clicks(self) -> "PerformanceCreate":
        if self.clicks > self.impressions:
            raise ValueError("Jumlah klik tidak boleh melebihi impresi.")
        return self


class FollowUpUpdate(BaseModel):
    model_config = ConfigDict(extra="ignore")

    follow_up_status: FollowUpStatus
    follow_up_note: str | None = Field(default=None, max_length=1000)


class AnalysisRunRequest(BaseModel):
    model_config = ConfigDict(extra="ignore")

    campaign_ids: list[str] = Field(default_factory=list, max_length=200)
    all_campaigns: bool = False
    date_from: date | None = None
    date_to: date | None = None

    @field_validator("campaign_ids")
    @classmethod
    def clean_ids(cls, values: list[str]) -> list[str]:
        seen: set[str] = set()
        result: list[str] = []
        for value in values:
            cleaned = value.strip()
            if cleaned and cleaned not in seen:
                seen.add(cleaned)
                result.append(cleaned)
        return result

    @model_validator(mode="after")
    def validate_request(self) -> "AnalysisRunRequest":
        if not self.all_campaigns and not self.campaign_ids:
            raise ValueError("Pilih minimal satu kampanye untuk dianalisis.")
        if self.date_from and self.date_to and self.date_to < self.date_from:
            raise ValueError("Tanggal akhir rentang tidak boleh sebelum tanggal awal.")
        return self
