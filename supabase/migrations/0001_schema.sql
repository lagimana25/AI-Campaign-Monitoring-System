-- =============================================================================
-- AI Campaign Monitoring System - skema PostgreSQL/Supabase (jalur produksi)
-- Migration : 0001_schema.sql
-- Padanan   : services/api/api_service/schema_sqlite.sql (runtime lokal SQLite)
--
-- Catatan:
--   * Runtime lokal/demo memakai SQLite (data/app.db). Migration ini disiapkan
--     untuk jalur produksi React + Supabase/PostgreSQL + FastAPI AI sesuai PRD.
--   * Semua nominal uang dalam Rupiah.
--   * Kebijakan RLS ada di 0002_rls.sql.
-- =============================================================================

create extension if not exists pgcrypto;

-- -----------------------------------------------------------------------------
-- Trigger updated_at
-- -----------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
    new.updated_at = now();
    return new;
end;
$$;

-- -----------------------------------------------------------------------------
-- users
--   Di Supabase, kolom id dapat disamakan dengan auth.users.id sehingga
--   auth.uid() menunjuk langsung ke baris pengguna aplikasi.
--   password_hash hanya dipakai bila autentikasi dikelola aplikasi (runtime
--   lokal). Pada jalur Supabase Auth kolom ini boleh NULL.
-- -----------------------------------------------------------------------------
create table if not exists public.users (
    id uuid primary key default gen_random_uuid(),
    full_name text not null check (char_length(btrim(full_name)) between 2 and 120),
    email text not null check (position('@' in email) > 1),
    password_hash text,
    role text not null check (role in ('admin', 'marketing_staff')),
    created_at timestamptz not null default now()
);

comment on table public.users is 'Pengguna aplikasi dengan role admin atau marketing_staff.';

create unique index if not exists uq_users_email_lower
    on public.users (lower(email));

-- -----------------------------------------------------------------------------
-- campaigns
-- -----------------------------------------------------------------------------
create table if not exists public.campaigns (
    id uuid primary key default gen_random_uuid(),
    name text not null check (char_length(btrim(name)) between 1 and 150),
    client_name text not null check (char_length(btrim(client_name)) between 1 and 150),
    channel text not null check (channel in ('Google Ads', 'Meta Ads', 'YouTube Ads', 'TikTok Ads', 'Lainnya')),
    start_date date not null,
    end_date date not null,
    total_budget numeric(16, 2) not null check (total_budget > 0),
    status text not null check (status in ('active', 'finished')),
    created_by uuid not null references public.users (id),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    constraint chk_campaign_dates check (end_date >= start_date)
);

comment on table public.campaigns is 'Kampanye iklan yang dipantau. Nama unik per klien (case-insensitive).';

-- Nama kampanye unik untuk setiap klien tanpa membedakan huruf besar/kecil.
create unique index if not exists uq_campaign_name_per_client_lower
    on public.campaigns (lower(name), lower(client_name));

drop trigger if exists trg_campaigns_updated_at on public.campaigns;
create trigger trg_campaigns_updated_at
    before update on public.campaigns
    for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- performance_records
--   Satu baris mewakili performa satu kampanye pada satu tanggal.
--   Metrik turunan (ctr, cpc, cpa, cvr) dihitung di aplikasi/laporan.
-- -----------------------------------------------------------------------------
create table if not exists public.performance_records (
    id uuid primary key default gen_random_uuid(),
    campaign_id uuid not null references public.campaigns (id) on delete cascade,
    record_date date not null,
    cost numeric(16, 2) not null check (cost >= 0),
    impressions bigint not null check (impressions >= 0),
    clicks bigint not null check (clicks >= 0),
    conversions integer not null check (conversions >= 0),
    input_by uuid not null references public.users (id),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    constraint uq_campaign_date unique (campaign_id, record_date),
    constraint chk_clicks_le_impressions check (clicks <= impressions)
);

comment on table public.performance_records is 'Data performa harian per kampanye (input manual atau impor CSV).';

drop trigger if exists trg_performance_records_updated_at on public.performance_records;
create trigger trg_performance_records_updated_at
    before update on public.performance_records
    for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- detection_results
--   Satu baris per record performa: hasil analisis Isolation Forest terbaru.
--   Analisis ulang pada suatu rentang mengganti baris hasil untuk record di
--   rentang tersebut.
--   Aturan "tindak lanjut hanya untuk anomali" ditegakkan di API
--   (kode error not_anomaly) dan dapat ditambah trigger bila diperlukan.
-- -----------------------------------------------------------------------------
create table if not exists public.detection_results (
    id uuid primary key default gen_random_uuid(),
    campaign_id uuid not null references public.campaigns (id) on delete cascade,
    record_id uuid not null unique references public.performance_records (id) on delete cascade,
    is_anomaly boolean not null,
    anomaly_score double precision not null,
    severity text not null check (severity in ('low', 'medium', 'high')),
    reason text not null,
    recommendation text not null,
    follow_up_status text not null default 'new' check (follow_up_status in ('new', 'reviewing', 'done')),
    follow_up_note text check (follow_up_note is null or char_length(follow_up_note) <= 1000),
    analyzed_by uuid not null references public.users (id),
    analyzed_at timestamptz not null default now()
);

comment on table public.detection_results is 'Hasil deteksi anomali Isolation Forest beserta alasan, saran, dan tindak lanjut.';

-- -----------------------------------------------------------------------------
-- Indeks
-- -----------------------------------------------------------------------------
create index if not exists idx_campaigns_channel on public.campaigns (channel);
create index if not exists idx_campaigns_status on public.campaigns (status);
create index if not exists idx_perf_campaign_date on public.performance_records (campaign_id, record_date desc);
create index if not exists idx_perf_date on public.performance_records (record_date);
create index if not exists idx_detection_campaign on public.detection_results (campaign_id);
create index if not exists idx_detection_record on public.detection_results (record_id);
create index if not exists idx_detection_anomaly on public.detection_results (is_anomaly, severity, follow_up_status);
