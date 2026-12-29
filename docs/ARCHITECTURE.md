# Arsitektur Sistem — AI Campaign Monitoring System

Dokumen ini menjelaskan komponen, kontrak, data, mesin AI, dan keputusan desain **arsitektur aktif saat ini**: aplikasi React mandiri yang berjalan 100% di browser (LocalStorage + Web Worker) tanpa backend. Untuk diagram alur lihat [`SYSTEM_FLOW.md`](SYSTEM_FLOW.md); verifikasi lihat [`TESTING.md`](TESTING.md); keterlacakan PRD lihat [`PRD_TRACEABILITY.md`](PRD_TRACEABILITY.md).

> Seluruh data dalam sistem adalah **data dummy**. Backend lama (`services/api`, `services/ai`, `supabase/`, skrip Python/Node legacy) masih ada di repositori sebagai **referensi historis** dan tidak dipakai runtime web.

## 1. Prinsip & Gambaran Besar

- **Satu artefak statis**: frontend Vite React 19 + TypeScript 7 + Tailwind v4 dapat di-deploy ke Vercel tanpa server, database hosting, atau Environment Variables.
- **Kontrak API tetap**: facade `apps/web/src/lib/api.ts` mempertahankan 26 method lama (nama, parameter, bentuk respons) dan menambahkan 3 method cadangan lokal (`downloadBackup`, `importBackup`, `resetDemoData`). UI dan TanStack Query tidak berubah alur.
- **Layanan lokal adalah sumber kebenaran**: otorisasi role (`requireAdmin`/`requireStaff`), validasi, aturan bisnis, laporan, CSV, dan analisis AI ditegakkan di `src/lib/local/*`, bukan hanya disembunyikan di UI.
- **Kontrak error konsisten**: `ApiError` membawa `status`, `code`, `message`, `fields?`, setara bentuk lama `{"detail": {"code", "message", "fields"?}}`, seluruh pesan berbahasa Indonesia.
- **Data persisten di browser**: database JSON berversi di LocalStorage (`campaign-monitor-db-v1`), tetap ada setelah refresh, dan dapat dicadangkan/dipulihkan/direset oleh Admin.
- **AI nyata di browser**: Isolation Forest (port TypeScript deterministik dari `detector.py`) dijalankan di Web Worker; kegagalan mesin tidak menulis data apa pun (all-or-nothing).

## 2. Komponen

| Komponen | Teknologi | Lokasi | Tanggung jawab |
|---|---|---|---|
| UI Web | React 19, TypeScript 7, Vite 8, Tailwind CSS v4, TanStack Query v5, React Router v7, Recharts 3 | `apps/web/src` | Halaman, form, grafik, route guard, toast, unduhan berkas |
| Facade API | `api.ts` | `apps/web/src/lib/api.ts` | 26 method kontrak lama + 3 method cadangan; guard event 401; `triggerDownload` |
| Layanan lokal | TypeScript murni | `apps/web/src/lib/local/*` | auth, users, campaigns, performance/CSV, detections, dashboard, reports, meta, analysis, backup, files, domain, validate, db, storage, crypto, session |
| Mesin AI | TypeScript port Isolation Forest | `apps/web/src/lib/local/ai/{detector,evaluation,worker,bridge}.ts` | 10 fitur, StandardScaler, Isolation Forest, severity, alasan, rekomendasi, evaluasi model |
| Penyimpanan | LocalStorage (fallback memori) | key `campaign-monitor-db-v1` | Database JSON: `users`, `campaigns`, `performance_records`, `detection_results` |
| Seed & dataset | JSON statis hasil ekspor | `src/lib/local/seedData.json`, `evaluationDataset.json` | Seed demo bersih (4/10/455/455) & dataset evaluasi (455 baris, 28 anomali) |
| Aset | `@fontsource-variable/*`, `favicon.svg` | dibundel Vite ke `apps/web/dist` | Tanpa request CDN saat runtime |

```mermaid
flowchart LR
    U[Pengguna] --> UI[React UI<br/>pages/components]
    UI --> Q[TanStack Query + AuthProvider]
    Q --> F[api.ts<br/>26 kontrak + 3 cadangan]
    F --> L[src/lib/local/*<br/>domain, validasi, otorisasi, laporan, CSV, backup]
    L <--> S[(LocalStorage<br/>campaign-monitor-db-v1)]
    L --> W[Web Worker ai/worker.ts<br/>Isolation Forest TypeScript]
    W --> D[(evaluationDataset.json)]
    L --> DL[Blob + anchor<br/>CSV / JSON]
    L -.-> SEED[(seedData.json)]
```

- Tidak ada `fetch` ke API, proxy Vite, `VITE_API_BASE_URL`, `.env`, atau permintaan jaringan lain saat runtime.
- `apps/web/vite.config.ts` hanya berisi plugin React/Tailwind dan port `5173` (dev) / `4173` (preview).
- `scripts/dev.mjs` dan skrip Python lama tetap ada untuk backend referensi, bukan untuk menjalankan web.

## 3. Lapisan Layanan Lokal

| Modul | Tanggung jawab utama |
|---|---|
| `errors.ts` | `ApiError`, `isApiError`, `errorMessage`; format pesan konsisten. |
| `storage.ts` | Akses LocalStorage aman (SSR/Node), deteksi kuota (`QuotaExceededError` dll.) → `ApiError(507, 'storage_full')`, fallback memori bila storage tidak tersedia. |
| `crypto.ts` | Web Crypto: PBKDF2-HMAC-SHA256 240.000 iterasi, HMAC-SHA256, salt/secret acak, UUID, timing-safe compare. |
| `session.ts` | Token HMAC (payload base64url + signature), berlaku 480 menit, key `campaign-monitor-token`, `campaign-monitor-user`, `campaign-monitor-session-secret`; event `unauthorized`. |
| `db.ts` | Skema JSON, `loadDb`/`saveDb`, `resetDbToSeed`, `validateDatabaseShape` (validasi backup), fallback ke seed bila JSON rusak/versi salah/array hilang. |
| `domain.ts` | Konstanta domain, metrik turunan, status monitoring, label, agregasi bersama. |
| `validate.ts` | Validasi input meniru format Pydantic (kumpulkan error per field → `throwIfFields`), tanggal ISO, angka, field wajib. |
| `auth.ts` | `login`, `register` (publik, selalu `marketing_staff`), `me`, `logout`, `requireUser`, `requireAdmin`, `requireStaff`. |
| `users.ts` | Daftar/tambah/ubah pengguna (Admin), larangan Admin menurunkan role sendiri, hash password. |
| `campaigns.ts` | CRUD kampanye + statistik monitoring, keunikan nama per klien, filter, hapus berantai. |
| `performance.ts` | Input manual + override, validasi, metrik turunan, pratinjau/commit CSV, sampel CSV. |
| `detections.ts` | Daftar deteksi + filter, tindak lanjut anomali & catatan. |
| `analysis.ts` | Orkestrasi analisis: pilih kampanye/rentang, minimal 14 hari, panggil `bridge`, all-or-nothing, simpan hasil. |
| `dashboard.ts` | Ringkasan dashboard per periode/kanal, tren, peringatan, panel aktivitas. |
| `reports.ts` | Laporan keseluruhan (Admin) & per kampanye (semua login), ekspor CSV. |
| `meta.ts` | Opsi filter/form, periode data, batas, laporan evaluasi model. |
| `backup.ts` | Unduh cadangan JSON, pulihkan cadangan tervalidasi, reset seed; `requires_relogin`. |
| `files.ts` | `triggerDownload` (Blob + anchor tersembunyi), `buildSampleCsv`. |
| `ai/detector.ts` | Mesin Isolation Forest, fitur, alasan, rekomendasi, `evaluatePredictions`, `buildModelEvaluation`. |
| `ai/evaluation.ts` | Membangun laporan evaluasi dari dataset simulasi. |
| `ai/worker.ts` | Entry Web Worker (`analyze`/`evaluate`). |
| `ai/bridge.ts` | Singleton Worker + antrean request; fallback eksekusi langsung bila `Worker` tidak tersedia/gagal; error domain diteruskan sebagai error. |

## 4. Penyimpanan, Seed & Autentikasi

### 4.1 Database Lokal

```json
{
  "schema_version": 1,
  "users": [{ "id": "...", "full_name": "...", "email": "...", "password_hash": "pbkdf2_sha256$240000$<salt_hex>$<digest_hex>", "role": "admin|marketing_staff", "created_at": "..." }],
  "campaigns": [{ "id": "...", "name": "...", "client_name": "...", "channel": "...", "start_date": "YYYY-MM-DD", "end_date": "YYYY-MM-DD", "total_budget": 0, "status": "active|finished", "created_by": "...", "created_at": "...", "updated_at": "..." }],
  "performance_records": [{ "id": "...", "campaign_id": "...", "record_date": "YYYY-MM-DD", "cost": 0, "impressions": 0, "clicks": 0, "conversions": 0, "input_by": "...", "created_at": "...", "updated_at": "..." }],
  "detection_results": [{ "id": "...", "campaign_id": "...", "record_id": "...", "is_anomaly": true, "anomaly_score": 0, "severity": "low|medium|high", "reason": "...", "recommendation": "...", "follow_up_status": "new|reviewing|done", "follow_up_note": null, "analyzed_by": "...", "analyzed_at": "..." }]
}
```

- **Seed demo** (`seedData.json`) diekspor dari database SQLite bersih via `scripts/export_web_seed.py`: **4 pengguna, 10 kampanye, 455 baris performa, 455 deteksi, 37 anomali** (`done` 23, `reviewing` 7, `new` 7). ID kampanye deterministik (`uuid5`).
- **Toleransi kerusakan**: `loadDb` memvalidasi bentuk; JSON rusak, `schema_version` salah, atau array hilang → fallback ke seed lalu menyimpan ulang seed.
- **Kuota penuh**: kegagalan kuota LocalStorage dibungkus `ApiError(507, 'storage_full')`; kegagalan non-kuota/tanpa LocalStorage memakai fallback memori (data hanya bertahan selama tab hidup).
- **Dataset evaluasi** (`evaluationDataset.json`) berasal dari `data/simulated/*` (455 baris, 28 anomali berlabel).

### 4.2 Autentikasi & Sesi

- Password: PBKDF2-HMAC-SHA256 240.000 iterasi, salt 16 byte; format `pbkdf2_sha256$240000$<salt_hex>$<digest_hex>`. Tidak pernah disimpan plaintext.
- Login: email case-insensitive + trim → token HMAC-SHA256 (payload `sub`, `email`, `role`, `iat`, `exp`; 480 menit) + user aman (tanpa hash).
- `requireUser` memverifikasi token DAN memuat ulang user dari DB (akun/role yang berubah langsung berlaku). Error tanpa token `401 not_authenticated`, token rusak/kedaluwarsa/akun terhapus `401 invalid_token`.
- `logout` stateless: klien menghapus token/user lokal.
- **Pendaftaran mandiri** (`POST /api/auth/register`): publik, `role` selalu `marketing_staff` (field role diabaikan), auto-login (token + user dikembalikan). Email duplikat case-insensitive → `409 email_taken` + `fields.email`.
- Event `campaign-monitor:unauthorized` dipicu facade saat error `401` → `AuthProvider` membersihkan sesi dan mengarahkan ke `/login` ("Sesi Anda telah berakhir").

### 4.3 Cadangan, Pemulihan, Reset (Admin)

- **Unduh cadangan** (`api.downloadBackup()`): seluruh isi DB dibungkus envelope `{app: "ai-campaign-monitor", exported_at, schema_version, users, campaigns, performance_records, detection_results}` → berkas `cadangan-campaign-monitor-<YYYYMMDD-HHmm>.json`.
- **Pulihkan** (`api.importBackup(payload)`): hanya Admin; menerima string JSON (BOM di-strip) atau objek; validasi struktur ketat (`validateDatabaseShape`; error `422 invalid_backup`); batas berkas UI 10 MB. Hasil `{message, requires_relogin, counts}`.
- **Reset data demo** (`api.resetDemoData()`): hanya Admin; mengembalikan seed bersih.
- **`requires_relogin: true`** bila Admin yang sedang login tidak ada (atau bukan admin) di data hasil; token dihapus, klien logout + `queryClient.clear()`, pengguna diarahkan ke `/login`.

## 5. Kontrak API Lokal (`api.ts`)

### 5.1 Daftar Method

| # | Method | Role | Perilaku ringkas |
|---:|---|---|---|
| 1 | `login(email, password)` | Publik | 200 `{access_token, token_type, expires_in, user}`; kredensial salah → `401 invalid_credentials`. |
| 2 | `register(payload)` | Publik | 201 auto-login, role selalu `marketing_staff`; email duplikat `409 email_taken`. |
| 3 | `me()` | Auth | `{user}` dari token + DB. |
| 4 | `logout()` | Auth | `{message}`; klien menghapus token. |
| 5 | `dashboard({from,to,channel})` | Auth | Periode default 30 hari terakhir dari tanggal data terbaru; `summary`, `trend`, `campaigns`, `alerts`, `filters`, `available_period`. |
| 6 | `detections(params)` | Auth | Filter `campaign_id`, `severity`, `follow_up_status`, `date_from`, `date_to`, `only_anomalies` (default true), `limit`. |
| 7 | `campaigns({search,channel,status})` | Auth | `{campaigns, total}` dengan statistik monitoring. |
| 8 | `campaign(id)` | Auth | Detail + total metrik + seri harian + anomali; `404 campaign_not_found`. |
| 9 | `createCampaign(payload)` | Admin | 201 `{message, campaign}`; unik per `(name, client_name)` case-insensitive → `409 campaign_exists`. |
| 10 | `updateCampaign(id, payload)` | Admin | Sebagian; tanpa field → `422 empty_update`. |
| 11 | `deleteCampaign(id)` | Admin | Hapus berantai performa + deteksi; `{message, deleted_id, deleted_performance_rows, deleted_detection_rows}`. |
| 12 | `metaOptions()` | Auth | `channels`, `clients`, `campaigns` ringkas, `data_period`, `limits.min_analysis_days`. |
| 13 | `modelEvaluation()` | Auth | Laporan evaluasi model (dihitung di TS dari dataset). |
| 14 | `createPerformance(payload)` | Staff | 201 `{message, overwritten, record}` dengan metrik turunan; duplikat tanpa `overwrite` → `409 duplicate_record`. |
| 15 | `previewCsv(file, overwrite)` | Staff | Pratinjau tanpa menulis DB; ringkasan + status per baris. |
| 16 | `commitCsv(file, overwrite)` | Staff | Simpan baris valid; lapor baris tidak valid; tanpa baris valid → `422 no_valid_rows`. |
| 17 | `runAnalysis(payload)` | Staff | `{campaign_ids?, all_campaigns?, date_from?, date_to?}`; minimal 14 hari; hasil `analyzed`/`insufficient_data`. |
| 18 | `updateFollowUp(detectionId, payload)` | Staff | `{follow_up_status, follow_up_note?}` (catatan maks 1000); bukan anomali → `400 not_anomaly`. |
| 19 | `overviewReport(params)` | Admin | Ringkasan keseluruhan + filter `from, to, channel, client`; `403 forbidden` untuk Staff. |
| 20 | `campaignReport(campaignId, params)` | Auth | Ringkasan, seri harian, anomali, tindak lanjut per kampanye. |
| 21 | `users()` | Admin | `{users}` tanpa hash password. |
| 22 | `createUser(payload)` | Admin | 201; email duplikat `409 email_taken`. |
| 23 | `updateUser(userId, payload)` | Admin | Sebagian; Admin tidak dapat menurunkan role sendiri → `400 cannot_demote_self`. |
| 24 | `downloadSampleCsv(campaignId)` | Staff | Unduh contoh CSV (4 valid + 2 tidak valid). |
| 25 | `exportOverviewReport(params)` | Admin | Unduh `laporan-keseluruhan-<from>-<to>.csv`. |
| 26 | `exportCampaignReport(campaignId, params)` | Auth | Unduh `laporan-kampanye-<8 id>-<from|awal>-<to|akhir>.csv`. |
| 27 | `downloadBackup()` | Admin | Unduh cadangan JSON lokal. |
| 28 | `importBackup(payload)` | Admin | Pulihkan cadangan tervalidasi; `RestoreResult`. |
| 29 | `resetDemoData()` | Admin | Reset ke seed demo; `RestoreResult`. |

Query key & invalidasi TanStack Query tetap terpusat di sekitar `api.ts` (perubahan lokal langsung memicu `invalidateQueries` dari komponen). Laporan per kampanye tetap memakai `staleTime: 15_000` + `placeholderData` kondisional.

### 5.2 Format & Kode Error

Semua kegagalan domain adalah `ApiError` (`status`, `code`, `message`, `fields?`), mis. `errorMessage(err)` menampilkan `message`; `fields` dipakai untuk error per field form. Validasi meniru format Pydantic: satu `422 validation_error` dengan `fields` berisi pesan per field. Error tingkat model memakai key `form`.

| HTTP | `code` | Konteks |
|---|---|---|
| 400 | `not_anomaly`, `cannot_demote_self` | Tindak lanjut baris non-anomali; Admin menurunkan role sendiri. |
| 401 | `not_authenticated`, `invalid_token`, `invalid_credentials` | Tanpa sesi; token rusak/kedaluwarsa/akun hilang; login gagal. |
| 403 | `forbidden` | Role tidak berhak (`require_admin`/`require_staff`). |
| 404 | `campaign_not_found`, `user_not_found`, `detection_not_found`, `evaluation_not_found` | Entitas/laporan tidak ditemukan. |
| 409 | `duplicate_record`, `campaign_exists`, `email_taken` | Konflik keunikan. |
| 413 | `file_too_large`, `too_many_rows`, `too_many_records` | Melebihi batas (CSV 2 MB / 5000 baris; analisis 5000 baris). |
| 422 | `validation_error`, `invalid_date_range`, `empty_update`, `no_valid_rows`, `empty_csv`, `invalid_csv_header`, `invalid_encoding`, `invalid_status`, `invalid_severity`, `invalid_follow_up_status`, `no_campaigns`, `ai_rejected`, `invalid_backup` | Validasi input/format/backup. |
| 500 | `internal_error`, `evaluation_unreadable` | Gangguan internal. |
| 502 | `ai_invalid_response` | Respons mesin AI tidak lengkap/tidak dikenal. |
| 503 | `ai_unavailable` | Mesin AI gagal dijalankan. |
| 507 | `storage_full` | Kuota LocalStorage penuh. |

Nilai HTTP dipertahankan agar UI dan pesan lama tetap kompatibel meski tidak ada server.

### 5.3 Matriks Otorisasi Role

Sumber kebenaran otorisasi ada di layanan lokal (`requireUser`, `requireAdmin`, `requireStaff`); frontend mencerminkan batas yang sama lewat menu, CTA, dan `RoleRoute`.

| Kemampuan | Admin | Marketing Staff | Penegakan lokal |
|---|---|---|---|
| Dashboard, daftar/detail kampanye, daftar deteksi, opsi meta, laporan per kampanye | Ya | Ya | `requireUser` |
| CRUD kampanye, kelola pengguna, laporan keseluruhan + ekspor, cadangan/restore/reset | Ya | Tidak (`403`) | `requireAdmin` |
| Input performa manual, impor CSV, contoh CSV, analisis AI, ubah tindak lanjut | Tidak (`403`) | Ya | `requireStaff` |

Pendaftaran mandiri selalu membuat `marketing_staff`; role Admin hanya dari seed atau promosi Admin lain lewat `PATCH/POST` pengguna.

## 6. Aturan Domain

- **Kampanye**: `channel ∈ {Google Ads, Meta Ads, YouTube Ads, TikTok Ads, Lainnya}`, `status ∈ {active, finished}`, `total_budget > 0`, `end_date >= start_date`, nama unik per klien (case-insensitive), nama minimal 2 karakter.
- **Performa**: tanggal `YYYY-MM-DD`, semua angka ≥ 0, `impressions/clicks/conversions` bulat, `clicks <= impressions`, satu baris per `(campaign_id, record_date)`. Input/timpa menghapus deteksi untuk record tersebut (perlu analisis ulang).
- **Metrik turunan** (rasio 0–1; ditampilkan ×100 dengan 2 desimal): `ctr = clicks/impressions`, `cpc = cost/clicks`, `cpa = cost/conversions`, `cvr = conversions/clicks`; pembagian nol → 0.
- **CSV**: header wajib `campaign_id, date, cost, impressions, clicks, conversions` (urutan bebas, case-insensitive, header duplikat ditolak), UTF-8 boleh BOM, maks 2 MB / 5000 baris. Pratinjau tidak menulis DB; commit hanya baris valid; duplikat di dalam file ditandai tidak valid pada kemunculan berikutnya; duplikat terhadap DB tanpa `overwrite` ditandai tidak valid.
- **Status monitoring** (diturunkan, tidak disimpan): `data_days = 0` → `not_analyzed`; `0 < data_days < 14` → `insufficient_data`; `data_days >= 14` tanpa deteksi → `not_analyzed`; ada deteksi dan ≥1 anomali `follow_up_status != 'done'` → `anomaly`; ada deteksi dan semua anomali `done` → `normal`. Urutan tampilan: `anomaly` → `insufficient_data` → `not_analyzed` → `normal`.
- **Tindak lanjut**: `new` → `reviewing` → `done` (transisi bebas, catatan opsional maks 1000 karakter). Anomali aktif/terbuka = `is_anomaly` dan status bukan `done`.
- **Periode default**: 30 hari terakhir yang berakhir pada tanggal data terbaru (bukan jam sistem). Laporan per kampanye default seluruh data kampanye; filter tanggal opsional.
- **Ekspor CSV** ber-BOM UTF-8. Laporan kampanye 17 kolom (`tanggal, biaya_rp, impresi, klik, konversi, ctr_persen, cpc_rp, cpa_rp, conversion_rate_persen, status_anomali, skor_anomali, tingkat_keparahan, alasan, saran_evaluasi, status_tindak_lanjut, catatan_tindak_lanjut, dianalisis_pada`); laporan keseluruhan 13 kolom (`nama_kampanye, klien, kanal, status_kampanye, status_monitoring, hari_data, biaya_periode_rp, konversi_periode, klik_periode, impresi_periode, anomali_periode, anomali_terbuka, terakhir_dianalisis`).

## 7. Mesin AI di Browser

### 7.1 Fitur (10, urutan tetap `FEATURE_NAMES`)

`cost`, `impressions`, `clicks`, `conversions`, `ctr`, `cpc`, `cpa`, `cvr`, `cost_change_pct`, `conversions_change_pct`.

- `cost_change_pct`/`conversions_change_pct`: persentase perubahan nilai hari itu terhadap **rata-rata 7 hari kalender sebelumnya** (`[d-7, d-1]` yang ada datanya; hari berjalan tidak dihitung); tanpa histori atau rata-rata 0 → 0.
- Data diurutkan berdasarkan tanggal; baris bertanggal sama tetap dipertahankan.

### 7.2 Model & Keputusan (`detector.ts`)

- `StandardScaler` di-fit pada matriks fitur kampanye, lalu Isolation Forest: `n_estimators=100`, `max_samples=min(256, n)`, `contamination` di-clamp 0,05–0,10 (default 0,07), `random_state=42`, PRNG `mulberry32` deterministik.
- `anomaly_score` dibulatkan 6 desimal (makin rendah makin abnormal); label dari keputusan Isolation Forest.
- Severity anomali dari kuantil skor: 2% terendah = `high`, 5% = `medium`, sisanya `low`. Baris normal berlabel `low` dengan alasan "Pola performa masih dalam rentang normal." dan saran "Tidak diperlukan tindakan khusus; lanjutkan pemantauan rutin.".
- Alasan: kalimat bahasa Indonesia berbasis fitur penyimpang terbesar (z-score), mis. "Biaya naik 40% dan konversi turun 25% dibanding rata-rata 7 hari sebelumnya.".
- Saran: pola `cost_up_conversion_down`, `low_ctr`, `high_clicks_low_conversion`, `cost_crash`, atau `fallback` (4 templat PRD + cadangan).
- `createModelConfig` memvalidasi `min_days >= 2` (default 14), `n_estimators >= 10`, `max_rows >= min_days` (default 5000).
- Minimal 14 hari unik; kurang → `insufficient_data` tanpa menulis hasil. Analisis all-or-nothing: semua panggilan mesin selesai dulu; gagal → `503 ai_unavailable` tanpa mengubah DB; error domain dari worker diteruskan sebagai error (bukan fallback).

### 7.3 Web Worker & Fallback

- `bridge.ts` membuat satu `Worker` singleton (Vite chunk `assets/worker-*.js`) untuk `analyze`/`evaluate`; thread UI tetap responsif.
- Bila `Worker` tidak tersedia (mis. Node test) atau gagal dimuat/crash, panggilan dieksekusi langsung di thread yang sama (hasil identik).
- Tidak ada request jaringan selama analisis; pemanggilan berulang pada data sama menghasilkan skor dan label identik.

### 7.4 Evaluasi Model

`buildModelEvaluation` menjalankan mesin yang sama pada `evaluationDataset.json` per kampanye (10 kampanye, 455 baris, 28 anomali berlabel) dan menghasilkan metrik TP/FP/FN/TN, precision, recall, F1, accuracy, rincian per kampanye/pola/kanal, serta daftar false positive. Hasil identik dengan `reports/model_evaluation.json`: recall **100%** (28/28), precision 75,68%, F1 86,15%, accuracy 98,02%, FP 9 (semua `low`), FN 0. Lihat [`MODEL_EVALUATION.md`](MODEL_EVALUATION.md).

## 8. Frontend (`apps/web`)

### 8.1 Routing & Kontrol Akses

Semua halaman kecuali `/login` berada di bawah `RequireAuth` → `AppShell`.

| Path | Halaman | Role | Isi utama |
|---|---|---|---|
| `/login` | `LoginPage` | publik | Layout dua kolom: panel merek + ilustrasi dashboard AI beranimasi (grafik SVG, mini card mengapung, 3 highlight) dan kartu "Welcome Back" dengan validasi field-level, tampilkan/sembunyikan kata sandi, tombol isi akun demo, serta mode "Daftar sebagai Marketing Staff" (nama, email, sandi + konfirmasi; tanpa pilihan role) |
| `/` | `DashboardPage` | semua (konten per role) | Admin: ringkasan sistem, peringatan terbuka (read-only), aktivitas analisis, tim & role, CTA laporan/pengguna, kartu **Cadangan & Reset Data**. Staff: biaya, konversi, anomali aktif, siap dianalisis, rekomendasi AI, kesiapan analisis |
| `/kampanye` | `CampaignsPage` | semua (mutasi Admin) | Tabel, pencarian, filter kanal/status; tombol Tambah/Edit/Hapus hanya Admin |
| `/kampanye/:campaignId` | `CampaignDetailPage` | semua | Metrik, grafik tren + penanda anomali, kartu anomali; Admin read-only ("Hanya lihat"), Staff editor tindak lanjut; deep link `?anomali=<id>` |
| `/input-performa` | `PerformanceInputPage` | `marketing_staff` | Tab Input Manual + Impor CSV (pratinjau, konfirmasi timpa, unduh contoh); `?kampanye=`, `?tab=csv` |
| `/analisis` | `AnalysisPage` | `marketing_staff` | Pilih kampanye/semua, rentang tanggal, jalankan analisis, hasil per kampanye, kartu ModelInfoCard; `?kampanye=` |
| `/laporan` | `ReportsPage` | semua (tab per role) | Admin: "Ringkasan Keseluruhan" + "Laporan per Kampanye"; Staff: hanya laporan per kampanye; `?tab=overview|kampanye&kampanye=` |
| `/pengguna` | `UsersPage` | `admin` | Daftar/tambah/ubah pengguna, larangan demosi diri |
| `/akses-ditolak` | `AccessDeniedPage` | semua | Pesan kontekstual per role + tautan lanjutan |
| `*` | `NotFoundPage` | semua | Halaman tidak ditemukan |

- `RoleRoute` mengarahkan pengguna tanpa hak ke `/akses-ditolak`.
- `AppShell` memisahkan "Ruang Admin" dan "Ruang Marketing", menampilkan sidebar terang + kartu workspace, topbar dengan judul halaman aktif, chip role, badge **Data Dummy**, lonceng notifikasi anomali terbuka (`NotificationsMenu`, query `['notifications','open-anomalies']` dari `api.dashboard({})`, popover portal fixed dengan tautan detail `/kampanye/:id?anomali=:id`), dan menu profil/logout; di layar < `lg` sidebar berubah menjadi drawer aksesibel (`role="dialog"`, scroll lock, Esc).
- Logout sengaja tidak menyimpan rute asal sebagai `state.from`; login berikutnya selalu mendarat di `/` sesuai role (sedangkan sesi kedaluwarsa/deep link tetap diarahkan kembali ke rute semula).
- `BackupRestoreCard` (Admin-only): 3 aksi (Unduh Cadangan, Pulihkan Cadangan via file input `#backup-restore-file`, Reset Data Demo) + dialog konfirmasi + toast + `InlineAlert` untuk error berkas; restore invalid tidak menutup dialog; `requires_relogin` → toast info, logout, `queryClient.clear()`.

### 8.2 Data Fetching & UX

- TanStack Query dengan invalidasi setelah mutasi; error validasi ditampilkan per field (`.field-error`).
- Semua state mencakup loading (skeleton), kosong, error (dengan aksi coba lagi), sukses.
- Tema Tailwind v4 (`src/index.css` `@theme`) mempertahankan palet warna asli: kanvas `#f5f6f8`, surface `#ffffff`/`#f9fafb`, ink `#111827` (soft `#374151`, muted `#667085`), garis `#e6e8ec`/`#d0d5dd`, navy `#111827`/`#0b1220`, aksen ungu `#7257e8` (hover `#5b42d0`, soft `#f2efff`, line `#d7cffa`, ink `#4a32c4`), status hijau/kuning/merah/biru; font Inter Variable + JetBrains Mono Variable via `@fontsource-variable` (tanpa CDN).
- Kelas utilitas mentah dipertahankan: `.card`, `.btn-*`, `.badge-*`, `.input`, `.select`, `.field-error`, `.table-scroll`, `table.data`, `.num-cell`, `.skeleton`, `.stat-value`; ditambah utilitas animasi native (`.login-aurora`, `.login-grid`, `.login-orb`, `.glass-card`, `.anim-fade-up`, `.anim-fade-in`, `.anim-float*`, `.anim-delay-*`, `.svg-draw*`, `.chart-area-reveal`, `.chart-reveal`, `.bar-rise`, `.status-ping`, `.typing-dot`, `.eyebrow`) dan media query `prefers-reduced-motion` (tanpa Framer Motion/dependensi animasi tambahan).
- Dialog aksesibel (`role="dialog"`, `aria-modal`, fokus awal, Esc, scroll lock); tab laporan `role="tablist"`, roving `tabIndex`, navigasi keyboard, label pendek di layar sempit; modal di layar kecil memakai panel bawah dengan isi dapat digulir.
- Responsif terverifikasi 1440px, 1366×768, dan 390px tanpa overflow horizontal; ikon dekoratif `aria-hidden`; form login memadatkan jarak pada layar laptop pendek (`max-height: 820px`) agar muat tanpa scroll halaman.

## 9. Keputusan Desain Penting

| # | Keputusan | Alasan / konsekuensi |
|---|---|---|
| D1 | Arsitektur mandiri React + LocalStorage + Web Worker, tanpa backend | Dapat di-deploy statis di Vercel gratis tanpa server/database hosting; data dummy cocok untuk penyimpanan browser. |
| D2 | Facade `api.ts` mempertahankan 26 kontrak lama + 3 method cadangan | Seluruh UI, TanStack Query, dan alur lama tetap berjalan; migrasi tidak mengubah perilaku yang teruji. |
| D3 | Modul `local/*` sebagai sumber kebenaran otorisasi & validasi | Menjaga matriks RBAC dan aturan bisnis tetap identik meski tanpa server. |
| D4 | Token HMAC-SHA256 + Web Crypto PBKDF2 240.000 iterasi | Meniru kekuatan hashing backend tanpa dependensi; secret sesi lokal di browser (bukan batas keamanan setara server). |
| D5 | Sesi 480 menit, `requireUser` memuat ulang user dari DB | Perubahan role/penghapusan akun langsung berlaku; sesi kedaluwarsa memicu event unauthorized. |
| D6 | Seed diekspor dari SQLite bersih via skrip | Angka demo (4/10/455/455, 37 anomali) dan UUID stabil terjaga; backend lama tidak perlu dijalankan runtime. |
| D7 | Analisis all-or-nothing di `analysis.ts` | Kegagalan mesin AI tidak menghapus/menulis data setengah jadi. |
| D8 | Deteksi satu baris per record; input/timpa menghapus deteksi record | Mencegah hasil basi; dashboard/laporan membaca sumber sama. |
| D9 | Status monitoring diturunkan dari data | Konsisten otomatis setelah tindak lanjut/analisis/input. |
| D10 | Laporan keseluruhan khusus Admin; per kampanye untuk semua login | Mengikuti matriks hak akses PRD Bagian 6. |
| D11 | Navigasi laporan berbasis URL query | Deep link & refresh mempertahankan tampilan; fallback aman untuk Staff. |
| D12 | Unduhan via Blob + anchor; gagal DOM/URL → `ApiError(0,'download_unavailable')` | Tidak butuh server; rekap error tetap seragam. |
| D13 | Validasi CSV di ts lokal, pratinjau tanpa menulis DB | Commit hanya menyimpan baris valid; konfirmasi timpa di UI. |
| D14 | Dataset simulasi deterministik + UUID5 | Angka & evaluasi dapat direproduksi. |
| D15 | Pendaftaran mandiri default `marketing_staff` + auto-login | Membuka akses tanpa eskalasi hak Admin. |
| D16 | Backup/restore JSON tervalidasi + `requires_relogin` | Admin dapat memindahkan/menyimpan data antar browser; sesi tidak tertinggal pada akun yang tidak ada. |
| D17 | Fallback seed saat DB rusak & fallback memori saat storage gagal | Aplikasi tetap dapat dimuat/dipakai; kerusakan tidak membuat layar kosong permanen. |
| D18 | Worker gagal → eksekusi langsung | Analisis tetap berfungsi di lingkungan tanpa Worker; error domain tidak disamarkan. |
| D19 | Backend lama & `supabase/` dipertahankan, tidak dipakai runtime | Jejak migrasi & perbandingan tetap dapat diaudit; tidak ada penghapusan destruktif. |
| D20 | Redesign antarmuka memakai CSS/Tailwind native tanpa Framer Motion | Animasi login, hover, dan transisi tetap halus namun ringan, menghormati `prefers-reduced-motion`, dan tidak menambah dependensi runtime. |
| D21 | Logout sengaja tidak membawa `state.from` | Menghindari login akun lain mendarat di rute role sebelumnya (mis. Admin terkena "Akses Ditolak" setelah Staff logout dari `/analisis`). |

## 10. Risiko & Mitigasi

- **Data per browser** → tidak ada sinkronisasi antar perangkat; mitigasi: Unduh/Pulihkan Cadangan JSON + label keterbatasan di UI/README.
- **Kuota LocalStorage** → `507 storage_full` + fallback memori; data dummy berukuran kecil (±0,4 MB seed).
- **Keamanan sisi klien** → secret & data dapat dibaca lewat DevTools; hanya untuk data dummy, bukan data klien nyata.
- **Kerusakan data** → `loadDb` fallback seed; restore divalidasi ketat.
- **Peringatan palsu model** → `contamination` 0,05–0,10, severity kuantil, alasan berbasis fitur; FP evaluasi seluruhnya `low`.
- **Data historis sedikit** → minimal 14 hari; status "Data Belum Cukup" tanpa hasil.
- **Path pengembangan mengandung `&`** → panggil `node node_modules/...` langsung (lihat `AGENTS.md`).
- **Evaluasi model** → 100% recall, 0 FN, 9 FP `low` pada dataset dummy; performa data nyata dapat berbeda (lihat [`MODEL_EVALUATION.md`](MODEL_EVALUATION.md)).

## 11. Struktur Repositori

```
apps/web/
  index.html, vite.config.ts, tsconfig*.json, package.json, vercel.json
  src/main.tsx, App.tsx, index.css
  src/auth/{AuthProvider.tsx, guards.tsx}
  src/pages/{LoginPage, DashboardPage, CampaignsPage, CampaignDetailPage, PerformanceInputPage,
             AnalysisPage, ReportsPage, UsersPage, AccessDeniedPage, NotFoundPage}.tsx
  src/components/{AppShell, AnomalyCard, AnalysisResult, BackupRestoreCard, Badge, CampaignFormModal,
                  ConfirmDialog, Modal, ModelInfoCard, PageHeader, PerformanceChart, SeriesTable,
                  StatCard, States, Toast}.tsx
  src/components/performance/{ManualEntryTab, CsvImportTab}.tsx
  src/components/reports/{OverviewReportTab, CampaignReportTab}.tsx
  src/lib/{api.ts, types.ts, format.ts, labels.ts, campaignForm.ts, useMetaOptions.ts, useScrollLock.ts}
  src/lib/local/{errors, storage, crypto, session, db, domain, validate, auth, users, campaigns,
                  performance, detections, dashboard, reports, meta, analysis, backup, files}.ts
  src/lib/local/{seedData.json, evaluationDataset.json}
  src/lib/local/ai/{detector.ts, evaluation.ts, worker.ts, bridge.ts}
  tests/{helpers.ts, auth, users, rbac, campaigns, performance, detections, dashboard, reports,
         analysis, ai, ai-worker, backup, files}.test.ts
scripts/export_web_seed.py       ekspor seed + dataset evaluasi dari data lama
scripts/*.py, scripts/dev.mjs    skrip backend lama (referensi historis)
services/, supabase/, Dockerfile.*, requirements.txt   backend & artefak jalur lama (tidak dipakai web)
data/{simulated,examples}/       dataset & contoh CSV deterministik
reports/model_evaluation.json    referensi evaluasi model
vercel.json                      konfigurasi deploy statis root (framework vite, output apps/web/dist)
docs/                            ARCHITECTURE, SYSTEM_FLOW, TESTING, MODEL_EVALUATION, DEPLOYMENT,
                                 PRD_TRACEABILITY, specs/, evidence/
```

## 12. Catatan Backend Lama (Referensi Historis)

Sebelum migrasi, aplikasi terdiri dari frontend React + FastAPI API lokal (`services/api`, port 8000, SQLite) + layanan AI FastAPI (`services/ai`, port 8001, scikit-learn). Artefak tersebut, pengujian Python (90 test), `supabase/` (migrasi PostgreSQL + RLS), `Dockerfile.*`, dan skrip legacy (`bootstrap.py`, `dev.mjs`, `seed_demo.py`, `evaluate_model.py`, `benchmark_nfr.py`) **tetap disimpan** untuk jejak audit dan perbandingan, tetapi tidak dijalankan atau dibutuhkan oleh aplikasi web statis. Jangan gunakan `docs/TESTING.md` bagian legacy sebagai acuan verifikasi runtime aktif.
