# Arsitektur Sistem — AI Campaign Monitoring System

Dokumen ini menjelaskan komponen, kontrak, data, model AI, dan keputusan desain sistem. Untuk diagram alur lihat [`SYSTEM_FLOW.md`](SYSTEM_FLOW.md); untuk bukti pengujian lihat [`TESTING.md`](TESTING.md); untuk keterlacakan PRD lihat [`PRD_TRACEABILITY.md`](PRD_TRACEABILITY.md).

## 1. Prinsip & Gambaran Besar

- **Tiga layanan terpisah**: frontend React, API lokal FastAPI (BFF), dan layanan AI FastAPI. Frontend **tidak pernah** memanggil layanan AI secara langsung.
- **Otorisasi di API adalah sumber kebenaran**; frontend hanya menyesuaikan menu/tombol/route guard demi UX.
- **Kontrak error konsisten** di seluruh API: `{"detail": {"code", "message", "fields"?}}` dalam bahasa Indonesia.
- **Tahan kegagalan AI**: analisis bersifat all-or-nothing — hasil tidak ditulis ke database sebelum semua panggilan AI sukses; kegagalan mengembalikan `503 ai_unavailable` dan fitur lain tetap berjalan.
- **Dua jalur penerapan**:
  - **Runtime lokal (default, teruji)**: React + FastAPI API + SQLite + FastAPI AI.
  - **Jalur produksi (artefak, belum dieksekusi)**: React + Supabase Auth/PostgREST/RLS (PostgreSQL) + FastAPI AI. Skema & RLS ada di `supabase/`.

## 2. Komponen & Port

| Komponen | Teknologi | Port / Lokasi | Tanggung jawab |
|---|---|---|---|
| Web | React 19, TypeScript 7, Vite 8, Tailwind CSS v4, TanStack Query v5, React Router v7, Recharts 3 | `:5173` (`apps/web`) | UI, route guard, cache data, grafik, ekspor CSV via `fetch` + blob |
| API lokal (BFF) | Python 3.13 (min 3.10), FastAPI, Uvicorn, Pydantic v2, PyJWT, SQLite | `:8000` (`services/api`) | Autentikasi JWT, otorisasi role, CRUD, validasi, impor CSV, orkestrasi analisis, laporan & ekspor, agregasi dashboard |
| Layanan AI | Python, FastAPI, scikit-learn `IsolationForest` + `StandardScaler`, numpy | `:8001` (`services/ai`) | `GET /health`, `POST /analyze` — deteksi anomali per kampanye |
| Database | SQLite | `data/app.db` | Tabel `users`, `campaigns`, `performance_records`, `detection_results` |
| Artefak produksi | PostgreSQL + RLS | `supabase/migrations/` | Skema, constraint, indeks, trigger, kebijakan RLS (belum diterapkan) |

```mermaid
flowchart LR
    U[Browser<br/>React 19 + Vite :5173] -->|"/api/* (proxy Vite)"| API[FastAPI API lokal :8000<br/>BFF • JWT • otorisasi role]
    API -->|SQL| DB[(SQLite<br/>data/app.db)]
    API -->|"POST /analyze (httpx, timeout 20 dtk)"| AI[FastAPI Layanan AI :8001<br/>IsolationForest + StandardScaler]
    API -.->|"baca reports/model_evaluation.json"| EVAL[[Evaluasi model]]
    API -.->|"jalur produksi (artefak)"| SB[(Supabase PostgreSQL + RLS)]
```

- `scripts/dev.mjs` menjalankan ketiga layanan sekaligus, mengatur `AI_SERVICE_URL` dan `VITE_PROXY_TARGET` sesuai port, dan menghentikan semuanya bila salah satu mati.
- Proxy Vite: `/api` → `http://127.0.0.1:8000` (dapat diubah lewat `VITE_PROXY_TARGET`). `VITE_API_BASE_URL` kosong = same-origin via proxy; dapat diisi base URL absolut untuk deployment terpisah.
- CORS API diatur lewat `CORS_ORIGINS` (default `http://localhost:5173,http://127.0.0.1:5173`).
- Artefak deployment online: `Dockerfile.api` (menjalankan `scripts/start_api.py`, seed demo otomatis saat database kosong, volume persisten `/data`), `Dockerfile.ai`, dan panduan [`DEPLOYMENT.md`](DEPLOYMENT.md). Frontend Vercel memerlukan `VITE_API_BASE_URL` berisi origin publik API dan domain Vercel di `CORS_ORIGINS`.

## 3. Frontend (`apps/web`)

### 3.1 Routing & Kontrol Akses

Router: `BrowserRouter` + `Routes`. Semua halaman (kecuali `/login`) berada di bawah `RequireAuth` → `AppShell`.

| Path | Halaman | Role | Isi utama |
|---|---|---|---|
| `/login` | `LoginPage` | publik | Form masuk email + kata sandi, mode "Daftar sebagai Marketing Staff" (nama lengkap, email, kata sandi + konfirmasi; tanpa pilihan role, info "Role akun baru: Marketing Staff"), validasi, tombol isi akun demo (hanya mode masuk) |
| `/` | `DashboardPage` | semua (konten per role) | Filter periode/kanal, grafik tren biaya & konversi, tabel status kampanye. **Admin**: kartu Kampanye Aktif, Total Biaya, Anomali Aktif, Pengguna Terdaftar; panel "Peringatan Terbuka" (read-only), "Aktivitas Analisis Tim", "Tim & Kewenangan Role"; CTA Laporan Keseluruhan & Kelola Pengguna. **Marketing Staff**: kartu Total Biaya, Total Konversi, Anomali Aktif, Siap Dianalisis; "Rekomendasi AI Terbaru" + saran; "Kesiapan Analisis AI"; CTA Input Performa & Analisis AI. |
| `/kampanye` | `CampaignsPage` | semua (mutasi Admin) | Tabel kampanye, pencarian, filter kanal & status; tombol Tambah/Ubah/Hapus hanya Admin (Staff read-only) |
| `/kampanye/:campaignId` | `CampaignDetailPage` | semua | Metrik total, grafik tren + penanda anomali (`ReferenceDot`), riwayat deteksi; Admin: tombol Edit Kampanye & Laporan (kartu anomali read-only + badge "Hanya lihat", catatan grafik menjelaskan analisis dijalankan Marketing Staff); Staff: CTA Input Performa/Analisis AI, editor tindak lanjut (`#status-<id>`, `#note-<id>`) + dukungan deep link `?anomali=<detectionId>` dengan highlight |
| `/input-performa` | `PerformanceInputPage` | `marketing_staff` | Tab "Input Manual" (form + validasi + konfirmasi timpa duplikat + metrik turunan) dan "Impor CSV" (unduh contoh CSV, unggah, pratinjau valid/tidak valid, konfirmasi timpa, commit); `?kampanye=<id>`, `?tab=csv` |
| `/analisis` | `AnalysisPage` | `marketing_staff` | Pilih kampanye (atau semua), rentang tanggal, jalankan analisis, hasil per kampanye (skor, severity, alasan, saran), status "Data Belum Cukup", kartu kegagalan AI + tombol "Coba lagi"; `?kampanye=<id>` |
| `/laporan` | `ReportsPage` | semua (tab tergantung role) | Admin: judul "Laporan", tab "Ringkasan Keseluruhan" & "Laporan per Kampanye"; Staff: judul "Laporan per Kampanye", hanya tab tersebut. URL `?tab=overview|kampanye&kampanye=<id>` |
| `/pengguna` | `UsersPage` | `admin` | Tabel pengguna, tambah pengguna, ubah nama/role/password, larangan menurunkan role sendiri; deskripsi & hint role menjelaskan batas kewenangan Admin vs Marketing Staff dan bahwa pengguna umum dapat mendaftar sendiri sebagai Marketing Staff |
| `/akses-ditolak` | `AccessDeniedPage` | semua | Ditampilkan `RoleRoute`/guard saat role tidak berhak; pesan kontekstual per role + tautan lanjutan |
| `*` | `NotFoundPage` | semua | Halaman tidak ditemukan |

- `RoleRoute allow={[...]}` di `src/auth/guards.tsx` mengarahkan pengguna tanpa hak ke `/akses-ditolak`. Halaman penolakan menjelaskan batas kewenangan sesuai role aktif: Admin yang membuka fitur operasional staff mendapat penjelasan + tautan "Laporan Keseluruhan"; Marketing Staff yang membuka fitur administrasi Admin mendapat penjelasan + tautan "Buka Analisis AI".
- `AppShell` memisahkan navigasi per role: **Ruang Admin** — Pemantauan Sistem (Dashboard, Kampanye, Laporan) dan Administrasi (Kelola Pengguna); **Ruang Marketing** — Pemantauan (Dashboard, Kampanye), Operasional Harian (Input Performa, Analisis AI), dan Laporan (Laporan). Header menampilkan breadcrumb ruang kerja, chip role (`Admin`/`Marketing`), dan badge Data Dummy; teks logo disembunyikan di bawah breakpoint `sm` agar header mobile 390px tidak overflow.
- `DashboardPage` merender ringkasan berbeda untuk Admin (monitoring sistem, aktivitas analisis tim, pengguna) dan Marketing Staff (performa, kesiapan analisis, rekomendasi AI). `CampaignDetailPage`/`AnomalyCard` role-aware: Admin hanya melihat hasil analisis dan tindak lanjut (badge "Hanya lihat"), Marketing Staff mendapat editor tindak lanjut. `ReportsPage` berjudul "Laporan" untuk Admin dan "Laporan per Kampanye" untuk Staff.
- Sesi: token JWT disimpan di `localStorage` (`campaign-monitor-token`) dan cache user (`campaign-monitor-user`). Respons 401 memicu event `campaign-monitor:unauthorized` → token dihapus, pengguna diarahkan ke `/login` dengan pesan "Sesi Anda telah berakhir".
- Pendaftaran mandiri: `LoginPage` beralih ke mode daftar (tanpa pilihan role; validasi klien nama ≥ 2 karakter, format email, sandi ≥ 8 karakter, konfirmasi sandi) lalu memanggil `AuthProvider.register()` → `api.register()` ke `POST /api/auth/register`. Respons 201 berisi token + user; token & user langsung disimpan (auto-login) dan pengguna diarahkan ke Dashboard Marketing. Error server (mis. `409 email_taken`) ditampilkan pada `InlineAlert`.
- `AuthProvider` menyediakan `syncUser(user)` agar nama pengguna di shell ikut segar saat Admin mengubah akunnya sendiri.

### 3.2 Manajemen Data (React Query)

- Query key terpusat di `src/lib/api.ts`; invalidasi setelah mutasi (`campaigns`, `dashboard`, `users`, `reports`, `meta`).
- Laporan per kampanye memakai `staleTime: 15_000` dan `placeholderData` kondisional (hanya untuk kampanye yang sama) agar perpindahan filter tidak menampilkan data kampanye lain. Konsekuensi: reset filter ke data yang baru diambil < 15 detik tidak memicu request jaringan.
- Semua state halaman mencakup loading (skeleton), kosong, error (dengan aksi coba lagi), dan sukses; kegagalan validasi ditampilkan per field (`.field-error`).
- `ApiError` membawa `status`, `code`, `fields`, `message`; `errorMessage()` dipakai untuk toast/alert.

### 3.3 Halaman Laporan

- `ReportsPage` mengatur tab role-aware dengan `role="tablist"`, roving `tabIndex`, navigasi keyboard (`ArrowLeft/ArrowRight/Home/End`), `aria-selected`, `aria-label` label penuh, serta label pendek di layar sempit (`shortLabel`: "Keseluruhan", "Per Kampanye") untuk mencegah overflow horizontal pada 320–390px.
- Tab **Ringkasan Keseluruhan** (`OverviewReportTab`, Admin): filter periode (`from`, `to`), kanal, klien; tombol "30 Hari Terakhir"; kartu ringkasan (total kampanye, normal, anomali, belum dianalisis, belum cukup data, total biaya, konversi, anomali periode, anomali terbuka); rekap per kanal; rincian per kampanye dengan tombol "Laporan Kampanye" (pindah tab + set `kampanye`); Ekspor CSV mengikuti filter aktif.
- Tab **Laporan per Kampanye** (`CampaignReportTab`, semua role): pilih kampanye (`#rep-campaign`), filter tanggal (`#rep-from`, `#rep-to`), ringkasan metrik, grafik tren, daftar kartu anomali (alasan, saran, status & catatan tindak lanjut; aksi `Lihat` ke detail kampanye dengan deep link anomali, atau `Tindak Lanjut` ke `/input-performa?kampanye=...` untuk Staff), toggle "Tampilkan Data Harian" (tabel seri harian dengan status deteksi) + Ekspor CSV.
- Ekspor CSV diunduh via `downloadFile()`: `fetch` dengan header `Authorization: Bearer`, membaca blob + `Content-Disposition`, membuat anchor unduhan; nama file diambil dari server. Isi CSV ber-BOM UTF-8 (`\ufeff`) agar rapi di Excel.

### 3.4 Sistem Visual & Aksesibilitas

- Tailwind CSS v4 (`@tailwindcss/vite`), token desain di `apps/web/src/index.css` (`@theme`): kanvas abu terang (`#f5f6f8`), permukaan putih, ink deep navy (`#111827`), aksen AI ungu (`#7257e8`, hover `#5b42d0`, latar `#f2efff`), serta warna semantik status (`success`, `danger`, `warn`, `info`, `neutral`). Font: Inter Variable (UI) dan JetBrains Mono Variable (angka/metrik) via `@fontsource-variable`.
- Gaya app surface: kartu putih hairline di atas kanvas abu terang, bayangan hanya pada overlay/pop, radius kartu 14px dan kontrol 10px; sidebar navy gelap tetap (fixed 264px) dengan pill navigasi aksen ungu, header 64px `bg-white/85 backdrop-blur`, serta label "Data Dummy" di sidebar, header, dan login.
- Micro-interactions: `page-enter`, `overlay-enter`, `dialog-enter`, `toast-enter`, `drawer-enter` dihormati dengan `prefers-reduced-motion`; `Modal` dirender via portal ke `document.body` agar overlay selalu menutup viewport penuh.
- Kelas komponen mentah: `.card`, `.btn`, `.btn-primary`, `.btn-secondary`, `.btn-ghost`, `.btn-danger`, `.badge-*`, `.input`, `.select`, `.label`, `.field-error`, `.checkbox`, `.table-scroll`, `table.data`, `.num-cell`, `.skeleton`, `.stat-value`.
- Modifier important Tailwind v4 memakai sufiks (mis. `min-h-[42px]!`).
- Dialog (`Modal`, `ConfirmDialog`) memakai `role="dialog"`, `aria-modal`, fokus awal, penutupan Esc, dan scroll lock; drawer navigasi mobile serupa.
- Ikon dekoratif `lucide-react` diberi `aria-hidden="true"`; kontrol form memiliki `<label>`; tombol ikon memiliki `aria-label`.
- Responsif terverifikasi di 1440px dan 390/360/320px tanpa overflow horizontal (tabel lebar memakai `.table-scroll`).

## 4. API Lokal (`services/api`)

### 4.1 Pipeline Request

1. CORS → routing `/api/*` → dependency `get_db` (koneksi SQLite per request, `PRAGMA foreign_keys=ON`, `row_factory=Row`).
2. Autentikasi: `Authorization: Bearer <JWT HS256>` (klaim `sub`, `email`, `role`, `iat`, `exp`; masa berlaku `ACCESS_TOKEN_EXPIRE_MINUTES` default 480 menit). `get_current_user` memverifikasi tanda tangan + memuat ulang user dari DB sehingga akun yang dihapus langsung kehilangan akses.
3. Otorisasi: `require_admin` / `require_staff` → `403 forbidden` bila role tidak cocok.
4. Validasi Pydantic ( pesan diterjemahkan ke bahasa Indonesia; error → `422 validation_error` dengan `fields`).
5. Handler error global: `AppError` → payload `{"detail": {...}}`; `HTTPException` → kode `http_error`; exception tak terduga → `500 internal_error` tanpa membocorkan detail.
6. Respons JSON (UTF-8) atau CSV (`text/csv; charset=utf-8` dengan BOM + `Content-Disposition: attachment`).

Dokumentasi interaktif: `GET /api/docs` (Swagger UI), `GET /api/openapi.json`.

### 4.2 Daftar Endpoint

Kolom **Role**: `Publik` = tanpa token; `Auth` = semua pengguna login; `Admin` = `admin`; `Staff` = `marketing_staff`.

#### Auth & Pengguna

| Method | Path | Role | Keterangan |
|---|---|---|---|
| POST | `/api/auth/login` | Publik | Body `{email, password}` → `{access_token, token_type: "bearer", expires_in, user}`. Gagal → `401 invalid_credentials` "Email atau kata sandi salah…". Email case-insensitive. |
| POST | `/api/auth/register` | Publik | Pendaftaran mandiri. Body `{full_name, email, password}` → `201 {message, access_token, token_type: "bearer", expires_in, user}` (auto-login). Validasi berbahasa Indonesia: `full_name` di-trim minimal 2 karakter (maks 100), email di-trim/lowercase + format valid, password 8–128 karakter. Email duplikat (case-insensitive) → `409 email_taken` dengan `fields.email`. Field `role` diabaikan; akun selalu `marketing_staff` (`SELF_REGISTER_ROLE`), hash PBKDF2. |
| GET | `/api/auth/me` | Auth | `{user}` dari token aktif. |
| POST | `/api/auth/logout` | Auth | `{message}`; token stateless, klien menghapus token lokal. |
| GET | `/api/users` | Admin | `{users: [...]}` tanpa hash password. |
| POST | `/api/users` | Admin | Body `{full_name, email, password (min 8), role}` → 201 `{message, user}`; email duplikat → `409 email_taken`. |
| PATCH | `/api/users/{user_id}` | Admin | Body sebagian `{full_name?, role?, password?}`; Admin tidak dapat menurunkan role akunnya sendiri (`400 cannot_demote_self`); tanpa field → `422 empty_update`. |

#### Kampanye

| Method | Path | Role | Keterangan |
|---|---|---|---|
| GET | `/api/campaigns` | Auth | Query `search`, `channel`, `status` (`active`/`finished`). `{campaigns, total}`; tiap item membawa statistik (`data_days`, `detection_count`, `anomaly_count`, `open_anomaly_count`, `monitoring_status`, `last_analyzed_at`). |
| GET | `/api/campaigns/{campaign_id}` | Auth | Detail kampanye + total metrik + seri harian (dengan `detection` terbaru) + daftar anomali. 404 → `campaign_not_found`. |
| POST | `/api/campaigns` | Admin | Body `{name, client_name, channel, start_date, end_date, total_budget, status?}` → 201. Nama unik per klien (case-insensitive) → `409 campaign_exists`; `end_date < start_date` ditolak validasi. |
| PATCH | `/api/campaigns/{campaign_id}` | Admin | Ubah sebagian; tanggal dicek terhadap nilai lama; tanpa field → `422 empty_update`; nama/klien bentrok → `409 campaign_exists`. |
| DELETE | `/api/campaigns/{campaign_id}` | Admin | Hapus kampanye; cascade ke `performance_records` dan `detection_results`. `{message, deleted_id}`. |

#### Performa & CSV

| Method | Path | Role | Keterangan |
|---|---|---|---|
| POST | `/api/performance` | Staff | Input manual `{campaign_id, date, cost, impressions, clicks, conversions, overwrite?}` → 201 `{message, overwritten, record}`. Validasi: angka ≥ 0, `clicks <= impressions`, tanggal valid. Duplikat `(campaign_id, date)` tanpa `overwrite` → `409 duplicate_record`; dengan `overwrite: true` baris ditimpa dan deteksi lama baris tsb dihapus. `record` memuat metrik turunan `ctr`, `cpc`, `cpa`, `cvr`. |
| GET | `/api/campaigns/{campaign_id}/performance` | Auth | Query `date_from`, `date_to`, `limit` (0–5000). Riwayat performa + metrik turunan. |
| POST | `/api/performance/import/preview` | Staff | `multipart/form-data`: `file` (CSV) + `overwrite` (`true`/`false`). Tidak menulis DB. Respons `{message, summary: {total_rows, valid_rows, invalid_rows, will_overwrite, overwrite_enabled}, rows: [{row_number, campaign_id, campaign_name, date, cost, impressions, clicks, conversions, valid, errors[], will_overwrite}]}`. |
| POST | `/api/performance/import/commit` | Staff | `multipart/form-data` sama. Menyimpan hanya baris valid dalam satu transaksi; baris tidak valid dilewati dan dilaporkan. Baris duplikat terhadap DB tanpa `overwrite` ditandai tidak valid (bila tidak ada baris valid tersisa → `422 no_valid_rows`); dengan `overwrite=true` baris ditimpa dan deteksi lama dihapus. Respons `{message, summary: {..., inserted, overwritten, saved, skipped_invalid}, invalid_rows[]}`. |
| GET | `/api/performance/sample-csv?campaign_id=...` | Staff | Mengunduh contoh CSV berisi 4 baris valid + 2 baris tidak valid untuk kampanye terpilih (kolom `campaign_id,date,cost,impressions,clicks,conversions`). Khusus Marketing Staff; Admin → `403 forbidden`. |

Format CSV yang diterima: header wajib `campaign_id, date, cost, impressions, clicks, conversions` (urutan bebas, case-insensitive, spasi di-trim, header duplikat ditolak). File kosong/tanpa baris data → `422 empty_csv`; header kurang/duplikat → `422 invalid_csv_header`; bukan UTF-8 → `422 invalid_encoding`; file > 2 MB (`MAX_CSV_BYTES`) → `413 file_too_large`; baris data > 5000 (`MAX_CSV_ROWS`) → `413 too_many_rows`; commit tanpa baris valid → `422 no_valid_rows`. CSV boleh berisi BOM UTF-8. Duplikat di dalam file yang sama ditandai tidak valid pada baris kemunculan berikutnya, dan duplikat terhadap DB tanpa `overwrite` juga ditandai tidak valid pada pratinjau/commit. (Pengujian API: `test_duplicate_record_requires_confirmation_then_overwrites` untuk input manual, `test_import_overwrite_invalidates_old_detection` untuk CSV.)

#### Analisis AI

| Method | Path | Role | Keterangan |
|---|---|---|---|
| POST | `/api/analysis/run` | Staff | Body `{campaign_ids?: string[], all_campaigns?: bool, date_from?, date_to?}`. Minimal satu kampanye dipilih (`422 validation_error`/`no_campaigns`); `date_to < date_from` → `422 invalid_date_range`. Menjalankan analisis per kampanye; mengembalikan ringkasan agregat (`totals`) dan hasil per kampanye (status `analyzed`/`insufficient_data`, `summary`, `results`, `analyzed_at`). Lihat §4.3. |

#### Deteksi & Tindak Lanjut

| Method | Path | Role | Keterangan |
|---|---|---|---|
| GET | `/api/detections` | Auth | Query `campaign_id`, `severity` (`low`/`medium`/`high`), `follow_up_status` (`new`/`reviewing`/`done`), `date_from`, `date_to`, `only_anomalies` (default true), `limit` (default 200, maks 1000). |
| PATCH | `/api/detections/{detection_id}/follow-up` | Staff | Body `{follow_up_status, follow_up_note?}` (catatan maks 1000 karakter). Hanya untuk baris anomali (`400 not_anomaly`); 404 → `detection_not_found`. Mengembalikan `{message, detection}`. |

#### Dashboard, Laporan & Meta

| Method | Path | Role | Keterangan |
|---|---|---|---|
| GET | `/api/dashboard` | Auth | Query `from`, `to` (alias), `channel`. Respons: `period` (default 30 hari terakhir **dari tanggal data terbaru**, `days`), `available_period`, `filters`, `summary` (`active_campaigns`, `total_cost`, `total_conversions`, `active_anomalies`, `total_clicks`, `total_impressions`, `data_rows`, `cost_change_pct`, `conversions_change_pct`, `previous_period`), `trend` (harian), `campaigns` (dengan kolom periode), `alerts` (peringatan terbaru urut keparahan). |
| GET | `/api/reports/overview` | Admin | Query `from`, `to`, `channel`, `client`. `period`, `filters`, `summary` (`total_campaigns`, `normal_campaigns`, `anomaly_campaigns`, `not_analyzed_campaigns`, `insufficient_campaigns`, `total_cost`, `total_conversions`, `total_anomalies`, `open_anomalies`), `by_channel`, `period_series`, `campaigns` (10 baris rekap). |
| GET | `/api/reports/overview/export` | Admin | CSV laporan keseluruhan sesuai filter; nama file `laporan-keseluruhan-<from>-<to>.csv`. |
| GET | `/api/reports/campaign/{campaign_id}` | Auth | Query `from`, `to`. Ringkasan kampanye & periode, metrik total, seri harian (metrik turunan + `detection` terbaru), daftar anomali, ringkasan tindak lanjut. |
| GET | `/api/reports/campaign/{campaign_id}/export` | Auth | CSV laporan per kampanye; nama file `laporan-kampanye-<8 karakter awal id>-<from|awal>-<to|akhir>.csv`. |
| GET | `/api/meta/options` | Auth | Opsi filter/form: `channels` (5 kanal), `clients` (klien unik dari DB), `campaigns` (ringkas: id, nama, klien, kanal, periode, status, `data_days`, `monitoring_status`), `data_period: {min_date, max_date}`, `limits: {min_analysis_days}`. |
| GET | `/api/meta/model-evaluation` | Auth | Isi `reports/model_evaluation.json`; bila belum ada → `404 evaluation_not_found`, tidak terbaca → `500 evaluation_unreadable`. |
| GET | `/api/health` | Publik | `{status: "ok", service, version}`. |

Format CSV ekspor:

- **Laporan kampanye** (17 kolom): `tanggal, biaya_rp, impresi, klik, konversi, ctr_persen, cpc_rp, cpa_rp, conversion_rate_persen, status_anomali, skor_anomali, tingkat_keparahan, alasan, saran_evaluasi, status_tindak_lanjut, catatan_tindak_lanjut, dianalisis_pada`.
- **Laporan keseluruhan** (13 kolom): `nama_kampanye, klien, kanal, status_kampanye, status_monitoring, hari_data, biaya_periode_rp, konversi_periode, klik_periode, impresi_periode, anomali_periode, anomali_terbuka, terakhir_dianalisis`.
- Nilai teks seperti `nama_kampanye`/`alasan` di-escape sesuai aturan CSV (`csv.writer`); angka biaya bulat tanpa pemisah ribuan; skor 6 desimal; persentase 2 desimal.

### 4.3 Semantik Analisis (`POST /api/analysis/run`)

1. Tentukan kampanye target (`all_campaigns` → semua kampanye; atau `campaign_ids` yang ada). ID tidak dikenal → `404 campaign_not_found`.
2. Untuk setiap kampanye, ambil baris performa dalam rentang `date_from..date_to` (opsional). Hitung jumlah **hari unik**.
3. Bila hari unik < `AI_MIN_DAYS` (default 14): kampanye ditandai `insufficient_data` ("Data Belum Cukup"), **tidak ada** hasil deteksi yang ditulis untuk kampanye tsb; hasil lama (bila ada) pada rentang itu dibiarkan.
4. Sebaliknya, panggil layanan AI `POST /analyze` dengan `{campaign_id, records: [{record_id, date, cost, impressions, clicks, conversions}]}`.
5. **Semua panggilan AI diselesaikan lebih dulu.** Bila salah satu gagal:
   - koneksi ditolak/timeout/5xx → `503 ai_unavailable` (pesan ramah + bisa dicoba ulang);
   - AI menolak payload (4xx) → `422 ai_rejected`;
   - respons tidak lengkap/severity tak dikenal → `502 ai_invalid_response`.
   Tidak ada perubahan DB pada kegagalan (kecuali kasus yang tidak mungkin terjadi setelah sukses sebagian — karena itu penulisan dilakukan setelah semua respons terkumpul).
6. Bila semua sukses, dalam satu transaksi: hapus `detection_results` lama untuk record-record dalam rentang analisis kampanye tersebut, lalu simpan satu baris hasil per record (anomali maupun normal) dengan `analyzed_by` = staff yang menjalankan dan `analyzed_at` = waktu analisis. Anomali baru berstatus `new` tanpa catatan.
7. Tanggal yang tidak ada datanya tidak menghasilkan deteksi; hasil deteksi hanya untuk record yang dianalisis.

### 4.4 Kode Error

| HTTP | `code` | Konteks |
|---|---|---|
| 400 | `not_anomaly` | Tindak lanjut dikirim untuk baris yang bukan anomali. |
| 400 | `cannot_demote_self` | Admin mencoba mengubah role akunnya sendiri. |
| 401 | `not_authenticated` | Token tidak dikirim. |
| 401 | `invalid_token` | Token rusak/kedaluwarsa/akun sudah dihapus. |
| 401 | `invalid_credentials` | Email atau kata sandi salah saat login. |
| 403 | `forbidden` | Role tidak berhak atas aksi/endpoint. |
| 404 | `campaign_not_found`, `user_not_found`, `detection_not_found`, `evaluation_not_found` | Entitas/laporan tidak ditemukan. |
| 404 / 405 | `http_error` | Endpoint tidak dikenal / metode tidak diizinkan (handler `HTTPException`). |
| 409 | `duplicate_record`, `campaign_exists`, `email_taken` | Konflik keunikan. |
| 413 | `file_too_large`, `too_many_rows`, `too_many_records` | Melebihi batas ukuran/baris. |
| 422 | `validation_error`, `invalid_date_range`, `empty_update`, `no_valid_rows`, `empty_csv`, `invalid_csv_header`, `invalid_encoding`, `invalid_status`, `invalid_severity`, `invalid_follow_up_status`, `no_campaigns`, `ai_rejected` | Validasi input/format. |
| 500 | `internal_error`, `evaluation_unreadable` | Gangguan internal. |
| 502 | `ai_invalid_response` | Respons layanan AI tidak sesuai format. |
| 503 | `ai_unavailable` | Layanan AI mati/timeout/5xx. |

### 4.5 Matriks Otorisasi Role (Ringkas)

Sumber kebenaran otorisasi ada di API (`get_current_user`, `require_admin`, `require_staff`); frontend hanya mencerminkan batas yang sama lewat menu, CTA, dan `RoleRoute`.

| Kemampuan | Admin | Marketing Staff | Penegakan API |
|---|---|---|---|
| Dashboard, daftar/detail kampanye, daftar deteksi, opsi meta | Ya | Ya | `get_current_user` |
| CRUD kampanye (`POST/PATCH/DELETE /api/campaigns*`) | Ya | Tidak (`403`) | `require_admin` |
| Kelola pengguna (`/api/users*`) | Ya | Tidak (`403`) | `require_admin` |
| Laporan keseluruhan & ekspornya (`/api/reports/overview*`) | Ya | Tidak (`403`) | `require_admin` |
| Input performa manual & impor CSV (`/api/performance*`) | Tidak (`403`) | Ya | `require_staff` |
| Contoh CSV (`GET /api/performance/sample-csv`) | Tidak (`403`) | Ya | `require_staff` |
| Jalankan analisis AI (`POST /api/analysis/run`) | Tidak (`403`) | Ya | `require_staff` |
| Ubah tindak lanjut anomali (`PATCH /api/detections/{id}/follow-up`) | Tidak (`403`) | Ya | `require_staff` |
| Baca laporan per kampanye & ekspornya (`/api/reports/campaign/{id}*`) | Ya | Ya | `get_current_user` |
| Riwayat performa kampanye (`GET /api/campaigns/{id}/performance`) | Ya | Ya | `get_current_user` |

Matriks ini diuji otomatis oleh `services/api/tests/test_rbac.py` (19 test: penolakan Admin pada operasional staff, penolakan Staff pada administrasi Admin, akses baca bersama, operasional staff & administrasi Admin tetap berjalan, serta 15 endpoint menolak tanpa token dengan `401 not_authenticated`).

Pendaftaran mandiri (`POST /api/auth/register`) bersifat publik dan selalu membuat akun `marketing_staff`; field `role` di body diabaikan. Role Admin hanya berasal dari seed atau promosi oleh Admin melalui `PATCH /api/users/{user_id}`. Diuji oleh 4 test di `services/api/tests/test_auth_users.py` (`test_register_creates_marketing_staff_and_returns_session`, `test_register_rejects_duplicate_email_case_insensitive`, `test_register_validates_fields_in_indonesian`, `test_register_does_not_require_authentication`).

## 5. Model Data

### 5.1 ERD

```mermaid
erDiagram
    users ||--o{ campaigns : "created_by"
    users ||--o{ performance_records : "input_by"
    users ||--o{ detection_results : "analyzed_by"
    campaigns ||--o{ performance_records : "campaign_id (cascade)"
    campaigns ||--o{ detection_results : "campaign_id (cascade)"
    performance_records ||--o| detection_results : "record_id (cascade, unik)"
```

### 5.2 Tabel (SQLite lokal — `services/api/api_service/schema_sqlite.sql`)

| Tabel | Kolom | Constraint kunci |
|---|---|---|
| `users` | `id` TEXT PK, `full_name`, `email` (COLLATE NOCASE UNIQUE), `password_hash`, `role`, `created_at` | `role IN ('admin','marketing_staff')`; password PBKDF2-HMAC-SHA256 (240.000 iterasi, salt 16 byte) — tidak pernah plaintext. |
| `campaigns` | `id` TEXT PK, `name`, `client_name`, `channel`, `start_date`, `end_date`, `total_budget` REAL, `status`, `created_by` FK users, `created_at`, `updated_at` | `channel IN ('Google Ads','Meta Ads','YouTube Ads','TikTok Ads','Lainnya')`; `status IN ('active','finished')`; `total_budget > 0`; `end_date >= start_date`; UNIQUE `(name, client_name)` (COLLATE NOCASE). |
| `performance_records` | `id` TEXT PK, `campaign_id` FK cascade, `record_date`, `cost` REAL, `impressions`, `clicks`, `conversions` INTEGER, `input_by` FK users, `created_at`, `updated_at` | `cost >= 0`; semua bilangan ≥ 0; `clicks <= impressions`; UNIQUE `(campaign_id, record_date)`. |
| `detection_results` | `id` TEXT PK, `campaign_id` FK cascade, `record_id` FK cascade UNIQUE, `is_anomaly` 0/1, `anomaly_score` REAL, `severity`, `reason`, `recommendation`, `follow_up_status` (default `new`), `follow_up_note`, `analyzed_by` FK users, `analyzed_at` | `severity IN ('low','medium','high')`; `follow_up_status IN ('new','reviewing','done')`; `is_anomaly IN (0,1)`. |

Indeks: `campaigns(channel)`, `campaigns(status)`, `performance_records(campaign_id, record_date)`, `performance_records(record_date)`, `detection_results(campaign_id)`, `detection_results(is_anomaly, severity, follow_up_status)`.

Padanan PostgreSQL/Supabase (uuid, date, timestamptz, numeric, boolean, RLS, trigger `updated_at`) ada di `supabase/migrations/0001_schema.sql` dan `0002_rls.sql`; pemetaan tipe & matriks RLS di `supabase/README.md`.

### 5.3 Metrik Turunan

Dihitung di API (`domain.compute_metrics`) dan di frontend untuk pratinjau:

- `ctr = clicks / impressions` (0 bila impresi 0)
- `cpc = cost / clicks` (0 bila klik 0)
- `cpa = cost / conversions` (0 bila konversi 0)
- `cvr = conversions / clicks` (0 bila klik 0)

Disimpan dalam bentuk rasio (0–1); ditampilkan sebagai persen di UI/CSV (`× 100`, 2 desimal).

### 5.4 Status Monitoring Kampanye

`monitoring_status` tidak disimpan; dihitung dari data (`domain.monitoring_status`) dengan urutan aturan:

| Kondisi | `monitoring_status` | Label |
|---|---|---|
| `data_days <= 0` (belum ada data performa) | `not_analyzed` | Belum Dianalisis |
| `0 < data_days < 14` | `insufficient_data` | Data Belum Cukup |
| `data_days >= 14` dan belum ada hasil deteksi | `not_analyzed` | Belum Dianalisis |
| Ada deteksi dan `open_anomaly_count > 0` (anomali dengan `follow_up_status != 'done'`) | `anomaly` | Anomali |
| Ada deteksi dan seluruh anomali `done` | `normal` | Normal |

Urutan tampilan di dashboard/daftar kampanye: `anomaly` → `insufficient_data` → `not_analyzed` → `normal`.

## 6. Layanan AI (`services/ai`)

### 6.1 Instrumen

- `ai_service/detector.py` — murni Python (numpy + scikit-learn), dipakai ulang oleh layanan FastAPI, skrip seed, dan skrip evaluasi.
- `ai_service/main.py` — FastAPI: `GET /health` (status, model, konfigurasi aktif) dan `POST /analyze`. Dokumentasi di `http://127.0.0.1:8001/docs`.

### 6.2 Fitur (10, urutan tetap `FEATURE_NAMES`)

`cost`, `impressions`, `clicks`, `conversions`, `ctr`, `cpc`, `cpa`, `cvr`, `cost_change_pct`, `conversions_change_pct`.

- `ctr = clicks / impressions`, `cpc = cost / clicks`, `cpa = cost / conversions`, `cvr = conversions / clicks`; pembagian nol → 0.
- `cost_change_pct` / `conversions_change_pct`: persentase perubahan nilai hari itu terhadap **rata-rata 7 hari kalender sebelumnya** (tanggal `[d-7, d-1]` yang ada datanya; hari berjalan tidak dihitung). Bila tidak ada histori atau rata-rata 0 → 0.
- Data diurutkan berdasarkan tanggal; baris dengan tanggal sama tetap dipertahankan.

### 6.3 Model & Keputusan

- `StandardScaler` di-fit pada matriks fitur kampanye, lalu `IsolationForest(n_estimators=100, contamination=clamp(0.05..0.10, default 0.07), random_state=42, n_jobs=1)`.
- `score_samples` → `anomaly_score` (makin rendah makin abnormal; skor dibulatkan 6 desimal). `predict` → -1 = anomali.
- Keparahan (hanya untuk anomali): kuantil 2% dari skor = `high`, kuantil 5% = `medium`, sisanya `low`. Baris normal berlabel `low` dengan alasan "Pola performa masih dalam rentang normal." dan saran "Tidak diperlukan tindakan khusus; lanjutkan pemantauan rutin.".
- Alasan: kalimat bahasa Indonesia yang menyebut dua fitur penyimpang terbesar sesuai pola (`top_features`), contoh: "Biaya naik 40% dan konversi turun 25% dibanding rata-rata 7 hari sebelumnya."
- Saran: pola `cost_up_conversion_down`, `low_ctr`, `high_clicks_low_conversion`, `cost_crash`, atau `fallback` — sesuai 4 templat PRD + 1 cadangan.
- Minimal `min_days=14` hari unik; bila kurang → `status: "insufficient_data"` (HTTP 200 dari layanan AI) tanpa hasil. Batas `max_rows=5000` (413 di layanan AI). Input tidak valid (negatif, `clicks > impressions`, tanggal salah, nilai non-finite) → 422.
- Determinisme: `random_state=42` dan `n_jobs=1`; pemanggilan berulang pada data sama menghasilkan skor dan label identik.

Bentuk respons `POST /analyze` (ringkas):

```json
{
  "status": "analyzed",
  "campaign_id": "...",
  "model": {"name": "IsolationForest", "library": "scikit-learn", "n_estimators": 100,
            "contamination": 0.07, "random_state": 42, "features": ["..."],
            "scaling": "StandardScaler", "high_threshold": -0.6, "medium_threshold": -0.55},
  "summary": {"days_analyzed": 60, "records_analyzed": 60, "anomalies_found": 5,
              "by_severity": {"low": 2, "medium": 1, "high": 2}, "anomaly_rate": 0.0833},
  "results": [
    {"record_id": "...", "date": "2026-11-17", "is_anomaly": true, "anomaly_score": -0.62,
     "decision_score": 0.02, "severity": "high", "reason": "...", "recommendation": "...",
     "top_features": ["cost_change_pct", "conversions_change_pct"],
     "metrics": {"cost": 0, "impressions": 0, "clicks": 0, "conversions": 0,
                 "ctr": 0, "cpc": 0, "cpa": 0, "cvr": 0,
                 "cost_change_pct": 0, "conversions_change_pct": 0}}
  ]
}
```

## 7. Keputusan Desain Penting

| # | Keputusan | Alasan / konsekuensi |
|---|---|---|
| D1 | Runtime lokal React + FastAPI API + SQLite + FastAPI AI; jalur Supabase sebagai artefak migration | Lingkungan pengembangan tidak memiliki Supabase CLI/Docker/kredensial; sistem tetap dapat dijalankan, diuji, dan didemokan penuh. Kontrak API & aturan role mengikuti PRD sehingga migrasi ke Supabase dapat dilakukan tanpa mengubah perilaku. |
| D2 | API lokal berperan sebagai BFF yang memanggil layanan AI | Frontend tidak perlu tahu alamat layanan AI; kredensial/otorisasi terpusat; kegagalan AI dinormalisasi menjadi `503 ai_unavailable`. |
| D3 | JWT HS256 stateless + muat ulang user dari DB tiap request | Sederhana untuk runtime lokal; penghapusan akun/perubahan role langsung berlaku. Secret di `.env` (fallback dev hanya bila `.env` tidak ada, dengan log peringatan). |
| D4 | Hash kata sandi PBKDF2-HMAC-SHA256 240.000 iterasi | Tidak ada password plaintext di DB; kompatibel dengan pustaka standar Python. |
| D5 | Analisis all-or-nothing (panggil semua AI dulu, baru tulis DB) | Kegagalan AI tidak meninggalkan data setengah jadi dan tidak menghapus hasil analisis sebelumnya. |
| D6 | Deteksi disimpan satu baris per record (analisis terbaru); analisis ulang dalam rentang mengganti hasil record tsb; input/timpa data menghapus deteksi record tsb | Mencegah hasil basi; dashboard/laporan membaca satu sumber yang sama. |
| D7 | Status monitoring diturunkan dari data, bukan disimpan | Konsisten otomatis setelah tindak lanjut/analisis/input; aturan transparan (§5.4). |
| D8 | Laporan keseluruhan khusus Admin; laporan per kampanye untuk semua login | Mengikuti matriks hak akses PRD Bagian 6 (Staff tidak boleh melihat ringkasan seluruh kampanye). |
| D9 | Navigasi laporan berbasis URL query (`tab`, `kampanye`) | Deep link dan refresh mempertahankan tampilan; fallback aman untuk role Staff (`?tab=overview` → tab kampanye). |
| D10 | Ekspor CSV diunduh via `fetch` + blob dengan header Bearer | Token tidak perlu ditaruh di URL; nama file diambil dari `Content-Disposition`. CSV ber-BOM UTF-8. |
| D11 | Tab laporan memakai label pendek di layar sempit + roving tabindex | Mencegah overflow horizontal 320–390px sambil mempertahankan aksesibilitas keyboard/ARIA. |
| D12 | Default periode = 30 hari terakhir **dari tanggal data terbaru** | Data dummy berakhir 20 Des 2026; dashboard/laporan tetap bermakna tanpa bergantung jam sistem. |
| D13 | Validasi CSV di API, pratinjau tanpa menulis DB | Commit hanya menyimpan baris valid; duplikat ditolak (`409`) atau ditimpa setelah konfirmasi pengguna (`overwrite=true`). |
| D14 | Dataset simulasi deterministik + seed memakai UUID5 | ID kampanye dan angka dapat direproduksi; dipakai di test, evaluasi model, dan dokumentasi. |
| D15 | Pendaftaran mandiri default `marketing_staff` (tanpa pilihan role) + auto-login; role Admin hanya dari seed/promosi Admin | Membuka akses sistem tanpa memberi eskalasi hak istimewa; pengguna langsung bisa menjalankan operasional Marketing Staff, sementara kewenangan Admin tetap terkendali. |

## 8. Struktur Repositori (Repo Map)

```
apps/web/
  index.html, vite.config.ts, tsconfig*.json, package.json
  src/main.tsx, App.tsx, index.css
  src/auth/{AuthProvider.tsx, guards.tsx}
  src/pages/{LoginPage, DashboardPage, CampaignsPage, CampaignDetailPage, PerformanceInputPage,
             AnalysisPage, ReportsPage, UsersPage, AccessDeniedPage, NotFoundPage}.tsx
  src/components/{AppShell, AnomalyCard, AnalysisResult, Badge, CampaignFormModal, ConfirmDialog,
                  Modal, ModelInfoCard, PageHeader, PerformanceChart, SeriesTable, StatCard, States, Toast}.tsx
  src/components/performance/{ManualEntryTab, CsvImportTab}.tsx
  src/components/reports/{OverviewReportTab, CampaignReportTab}.tsx
  src/lib/{api.ts, types.ts, format.ts, labels.ts, campaignForm.ts, useMetaOptions.ts, useScrollLock.ts}
services/api/
  api_service/{main.py, config.py, db.py, errors.py, security.py, schemas.py, domain.py, ai_client.py, schema_sqlite.sql}
  api_service/routers/{auth, users, campaigns, performance, analysis, detections, dashboard, reports, meta}.py
  tests/{conftest.py, api_helpers.py, test_auth_users.py, test_campaigns.py, test_performance.py,
         test_analysis.py, test_dashboard_reports.py, test_rbac.py}
services/ai/
  ai_service/{detector.py, main.py}
  tests/{conftest.py, test_detector.py, test_api.py}
scripts/{bootstrap.py, dev.mjs, generate_data.py, seed_demo.py, evaluate_model.py, benchmark_nfr.py}
data/simulated/{campaigns.csv, performance.csv, ground_truth.csv}, data/examples/performance_upload_demo.csv
reports/model_evaluation.json
supabase/{README.md, migrations/0001_schema.sql, migrations/0002_rls.sql}
docs/{ARCHITECTURE.md, SYSTEM_FLOW.md, TESTING.md, MODEL_EVALUATION.md, PRD_TRACEABILITY.md,
      specs/2026-12-21-ai-campaign-monitoring-design.md, evidence/*}
```

## 9. Risiko & Mitigasi Teknis

- **Data historis sedikit** → minimal 14 hari data; status "Data Belum Cukup" tanpa hasil.
- **Peringatan palsu** → `contamination` 0.05–0.10, ambang keparahan kuantil 2%/5%, alasan berbasis z-score agar manusia dapat menilai; semua FP pada evaluasi ber-severity `low` (lihat `MODEL_EVALUATION.md`).
- **Layanan AI tidak tersedia** → `503` tanpa menulis DB, tombol "Coba lagi", fitur lain tidak bergantung pada AI saat runtime (dashboard/laporan/CRUD tetap jalan).
- **Format CSV salah** → validasi header, pratinjau per baris, batas ukuran/baris, commit hanya baris valid.
- **Path pengembangan mengandung `&`** → `scripts/dev.mjs` memanggil Vite via Node langsung; typecheck/build dipanggil via `node ...`.
