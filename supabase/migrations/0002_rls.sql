-- =============================================================================
-- AI Campaign Monitoring System - Row Level Security (jalur produksi Supabase)
-- Migration : 0002_rls.sql
-- Prasyarat : 0001_schema.sql
--
-- Matriks otorisasi (sama dengan API lokal di services/api):
--   users               : baca diri sendiri / admin; tulis hanya admin
--   campaigns           : baca semua pengguna login; tulis hanya admin
--   performance_records : baca semua pengguna login; tulis hanya marketing_staff
--   detection_results   : baca semua pengguna login; tulis (insert/delete) hanya
--                         marketing_staff; update hanya kolom tindak lanjut
--
-- Catatan: role PostgreSQL `authenticated` dipakai Supabase untuk pengguna yang
-- sudah login; `anon` tidak diberi akses. Layanan FastAPI yang memakai service
-- role key melewati RLS, sehingga aturan di API lokal tetap berlaku.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Helper role pengguna aplikasi
-- -----------------------------------------------------------------------------
create or replace function public.current_app_role()
returns text
language sql
stable
security definer
set search_path = public
as $$
    select u.role from public.users u where u.id = auth.uid()
$$;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
    select coalesce(public.current_app_role() = 'admin', false)
$$;

create or replace function public.is_staff()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
    select coalesce(public.current_app_role() = 'marketing_staff', false)
$$;

revoke all on function public.current_app_role() from public;
revoke all on function public.is_admin() from public;
revoke all on function public.is_staff() from public;
grant execute on function public.current_app_role() to authenticated;
grant execute on function public.is_admin() to authenticated;
grant execute on function public.is_staff() to authenticated;

-- -----------------------------------------------------------------------------
-- Hak akses tabel dasar
-- -----------------------------------------------------------------------------
revoke all on public.users, public.campaigns, public.performance_records, public.detection_results from anon;
grant select, insert, update, delete on public.users, public.campaigns, public.performance_records, public.detection_results to authenticated;

-- Marketing Staff hanya boleh memperbarui kolom tindak lanjut pada hasil deteksi.
revoke update on public.detection_results from authenticated;
grant update (follow_up_status, follow_up_note) on public.detection_results to authenticated;

-- -----------------------------------------------------------------------------
-- Aktifkan RLS
-- -----------------------------------------------------------------------------
alter table public.users enable row level security;
alter table public.campaigns enable row level security;
alter table public.performance_records enable row level security;
alter table public.detection_results enable row level security;

-- -----------------------------------------------------------------------------
-- users
-- -----------------------------------------------------------------------------
drop policy if exists users_select_self_or_admin on public.users;
create policy users_select_self_or_admin
    on public.users for select
    to authenticated
    using (id = auth.uid() or public.is_admin());

drop policy if exists users_insert_admin on public.users;
create policy users_insert_admin
    on public.users for insert
    to authenticated
    with check (public.is_admin());

drop policy if exists users_update_admin on public.users;
create policy users_update_admin
    on public.users for update
    to authenticated
    using (public.is_admin())
    with check (public.is_admin());

drop policy if exists users_delete_admin on public.users;
create policy users_delete_admin
    on public.users for delete
    to authenticated
    using (public.is_admin());

-- -----------------------------------------------------------------------------
-- campaigns
-- -----------------------------------------------------------------------------
drop policy if exists campaigns_select_authenticated on public.campaigns;
create policy campaigns_select_authenticated
    on public.campaigns for select
    to authenticated
    using (true);

drop policy if exists campaigns_insert_admin on public.campaigns;
create policy campaigns_insert_admin
    on public.campaigns for insert
    to authenticated
    with check (public.is_admin() and created_by = auth.uid());

drop policy if exists campaigns_update_admin on public.campaigns;
create policy campaigns_update_admin
    on public.campaigns for update
    to authenticated
    using (public.is_admin())
    with check (public.is_admin());

drop policy if exists campaigns_delete_admin on public.campaigns;
create policy campaigns_delete_admin
    on public.campaigns for delete
    to authenticated
    using (public.is_admin());

-- -----------------------------------------------------------------------------
-- performance_records
-- -----------------------------------------------------------------------------
drop policy if exists performance_select_authenticated on public.performance_records;
create policy performance_select_authenticated
    on public.performance_records for select
    to authenticated
    using (true);

drop policy if exists performance_insert_staff on public.performance_records;
create policy performance_insert_staff
    on public.performance_records for insert
    to authenticated
    with check (public.is_staff() and input_by = auth.uid());

drop policy if exists performance_update_staff on public.performance_records;
create policy performance_update_staff
    on public.performance_records for update
    to authenticated
    using (public.is_staff())
    with check (public.is_staff() and input_by = auth.uid());

drop policy if exists performance_delete_staff on public.performance_records;
create policy performance_delete_staff
    on public.performance_records for delete
    to authenticated
    using (public.is_staff());

-- -----------------------------------------------------------------------------
-- detection_results
-- -----------------------------------------------------------------------------
drop policy if exists detections_select_authenticated on public.detection_results;
create policy detections_select_authenticated
    on public.detection_results for select
    to authenticated
    using (true);

drop policy if exists detections_insert_staff on public.detection_results;
create policy detections_insert_staff
    on public.detection_results for insert
    to authenticated
    with check (public.is_staff() and analyzed_by = auth.uid());

drop policy if exists detections_update_followup_staff on public.detection_results;
create policy detections_update_followup_staff
    on public.detection_results for update
    to authenticated
    using (public.is_staff())
    with check (public.is_staff());

drop policy if exists detections_delete_staff on public.detection_results;
create policy detections_delete_staff
    on public.detection_results for delete
    to authenticated
    using (public.is_staff());
