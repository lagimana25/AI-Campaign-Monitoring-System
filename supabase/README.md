# Jalur Produksi Supabase (PostgreSQL + RLS)

Folder ini berisi artefak skema untuk jalur produksi sesuai PRD: **React + Supabase/PostgreSQL + FastAPI AI**.

> **Status:** migration di folder ini **belum dijalankan** terhadap proyek Supabase sungguhan karena lingkungan pengembangan tidak memiliki Supabase CLI, Docker, maupun kredensial proyek. Runtime yang dipakai untuk demo dan seluruh pengujian adalah **SQLite lokal** (`data/app.db`, skema di `services/api/api_service/schema_sqlite.sql`). Migration ini menjadi acuan bila sistem dipindahkan ke Supabase.

## Isi Folder

| Berkas | Fungsi |
|---|---|
| `migrations/0001_schema.sql` | Tabel `users`, `campaigns`, `performance_records`, `detection_results`; constraint integritas; indeks; trigger `updated_at`. |
| `migrations/0002_rls.sql` | Helper role (`current_app_role`, `is_admin`, `is_staff`), hak akses tabel, dan kebijakan Row Level Security per role. |

## Pemetaan Tipe SQLite ke PostgreSQL

| SQLite (runtime lokal) | PostgreSQL (Supabase) | Catatan |
|---|---|---|
| `TEXT` id | `uuid` | Default `gen_random_uuid()`; API lokal memakai UUID string. |
| `TEXT` tanggal/waktu | `date` / `timestamptz` | Tanggal laporan tetap `date`. |
| `REAL` uang | `numeric(16,2)` | Rupiah tanpa pecahan. |
| `INTEGER` `is_anomaly` (0/1) | `boolean` | Query SQL API lokal perlu menyesuaikan bila memakai PostgreSQL. |
| `COLLATE NOCASE` unik | unique index pada `lower(...)` | Nama kampanye per klien dan email tidak membedakan huruf besar/kecil. |
| `users.password_hash` | opsional (`NULL` bila Supabase Auth) | Pada runtime lokal hash PBKDF2-HMAC-SHA256 wajib diisi. |

## Matriks Otorisasi (RLS)

| Tabel | Select | Insert | Update | Delete |
|---|---|---|---|---|
| `users` | diri sendiri atau `admin` | `admin` | `admin` | `admin` |
| `campaigns` | semua pengguna login | `admin` | `admin` | `admin` |
| `performance_records` | semua pengguna login | `marketing_staff` | `marketing_staff` | `marketing_staff` |
| `detection_results` | semua pengguna login | `marketing_staff` | `marketing_staff` (hanya kolom `follow_up_status`, `follow_up_note`) | `marketing_staff` |

Matriks ini sama dengan otorisasi API lokal (`services/api/api_service/security.py` dan router terkait): Admin mengelola kampanye/pengguna dan melihat laporan; Marketing Staff menginput performa, menjalankan analisis, dan memperbarui tindak lanjut.

## Cara Menerapkan (di proyek Supabase baru)

```bash
supabase link --project-ref <project-ref>
supabase db push
```

Alternatif tanpa CLI: jalankan isi `0001_schema.sql` lalu `0002_rls.sql` di SQL Editor Supabase secara berurutan.

Setelah skema terpasang:

1. Samakan `users.id` dengan `auth.users.id` (mis. lewat trigger pada `auth.users` atau Admin API Supabase) dan isi kolom `role`.
   - Catatan pendaftaran mandiri: fitur `POST /api/auth/register` (role selalu `marketing_staff`, auto-login, hash PBKDF2 di API lokal) **belum diimplementasikan** pada jalur Supabase Auth; bila jalur ini diaktifkan, sign-up Supabase perlu trigger yang memetakan pengguna baru ke `role = 'marketing_staff'` dan tidak pernah `admin`.
2. Pindahkan data dummy dari `data/simulated/*.csv` bila diperlukan (belum disediakan berkas seed SQL karena password hash dibuat oleh aplikasi, bukan literal SQL).
3. Arahkan frontend/API ke proyek Supabase dan pastikan layanan AI tetap berjalan terpisah di port `8001`.
