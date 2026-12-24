# Pengujian, Benchmark & Bukti Verifikasi — AI Campaign Monitoring System

Dokumen ini merangkum hasil verifikasi terakhir, cara menjalankan ulang seluruh pemeriksaan, daftar 90 test otomatis, benchmark Non-Functional Requirement (NFR), serta indeks bukti E2E di [`docs/evidence/`](evidence/). Keterlacakan ke kebutuhan PRD ada di [`PRD_TRACEABILITY.md`](PRD_TRACEABILITY.md); angka evaluasi model ada di [`MODEL_EVALUATION.md`](MODEL_EVALUATION.md).

Seluruh data dalam sistem dan bukti di dokumen ini adalah **data dummy**.

## 1. Ringkasan Verifikasi Terakhir

Diverifikasi pada **21 Desember 2026**, diverifikasi ulang RBAC/frontend pada **23 Desember 2026**, dan diverifikasi pendaftaran mandiri + build terbaru pada **24 Desember 2026** dari root repositori (Windows, Python 3.13, Node 26, path mengandung `&`):

| Pemeriksaan | Perintah | Hasil |
|---|---|---|
| Test otomatis API + AI | `.\.venv\Scripts\python.exe -m pytest services\api\tests services\ai\tests -q --no-header -p no:cacheprovider` | **90 passed** (65 API + 25 AI), 1 warning non-gagal, `134.61s` (24 Des 2026) |
| Evaluasi model | `.\.venv\Scripts\python.exe scripts\evaluate_model.py` | exit `0`; `generated_at` `2026-12-21T13:44:13.644888+00:00`; recall **100%** (target ≥ 80% LULUS), precision 75,68%, F1 86,15% |
| Typecheck frontend | `node node_modules/typescript/bin/tsc -b --pretty false` (di `apps/web`) | exit `0`, tanpa error (24 Des 2026) |
| Build produksi frontend | `node node_modules/vite/bin/vite.js build` (di `apps/web`) | exit `0`; `dist/assets/index-DuyOwo5T.js` 966.18 kB (gzip 270.76 kB) dan `index-D3ChGmoT.css` 64.82 kB (gzip 14.21 kB); hanya peringatan ukuran chunk > 500 kB (24 Des 2026) |
| Smoke entrypoint backend produksi | `scripts/start_api.py` pada database sementara (Dockerfile disiapkan; Docker tidak terpasang di lingkungan ini) | Database kosong ter-seed 4 pengguna / 10 kampanye / 455 baris / 455 deteksi (37 anomali); restart berikutnya melewati seed dan mempertahankan data; CORS preflight domain Vercel `200`; login Admin `200` (`/api/users` `200`) dan Staff `200` (`/api/users` `403`), dashboard keduanya `200`; `data/app.db` lokal tetap 4/10/455/455 (24 Des 2026) |
| Benchmark NFR | `.\.venv\Scripts\python.exe scripts\benchmark_nfr.py` (layanan berjalan) | exit `0`; dashboard median **26.7 ms** (< 3 dtk); analisis 1.000 baris median **1,26 dtk** (< 10 dtk); kampanye benchmark terhapus kembali (`benchmark_campaign_removed: true`) |
| Smoke browser | Playwright MCP (Chromium) pada `http://127.0.0.1:5173` | Login terpisah Admin & Marketing Staff di desktop 1440px dan mobile 390px; pendaftaran mandiri (validasi, email duplikat, auto-login, login ulang, akses Admin ditolak) di 1440px & 390px; dashboard, navigasi, CTA, halaman "Akses Ditolak" kontekstual, dan laporan sesuai role; tanpa overflow horizontal; badge **Data Dummy** tetap tampil |
| Verifikasi live API RBAC | Skrip Python terhadap `http://127.0.0.1:8000` | Tanpa token `401`; Admin → `sample-csv` `403`; Staff → `sample-csv` `200`, `/api/users*` & `/api/reports/overview*` `403`; endpoint baca bersama `200` untuk kedua role; seed tetap 4 pengguna / 10 kampanye / 455 baris / 37 anomali |

> Warning pytest adalah `StarletteDeprecationWarning` dari dependensi (`fastapi.testclient`: "Using `httpx` with `starlette.testclient` is deprecated; install `httpx2` instead."), bukan kegagalan test. Build Vite hanya memperingatkan ukuran bundle utama; tidak ada error kompilasi.

## 2. Cara Menjalankan Ulang

Jalankan dari root repositori. Karena path repositori dapat mengandung `&`, panggil executable Python/Node secara eksplisit (lihat [`AGENTS.md`](../AGENTS.md)).

```powershell
# 0) Siapkan lingkungan / reset data dummy ke seed bersih (opsional bila sudah siap)
python scripts/bootstrap.py --reseed

# 1) Test otomatis (90 test = 65 API + 25 AI; fixture API menjalankan layanan AI sungguhan di port acak + SQLite sementara)
.\.venv\Scripts\python.exe -m pytest services\api\tests services\ai\tests -q --no-header -p no:cacheprovider

# 2) Evaluasi model (menulis ulang reports/model_evaluation.json)
.\.venv\Scripts\python.exe scripts\evaluate_model.py

# 3) Typecheck & build frontend (dari apps/web)
cd apps\web
node node_modules/typescript/bin/tsc -b --pretty false
node node_modules/vite/bin/vite.js build
cd ..\..

# 4) Jalankan layanan lalu benchmark NFR (+ evaluasi skrip benchmark)
node scripts/dev.mjs
# di terminal lain:
.\.venv\Scripts\python.exe scripts\benchmark_nfr.py
```

Catatan:

- Test API memakai database SQLite sementara per test (`tmp_path`) dan menjalankan layanan AI sungguhan (`uvicorn`) pada port bebas; test tidak menyentuh `data/app.db` maupun layanan yang sedang berjalan di port 8000/8001.
- `scripts/benchmark_nfr.py` **memutasi database sementara waktu**: membuat kampanye "Bench 1000 Baris (sementara)", mengimpor 1.000 baris, menjalankan analisis 3×, lalu menghapus kampanye tersebut di blok `finally`. Setelah run, seed kembali 10 kampanye / 455 baris / 455 deteksi / 37 anomali. Bila proses terhenti di tengah jalan, jalankan `python scripts/bootstrap.py --reseed`.
- `bootstrap.py` bersifat idempoten; opsi lengkap: `--reseed`, `--force-install`, `--reinstall-frontend`, `--skip-frontend`, `--skip-evaluate`.

## 3. Test Otomatis (90 Test)

### 3.1 Sebaran per Berkas

| Lapisan | Berkas | Jumlah |
|---|---|---:|
| API (`services/api/tests`) | `test_auth_users.py` | 13 |
| API | `test_campaigns.py` | 7 |
| API | `test_performance.py` | 9 |
| API | `test_analysis.py` | 9 |
| API | `test_dashboard_reports.py` | 8 |
| API | `test_rbac.py` | 19 |
| **Subtotal API** | | **65** |
| AI (`services/ai/tests`) | `test_api.py` | 8 |
| AI | `test_detector.py` | 17 |
| **Subtotal AI** | | **25** |
| **Total** | | **90** |

### 3.2 API — Auth & Pengguna (`test_auth_users.py`, 13)

| Test | Yang diverifikasi |
|---|---|
| `test_health_open_without_token` | `GET /api/health` publik → `200 status: ok`. |
| `test_login_success_returns_token_and_safe_user` | Login email case-insensitive + trim → `access_token`, `token_type: bearer`, `expires_in`, `user` tanpa field password; `GET /api/auth/me`; logout. |
| `test_login_failure_messages_in_indonesian` | Password salah dan email tak dikenal → `401 invalid_credentials` dengan pesan bahasa Indonesia. |
| `test_protected_endpoints_require_valid_token` | Tanpa token → `401 not_authenticated`; token rusak, kedaluwarsa, atau ditandatangani secret lain → `401 invalid_token`. |
| `test_passwords_are_hashed_not_plaintext` | Hash tersimpan berformat `pbkdf2_sha256$240000$…`; password asli tidak ada di hash. |
| `test_admin_can_manage_users` | Admin melihat daftar, membuat user (201), email duplikat → `409 email_taken`, validasi 4 field berbahasa Indonesia, ubah nama/role/password (login lama gagal, login baru berhasil), larangan menurunkan role sendiri → `400 cannot_demote_self`, update kosong → `422 empty_update`, user tak ada → `404 user_not_found`. |
| `test_admin_can_update_own_password_without_changing_role` | Admin dapat mengganti password sendiri dan langsung login dengan password baru. |
| `test_staff_forbidden_from_user_management` | Staff ditolak `403 forbidden` pada GET/POST/PATCH pengguna. |
| `test_deleted_user_token_becomes_invalid` | Token milik user yang dihapus dari DB langsung ditolak `401`. |
| `test_register_creates_marketing_staff_and_returns_session` | `POST /api/auth/register` publik (tanpa token) dengan body berisi `role: "admin"` → `201`; nama & email di-trim/lowercase; `role` tetap `marketing_staff` (field `role` diabaikan); hash PBKDF2 tersimpan, password asli tidak ada di DB; respons berisi token + user tanpa field password; token dapat mengakses `/api/auth/me` & `/api/campaigns` tetapi ditolak `403` di `/api/users`; login ulang sukses dengan role `marketing_staff`. |
| `test_register_rejects_duplicate_email_case_insensitive` | Registrasi dengan email yang sudah ada (beda huruf besar/kecil) → `409 email_taken` dengan pesan Indonesia, `fields.email`, dan jumlah user tidak bertambah. |
| `test_register_validates_fields_in_indonesian` | Body kosong → `422 validation_error` untuk `full_name`, `email`, `password`; nama 1 karakter, email tidak valid, password < 8 → `422` dengan pesan validasi berbahasa Indonesia per field. |
| `test_register_does_not_require_authentication` | Endpoint pendaftaran dapat dipanggil tanpa token dan user baru tersimpan di DB. |

### 3.3 API — Kampanye (`test_campaigns.py`, 7)

| Test | Yang diverifikasi |
|---|---|
| `test_admin_campaign_crud_and_list_filters` | Buat/baca/ubah kampanye via Admin; default `not_analyzed`; filter kanal, status, pencarian nama/klien; channel filter tidak valid → `422 invalid_channel`. |
| `test_campaign_name_unique_per_client_case_insensitive` | Nama unik per klien tanpa membedakan huruf besar/kecil saat create & update → `409 campaign_exists`; nama sama untuk klien berbeda diperbolehkan. |
| `test_campaign_validation_messages` | `end_date < start_date`, budget 0, channel tak dikenal, nama terlalu pendek, field wajib hilang → `422 validation_error` dengan pesan Indonesia per field. |
| `test_staff_cannot_mutate_campaigns` | Staff ditolak `403 forbidden` untuk POST/PATCH/DELETE kampanye. |
| `test_campaign_update_errors_and_not_found` | `404 campaign_not_found`, update kosong → `422 empty_update`, tanggal selesai tidak valid → `422`. |
| `test_delete_campaign_cascades_performance_and_detections` | Hapus kampanye menghapus 16 baris performa + 16 deteksi, mengembalikan jumlah terhapus, lalu `404` saat diakses/dihapus lagi. |
| `test_campaign_detail_and_performance_listing` | Detail kampanye (seri terurut, ringkasan biaya/pemakaian anggaran, status `insufficient_data` untuk 3 hari); daftar performa dengan `limit`, filter tanggal, dan `404` untuk kampanye tak dikenal. |

### 3.4 API — Performa & CSV (`test_performance.py`, 9)

| Test | Yang diverifikasi |
|---|---|
| `test_manual_input_computes_derived_metrics` | Input manual 201; `ctr`, `cpc`, `cpa`, `cvr` terhitung benar; nama kampanye & penginput terbawa; `overwritten: false`. |
| `test_zero_division_metrics_are_zero` | Semua angka nol → semua metrik turunan `0.0` tanpa error pembagian. |
| `test_manual_input_validation` | Angka negatif, `clicks > impressions`, nilai non-angka → `422 validation_error`; kampanye tidak ada → `404`; Admin → `403`. |
| `test_duplicate_record_requires_confirmation_then_overwrites` | Input tanggal sama tanpa `overwrite` → `409 duplicate_record` tanpa perubahan; dengan `overwrite: true` → baris yang sama ditimpa, jumlah baris tetap 1. |
| `test_csv_preview_marks_valid_and_invalid_rows` | Pratinjau contoh CSV: 6 baris → 4 valid, 2 tidak valid (klik melebihi impresi; biaya negatif), nomor baris dilaporkan, DB tidak berubah; Admin → `403`. |
| `test_csv_commit_saves_valid_rows_and_skips_invalid` | Commit menyimpan 4 baris valid, melewati 2 baris tidak valid; unggah ulang tanpa timpa → semua duplikat, commit → `422 no_valid_rows`; dengan `overwrite=true` → 4 baris ditimpa. |
| `test_csv_duplicates_within_file_and_header_errors` | Duplikat di dalam file, kampanye tak dikenal, tanggal invalid, dan angka desimal ditandai per baris; header kurang → `422 invalid_csv_header` dengan field `csv.impressions`; file kosong → `422 empty_csv`. |
| `test_import_overwrite_invalidates_old_detection` | Timpa satu baris via CSV menghapus deteksi lama baris tersebut (16 → 15). |
| `test_sample_csv_download_contains_valid_and_invalid_examples` | Unduh contoh CSV ber-BOM + header benar; contoh berisi 4 valid + 2 tidak valid saat dipratinjau; kampanye tak dikenal → `404`. |

### 3.5 API — Analisis AI & Tindak Lanjut (`test_analysis.py`, 9)

| Test | Yang diverifikasi |
|---|---|
| `test_insufficient_data_when_less_than_14_days` | 10 hari data → `status: insufficient_data`, label "Data Belum Cukup", `minimum_days: 14`, tidak ada baris di `detection_results`; status kampanye ikut `insufficient_data`. |
| `test_analysis_detects_anomaly_and_persists_results` | 30 hari dengan anomali kuat → `analyzed`, metadata model `IsolationForest(n_estimators=100, contamination=0.07)`, 30 baris tersimpan, anomali berstatus `new` dengan alasan & saran, status kampanye `anomaly`; analisis ulang mengganti hasil tanpa menggandakan baris. |
| `test_analysis_respects_selected_date_range` | Rentang 13 hari → `insufficient_data`; 14 hari → `analyzed` dan 14 baris; analisis penuh 30 hari → 30 baris (mengganti yang lama). |
| `test_analysis_all_campaigns_handles_mixed_readiness` | `all_campaigns=true` dengan 2 kampanye siap/belum siap → totals 2 diminta, 1 dianalisis, 1 `insufficient_data`. |
| `test_analysis_request_validation_and_role` | Tanpa pilihan kampanye → `422`; ID tak dikenal → `404 campaign_not_found`; rentang terbalik → `422`; Admin → `403 forbidden`. |
| `test_ai_service_outage_returns_503_and_retry_works` | Simulasi `ConnectError` → `503 ai_unavailable` dengan pesan "coba lagi" dan **0 baris** deteksi; dashboard, daftar kampanye, laporan overview, dan input performa tetap `200/201`; setelah AI pulih, percobaan ulang berhasil (21 baris). |
| `test_ai_service_timeout_returns_503` | Simulasi `ReadTimeout` → `503 ai_unavailable` dengan pesan waktu tunggu. |
| `test_follow_up_workflow_and_monitoring_status` | Ubah status `reviewing` + trim catatan → kampanye tetap `anomaly`; tandai semua anomali `done` → kampanye `normal`, `open_anomaly_count=0`; filter daftar deteksi (status/severity/`only_anomalies=false`); tindak lanjut pada baris normal → `400 not_anomaly`; status invalid → `422`; Admin → `403`; ID tak ada → `404 detection_not_found`; catatan > 1.000 karakter → `422`. |
| `test_updating_performance_clears_old_detection` | Timpa satu baris performa manual → deteksi baris tersebut terhapus (16 → 15) dan tidak ada deteksi pada seri tanggal itu. |

### 3.6 API — Matriks RBAC (`test_rbac.py`, 19)

| Test | Yang diverifikasi |
|---|---|
| `test_admin_ditolak_dari_operasional_marketing` | Admin ditolak `403 forbidden` (pesan bahasa Indonesia) pada input performa manual, impor CSV (preview & commit), contoh CSV (`GET /api/performance/sample-csv`), jalankan analisis, dan ubah tindak lanjut anomali. |
| `test_staff_ditolak_dari_administrasi_admin` | Marketing Staff ditolak `403 forbidden` pada CRUD kampanye (POST/PATCH/DELETE), kelola pengguna (GET/POST/PATCH), serta laporan keseluruhan dan ekspornya. |
| `test_baca_bersama_dapat_diakses_kedua_role` | 10 endpoint baca bersama (`auth/me`, dashboard, daftar & detail kampanye, opsi meta, evaluasi model, daftar deteksi, laporan & ekspor per kampanye) mengembalikan `200` untuk Admin maupun Marketing Staff. |
| `test_staff_tetap_dapat_menjalankan_operasional_dan_admin_administrasi` | Marketing Staff tetap dapat input performa, mengunduh contoh CSV, mempratinjau impor CSV, dan menjalankan analisis; Admin tetap dapat mengelola pengguna, membuka laporan keseluruhan, dan mengekspornya. |
| `test_semua_endpoint_terlindungi_menolak_tanpa_token` | 15 endpoint utama (auth/me, dashboard, kampanye, pengguna, contoh CSV, performa, impor, analisis, tindak lanjut, deteksi, laporan overview/kampanye, meta) tanpa token → `401 not_authenticated`. |

### 3.7 AI — Kontrak HTTP (`test_api.py`, 8)

| Test | Yang diverifikasi |
|---|---|
| `test_health` | `GET /health` → `200`, model `IsolationForest`, `contamination: 0.07`, `min_days: 14`. |
| `test_analyze_success` | `POST /analyze` 20 baris → `200 analyzed`, 20 hasil, `records_analyzed: 20`, fitur pertama `cost`, `decision_score` dalam rentang. |
| `test_analyze_insufficient_data_returns_200_with_status` | 13 baris → `200 status: insufficient_data`, `days_analyzed: 13`, `minimum_days: 14`, pesan "belum cukup", hasil kosong. |
| `test_analyze_rejects_clicks_greater_than_impressions` | `clicks > impressions` → `422` dengan pesan klik. |
| `test_analyze_rejects_negative_values_and_empty_records` | Nilai negatif dan daftar record kosong → `422`. |
| `test_analyze_rejects_invalid_date` | Tanggal tidak valid → `422`. |
| `test_analyze_too_many_rows_returns_413` | Melebihi `AI_MAX_ROWS` (diuji dengan 15) → `413` pesan melebihi batas. |
| `test_analyze_is_deterministic_across_calls` | Dua panggilan pada data sama menghasilkan skor, label, dan jumlah anomali identik. |

### 3.8 AI — Mesin Deteksi (`test_detector.py`, 17)

| Test | Yang diverifikasi |
|---|---|
| `test_feature_names_match_prd` | Sepuluh nama fitur dan urutannya sama dengan PRD Bagian 10. |
| `test_zero_division_metrics_are_safe` | Impresi/klik/konversi nol → CTR/CPC/CPA/CVR aman bernilai 0; CPA tetap dihitung bila konversi > 0 walau klik 0. |
| `test_derived_metrics_are_computed_correctly` | CTR 2%, CPC Rp1.000, CPA Rp25.000, CVR 4% untuk data uji. |
| `test_insufficient_data_below_14_days` | 13 hari → `InsufficientDataError` dengan pesan minimal 14. |
| `test_exactly_14_days_is_accepted` | Tepat 14 hari → `analyzed`, 14 hasil. |
| `test_seven_day_change_features` | `cost_change_pct` +100% dan `conversions_change_pct` +50% terhadap rata-rata 7 hari sebelumnya; hari tanpa histori bernilai 0. |
| `test_change_ignores_history_older_than_seven_calendar_days` | Baris di luar jendela 7 hari kalender tidak memengaruhi fitur perubahan. |
| `test_model_metadata_matches_prd` | Metadata model: `IsolationForest`, `scikit-learn`, `n_estimators=100`, `contamination=0.07`, `random_state=42`, `StandardScaler`, fitur PRD. |
| `test_contamination_is_clamped_to_prd_range` | `contamination` di-clamp ke rentang 0,05–0,10. |
| `test_anomaly_has_lower_score_and_is_deterministic` | Anomali memiliki skor lebih rendah dari baris normal; dua pemanggilan identik. |
| `test_results_sorted_by_date_and_complete_keys` | Hasil terurut tanggal; setiap baris memuat kunci lengkap (skor, severity, alasan, saran, metrik); ringkasan memuat field wajib. |
| `test_recommendation_templates_cover_prd_patterns` | Empat templat saran PRD + fallback dipilih sesuai pola. |
| `test_severity_uses_quantiles_and_high_is_rarest` | Severity mengikuti ambang kuantil (2%/5%); rata-rata skor `high < medium < low`; `summary.by_severity` konsisten. |
| `test_input_validation_errors` | Nilai negatif, klik > impresi, impresi desimal, tanggal salah, `NaN`, dan record kosong → `ValueError` dengan pesan sesuai. |
| `test_too_many_records_rejected` | Melebihi `ModelConfig(max_rows=…)` → `TooManyRecordsError`. |
| `test_analysis_of_1000_rows_under_10_seconds` | Analisis 1.000 baris selesai < 10 detik dan mengembalikan 1.000 hasil (NFR analisis). |
| `test_recall_on_simulated_dataset_at_least_80_percent` | Dataset simulasi 455 baris / 28 anomali berlabel → recall ≥ 80% (aktual 100%) dan precision > 50%. |

## 4. Evaluasi Model

Sumber: `reports/model_evaluation.json` (`generated_at` 2026-12-21T13:44:13Z), dirinci di [`MODEL_EVALUATION.md`](MODEL_EVALUATION.md).

| Metrik | Nilai | Target |
|---|---:|---|
| Recall | **100,00%** (28/28) | ≥ 80% — **LULUS** |
| Precision | 75,68% (28/37) | — |
| F1-score | 86,15% | — |
| Accuracy | 98,02% (446/455) | — |
| TP / FP / FN / TN | 28 / 9 / 0 / 418 | — |

- Seluruh 4 jenis anomali (7/7 masing-masing) dan 4 kanal (Google Ads 11/11, Meta Ads 8/8, TikTok Ads 4/4, YouTube Ads 5/5) terdeteksi 100%.
- 9 false positive semuanya ber-severity `low` dengan skor −0,5247 s.d. −0,6130.
- Evaluasi mencakup 10 kampanye, 455 baris, 28 anomali berlabel (laju 6,15%) — angka seed bersih.

## 5. Benchmark Non-Functional Requirement (NFR)

Diukur pada **21 Desember 2026** terhadap layanan lokal yang berjalan via `node scripts/dev.mjs` (`http://127.0.0.1:8000`, SQLite, loopback), `--runs 9`, tiga run analisis. Skrip: [`scripts/benchmark_nfr.py`](../scripts/benchmark_nfr.py). Angka bersifat indikatif untuk mesin pengembangan (bukan SLA produksi); variasi antar-run dipengaruhi cache OS, pemanasan JVM/worker, dan beban mesin.

### 5.1 Endpoint Baca & Ekspor

| Skenario | Endpoint | Runs | Min (ms) | Median (ms) | Max (ms) | Status | Ukuran respons |
|---|---|---:|---:|---:|---:|---:|---:|
| Dashboard default | `GET /api/dashboard` | 9 | 23,8 | **26,7** | 29,0 | 200 | 15.853 B |
| Dashboard terfilter | `GET /api/dashboard?channel=Google+Ads&from=2026-12-01&to=2026-12-10` | 9 | 21,1 | 22,5 | 25,3 | 200 | 4.871 B |
| Laporan keseluruhan | `GET /api/reports/overview` | 9 | 15,3 | 27,3 | 30,2 | 200 | 9.273 B |
| Laporan per kampanye (Always-On) | `GET /api/reports/campaign/257cd1ea-…` | 9 | 18,2 | 20,3 | 29,7 | 200 | 48.762 B |
| Ekspor overview | `GET /api/reports/overview/export` | 9 | 16,9 | 23,7 | 25,5 | 200 | 1.420 B |
| Ekspor kampanye | `GET /api/reports/campaign/257cd1ea-…/export` | 9 | 19,6 | 21,4 | 24,9 | 200 | 7.745 B |
| Sesi pengguna | `GET /api/auth/me` | 9 | 13,7 | 16,0 | 17,4 | 200 | 206 B |
| Login (termasuk hashing PBKDF2) | `POST /api/auth/login` | 9 | 200,6 | 226,9 | 253,4 | 200 | — |

**NFR dashboard < 3 detik: terpenuhi** — respons API terlambat median **26,7 ms** (≈0,03 dtk), jauh di bawah target. Halaman dashboard di browser juga memuat data dari endpoint ini dan grafik Recharts; smoke Playwright tidak menunjukkan error.

### 5.2 Analisis 1.000 Baris End-to-End

| Tahap | Hasil |
|---|---|
| Kampanye sementara | Dibuat via API (nama "Bench 1000 Baris (sementara)", klien "Bench NFR") |
| CSV uji | 70.053 byte, 1.000 baris harian unik + header |
| Impor CSV (`POST /api/performance/import/commit`, `overwrite=true`) | `200` dalam **457,2 ms** — "1000 baris valid berhasil disimpan (1000 baru, 0 ditimpa); 0 baris tidak valid dilewati." |
| Analisis (`POST /api/analysis/run`, 3×) | `200` tiap run — "Analisis selesai: 1000 baris diproses, 70 anomali ditemukan."; totals `campaigns_requested: 1`, `campaigns_analyzed: 1`, `campaigns_insufficient: 0`, `records_analyzed: 1000`, `anomalies_found: 70` |
| Waktu analisis | min **1.199,8 ms**, median **1.255,4 ms** (≈1,26 dtk), max **1.725,2 ms** |
| Pembersihan | `benchmark_campaign_removed: true`; seed kembali 10 kampanye / 455 baris / 455 deteksi / 37 anomali |

**NFR analisis 1.000 baris < 10 detik: terpenuhi** — median end-to-end via API **1,26 dtk** (≈8× lebih cepat dari target). Run sebelumnya pada mesin yang sama memberi dashboard median 16,9 ms dan analisis median 1,07 dtk; keduanya tetap jauh di bawah ambang.

## 6. Verifikasi Frontend

- **Typecheck**: `tsc -b --pretty false` exit `0` (23 Des 2026).
- **Build produksi**: `vite build` exit `0` dalam 3,11 dtk; `dist/assets/index-K-2fAA1q.js` 962,17 kB (gzip 269,78 kB) dan `index-Bkl2dyso.css` 64,72 kB (gzip 14,19 kB); hanya peringatan ukuran chunk > 500 kB (catatan optimasi code-splitting, bukan kegagalan).
- **Smoke browser (Playwright MCP, Chromium)**, data seed bersih, tanpa mutasi data:
  - Login tombol demo Admin (`admin@monitor.local` / `Admin123!`) → Dashboard Admin; login Marketing Staff (`staff@monitor.local` / `Staff123!`) → Dashboard Marketing; tidak ada console error.
  - Dashboard default seed bersih: periode 21 Nov–20 Des 2026 (30 hari), **8 kampanye aktif**, total biaya **Rp1.406.579.000** (+24,6%), **15.968 konversi** (+23,9%), **13 anomali aktif**, 260 baris data, 434.716 klik, 25.996.313 impresi; badge **Data Dummy** tampil; tanpa overflow horizontal di 1440px.
  - Pemisahan UI role Admin vs Marketing Staff terverifikasi di desktop 1440px dan mobile 390px — ringkasan dashboard, sidebar/drawer, kop role, CTA halaman, halaman "Akses Ditolak" kontekstual, aksi kampanye, dan judul/tab laporan (detail di §7.6).
  - `/laporan` pada viewport 390px untuk Admin (tab Ringkasan Keseluruhan & Laporan per Kampanye) dan Staff (hanya Laporan per Kampanye) berjalan tanpa overflow; tab memakai roving `tabIndex` dan navigasi keyboard.
  - `/input-performa?tab=csv` untuk Staff pada 390px: tab Impor CSV aktif, tombol "Unduh Contoh CSV" dan input pilih berkas tampil; `scrollWidth == innerWidth == 390`; screenshot bukti `43-staff-input-performa-csv-mobile-390.png`.
  - Verifikasi mobile laporan sebelumnya juga mencakup 360px dan 320px tanpa overflow horizontal (tab "Keseluruhan"/"Per Kampanye" berlabel pendek).

## 7. Bukti E2E (`docs/evidence/`)

Total **48 file** (8,65 MB): 43 screenshot bernomor + `41b` + 4 CSV ekspor. Pengujian E2E dijalankan interaktif dengan Playwright MCP terhadap layanan lokal; tidak ada skrip E2E otomatis yang di-commit. Peta skenario ke T-01..T-15 ada di [`PRD_TRACEABILITY.md`](PRD_TRACEABILITY.md).

### 7.1 Screenshot

| File | Isi yang dibuktikan |
|---|---|
| `01-dashboard-admin-1440.png` | Dashboard setelah login Admin; kartu ringkasan, grafik tren, tabel kampanye, panel peringatan, badge Data Dummy. |
| `02-dashboard-filter-1440.png` | Dashboard dengan filter kanal/periode aktif (grafik & tabel menyesuaikan). |
| `03-dashboard-mobile-390.png` | Tampilan mobile dashboard (390px) tanpa overflow; nav ringkas. |
| `04-dashboard-mobile-drawer-390.png` | Drawer navigasi mobile terbuka (fokus, overlay, tautan menu). |
| `05-campaign-form-validation-1440.png` | Form Tambah Kampanye dengan error validasi per field (tanggal selesai, budget, dsb.). |
| `06-campaign-form-duplicate-1440.png` | Form kampanye dengan pesan duplikat nama-per-klien (`409 campaign_exists`). |
| `07-campaign-delete-confirm-1440.png` | Dialog konfirmasi hapus kampanye (menyebut dampak cascade). |
| `08-campaigns-list-1440.png` | Daftar kampanye setelah tambah/ubah, dengan pencarian & filter; tombol mutasi hanya untuk Admin. |
| `09-user-form-duplicate-1440.png` | Form pengguna dengan error email duplikat (`409 email_taken`). |
| `10-user-form-self-1440.png` | Form edit akun Admin sendiri; role tidak dapat diturunkan (`cannot_demote_self`). |
| `11-users-page-1440.png` | Halaman Kelola Pengguna (daftar pengguna, tombol tambah/ubah) khusus Admin. |
| `12-staff-access-denied-1440.png` | Halaman "Akses Ditolak" saat Staff membuka halaman Admin. |
| `13-staff-reports-default-1440.png` | Login Staff diarahkan ke `/laporan`; hanya tab "Laporan per Kampanye" yang tersedia (tanpa tab keseluruhan). |
| `14-manual-input-validation-1440.png` | Form Input Manual dengan error validasi (klik > impresi, angka negatif, dsb.). |
| `15-manual-input-saved-1440.png` | Input Manual berhasil disimpan (201) + metrik turunan tampil. |
| `16-manual-input-overwrite-confirm-1440.png` | Dialog konfirmasi timpa saat input tanggal yang sudah ada (`duplicate_record` → timpa). |
| `17-csv-preview-valid-invalid-1440.png` | Pratinjau CSV: ringkasan baris valid/tidak valid dan alasan per baris. |
| `18-csv-preview-invalid-only-1440.png` | Pratinjau CSV saat seluruh baris tidak valid (tidak dapat disimpan). |
| `19-csv-commit-result-1440.png` | Hasil commit CSV: jumlah tersimpan, dilewati, dan daftar baris tidak valid. |
| `20-csv-preview-overwrite-1440.png` | Pratinjau CSV dengan opsi timpa aktif (baris duplikat ditandai akan ditimpa). |
| `21-analysis-form-1440.png` | Halaman Analisis AI: pilih kampanye/semua + rentang tanggal, info minimal 14 hari. |
| `22-analysis-result-1440.png` | Hasil analisis AI: skor, severity, alasan, saran per anomali + ringkasan. |
| `23-analysis-insufficient-data-1440.png` | Analisis dengan data < 14 hari → status "Data Belum Cukup", tanpa hasil. |
| `24-analysis-ai-unavailable-1440.png` | Layanan AI dimatikan → pesan kegagalan + tombol "Coba lagi" (API `503 ai_unavailable`). |
| `25-analysis-retry-success-1440.png` | Setelah layanan AI dihidupkan, klik "Coba lagi" → analisis berhasil. |
| `26-campaign-detail-staff-1440.png` | Detail kampanye untuk Staff: metrik, grafik, daftar anomali dengan editor tindak lanjut. |
| `27-anomaly-followup-reviewing-1440.png` | Anomali diubah ke status "Sedang Ditinjau" dengan catatan. |
| `28-anomaly-deeplink-highlight-1440.png` | Deep link `?anomali=<detectionId>` menyorot kartu anomali yang dituju. |
| `29-staff-campaign-report-1440.png` | Laporan per kampanye untuk Staff (ringkasan, grafik, daftar anomali, detail harian). |
| `30-staff-report-daily-data-1440.png` | Toggle "Tampilkan Data Harian" pada laporan per kampanye. |
| `31-staff-campaign-report-alwayson-1440.png` | Laporan per kampanye Always-On (hasil setelah data terisi; beberapa anomali terbuka/selesai). |
| `32-admin-reports-overview-1440.png` | Halaman laporan Admin: tab "Ringkasan Keseluruhan" + tab "Laporan per Kampanye". |
| `33-admin-overview-filtered-1440.png` | Laporan keseluruhan dengan filter periode/kanal/klien aktif. |
| `34-admin-campaign-report-from-tab-1440.png` | Pindah ke tab "Laporan per Kampanye" dari laporan Admin. |
| `35-admin-campaign-report-from-overview-row-1440.png` | Tombol "Laporan Kampanye" pada baris overview membawa ke tab kampanye dengan kampanye terpilih. |
| `36-admin-campaign-detail-readonly-1440.png` | Detail kampanye untuk Admin: kartu anomali read-only (tanpa editor tindak lanjut). |
| `37-admin-overview-export-toast-1440.png` | Toast sukses ekspor CSV laporan overview default + nama file. |
| `38-admin-reports-overview-mobile-390.png` | Laporan keseluruhan versi mobile 390px: kartu ringkasan & tab tanpa overflow. |
| `39-admin-reports-overview-table-mobile-390.png` | Tabel rincian laporan mobile 390px dalam `.table-scroll` (tanpa overflow halaman). |
| `40-admin-campaign-report-mobile-390.png` | Laporan per kampanye mobile 390px (Always-On) tanpa overflow. |
| `41-admin-campaign-report-anomalies-mobile-390.png` | Daftar anomali laporan per kampanye versi mobile 390px. |
| `41b-admin-campaign-report-daily-mobile-390.png` | Tabel data harian laporan per kampanye versi mobile 390px (toggle aktif). |
| `42-staff-input-performa-mobile-390.png` | Halaman Input Performa Staff versi mobile 390px, tab "Input Manual". |
| `43-staff-input-performa-csv-mobile-390.png` | Halaman Input Performa Staff versi mobile 390px, tab "Impor CSV" (diambil ulang setelah reseed; tombol unduh contoh & pilih berkas tampil). |

### 7.2 CSV Ekspor

Semua CSV ber-BOM UTF-8, dipisahkan koma, diunduh dengan nama file dari `Content-Disposition`:

| File | Baris data | Ukuran | Kolom | Isi |
|---|---:|---:|---:|---|
| `29-staff-campaign-report-export.csv` | 44 | 5.767 B | 17 | Ekspor laporan per kampanye (Gen Z, seluruh periode setelah 4 baris CSV contoh ditambahkan saat E2E). |
| `30-staff-campaign-report-export-filtered.csv` | 10 | 1.298 B | 17 | Ekspor laporan per kampanye dengan filter tanggal 1–10 Des 2026. |
| `32-admin-overview-export-filtered.csv` | 2 | 437 B | 13 | Ekspor overview Admin terfilter (2 kampanye sesuai filter). |
| `35-admin-overview-export-default.csv` | 10 | 1.415 B | 13 | Ekspor overview Admin default 10 kampanye. |

Header kolom:

- **Laporan per kampanye (17 kolom)**: `tanggal, biaya_rp, impresi, klik, konversi, ctr_persen, cpc_rp, cpa_rp, conversion_rate_persen, status_anomali, skor_anomali, tingkat_keparahan, alasan, saran_evaluasi, status_tindak_lanjut, catatan_tindak_lanjut, dianalisis_pada`.
- **Laporan keseluruhan (13 kolom)**: `nama_kampanye, klien, kanal, status_kampanye, status_monitoring, hari_data, biaya_periode_rp, konversi_periode, klik_periode, impresi_periode, anomali_periode, anomali_terbuka, terakhir_dianalisis`.

### 7.3 Catatan Penting tentang Angka di Evidence

- Screenshot **01–42** diambil pada sesi E2E saat `data/app.db` sudah termutasi oleh pengujian (misalnya data contoh CSV menambah 4 baris untuk Gen Z menjadi 44 baris dengan tanggal s.d. 24 Des 2026, sehingga periode default tampil 25 Nov–24 Des 2026 dan ringkasan overview bisa berbeda dari seed). File **43** diambil ulang setelah `.env`/reseed.
- Angka **seed bersih** yang menjadi acuan dokumentasi (setelah `python scripts/bootstrap.py --reseed`) adalah: dashboard default 21 Nov–20 Des 2026, 8 kampanye aktif, biaya Rp1.406.579.000, 15.968 konversi, 13 anomali aktif, 260 baris; overview 10 kampanye (3 normal, 7 anomali), 25 anomali periode, 13 terbuka; total seed 10 kampanye, 4 kanal, 455 baris, 455 deteksi, 37 anomali (`done` 23 / `reviewing` 7 / `new` 7).
- Bila data E2E/benchmark mengubah `data/app.db`, jalankan `python scripts/bootstrap.py --reseed` sebelum demo atau pengambilan bukti baru.
- **Artefak otomasi CSS**: pada Playwright, animasi transisi `.btn`/toast dapat tertahan di `currentTime 0`; sebelum screenshot, panggil `document.getAnimations().forEach(a => a.finish())`. Ini hanya artefak otomasi, bukan bug produk.

### 7.4 Ringkasan Sesi E2E Interaktif

Skenario yang dijalankan dan lulus pada sesi E2E (Playwright MCP, Chromium):

- Login: validasi field, kredensial salah (pesan Indonesia), tombol isi akun demo, redirect Admin → dashboard dan Staff → laporan per kampanye; logout.
- Dashboard: kartu ringkasan, grafik tren, tabel kampanye, panel peringatan, filter periode/kanal, empty/error state, tampilan mobile 390px + drawer navigasi.
- Kampanye (Admin): tambah, validasi per field, duplikat nama-per-klien, ubah, pencarian/filter, hapus dengan konfirmasi cascade.
- Pengguna (Admin): tambah, email duplikat, ubah nama/role/password, Admin mengubah akun sendiri tanpa menurunkan role, Staff ditolak (menu hilang + halaman "Akses Ditolak").
- Input performa (Staff): input manual + validasi + simpan + konfirmasi timpa; impor CSV contoh (3 baris valid/3 tidak valid), pratinjau, commit, unggah ulang duplikat, lalu timpa 4 baris; Admin ditolak.
- Analisis AI (Staff): sukses untuk data ≥ 14 hari; `insufficient_data` untuk 5 hari; simulasi layanan AI mati → pesan "Layanan AI tidak dapat dihubungi" + tombol "Coba lagi" (API langsung `503 ai_unavailable` ±2,2 dtk) → AI dihidupkan → "Coba lagi" sukses; dashboard/input/CRUD tetap berjalan saat AI mati.
- Tindak lanjut (Staff): ubah status `new` → `reviewing` → `done` + catatan, validasi role; deep link `?anomali=<id>` menyorot kartu; Admin hanya read-only.
- Laporan & ekspor: laporan per kampanye Staff (44 baris dan 10 baris terfilter), laporan overview Admin (default 10 baris & terfilter 2 baris), pindah tab via tombol keyboard (ArrowLeft/Right/Home/End), tombol "Laporan Kampanye" dari baris overview, toast ekspor, tampilan mobile 390/360/320px tanpa overflow.

### 7.5 Verifikasi Redesign UI (23 Des 2026)

Redesign visual (palet putih/light gray + deep navy `#111827` + aksen ungu `#7257e8`, font Inter Variable + JetBrains Mono Variable) hanya menyentuh tampilan; logika bisnis, API, model AI, dan data dummy tetap. Verifikasi ulang:

- **Visual & layout**: seluruh halaman (Login, Dashboard, Kampanye, Detail Kampanye, Input Performa Manual/CSV, Analisis AI + hasil, Laporan Overview/per Kampanye, Kelola Pengguna, Akses Ditolak, 404) diperiksa untuk role Admin dan Marketing Staff di 1440px, 1024px, 768px, 390px, dan 360px — `document.documentElement.scrollWidth === window.innerWidth` di semua kombinasi; tidak ada error console/pageerror.
- **Fungsional (smoke E2E)**: login kedua role; filter & reset dashboard; tambah/validasi/ubah/hapus kampanye via modal; tambah/ubah pengguna; input manual + dialog timpa; pratinjau & simpan CSV contoh (4 valid, 2 dilewati); jalankan Analisis AI dan tampilkan hasil; simpan tindak lanjut anomali + deep link `?anomali=`; ekspor CSV laporan per kampanye & keseluruhan; drawer navigasi mobile; modal bottom-sheet mobile.
- **Bug yang ditemukan & diperbaiki saat verifikasi**: (1) modal ter-clip karena `position: fixed` terjebak di dalam ancestor ber-transform (`page-enter`) → `Modal` memakai portal ke `document.body` dan `page-enter` tidak lagi mempertahankan transform; (2) overflow horizontal 31px di halaman login mobile akibat grid demo tanpa `grid-cols-1`; (3) tabel "Rincian per Kampanye" meluber 222px di 1440px sehingga kolom Aksi tersembunyi → kelas `.data-dense` + `min-w-[1040px]`; (4) header kartu "Hasil Analisis AI" berdesakan dengan kotak metadata → metadata dipindah ke baris ringkas di bawah judul.
- **Otomatis (catatan historis 23 Des 2026, sebelum pemisahan role)**: `pytest services/api/tests services/ai/tests` → 67 passed; setelah penambahan 19 test RBAC di §3.6 menjadi **86 passed** (61 API + 25 AI); lalu penambahan 4 test pendaftaran mandiri menjadi **90 passed** (65 API + 25 AI). `tsc -b` exit 0; `vite build` sukses; `impeccable detect --json --changed` → tidak ada temuan.
- Catatan: screenshot evidence 01–43 di `docs/evidence/` diambil sebelum redesign visual dan tetap menjadi bukti fungsional; angka seed bersih di Bagian 7.3 tidak berubah. Setelah sesi smoke E2E ini `data/app.db` di-reseed kembali ke seed bersih (455 baris, 37 anomali).

### 7.6 Verifikasi Pemisahan Fungsi Admin vs Marketing Staff (23 Des 2026)

Verifikasi dilakukan dengan login/logout terpisah untuk akun Admin (`admin@monitor.local`) dan Marketing Staff (`staff@monitor.local`) terhadap layanan lokal, tanpa submit form mutasi sehingga `data/app.db` tetap pada seed bersih (4 pengguna, 10 kampanye, 455 baris, 455 deteksi, 37 anomali: `done` 23 / `reviewing` 7 / `new` 7). Screenshot sesi verifikasi ini bersifat sementara (folder temp, tidak di-commit).

| Area | Admin (desktop 1440 & mobile 390) | Marketing Staff (desktop 1440 & mobile 390) |
|---|---|---|
| Dashboard | Judul "Dashboard Admin"; kartu Kampanye Aktif 8, Total Biaya Rp1.406.579.000, Anomali Aktif 13, Pengguna Terdaftar 4; panel Peringatan Terbuka (catatan read-only), Aktivitas Analisis Tim, Tim & Kewenangan Role, Status Kampanye; CTA Laporan Keseluruhan & Kelola Pengguna; tidak ada CTA Input Performa/Analisis AI | Judul "Dashboard Marketing"; kartu Total Biaya Rp1.406.579.000, Total Konversi 15.968, Anomali Aktif 13, Siap Dianalisis 10/10; Rekomendasi AI Terbaru + saran, Kesiapan Analisis AI, Status Kampanye; CTA Input Performa & Analisis AI; tanpa panel aktivitas tim/admin |
| Navigasi & kop | Sidebar/drawer "Ruang Admin": Pemantauan Sistem (Dashboard, Kampanye, Laporan) + Administrasi (Kelola Pengguna); breadcrumb "Ruang Admin › …"; chip "Admin" + "Data Dummy" di header | Sidebar/drawer "Ruang Marketing": Pemantauan (Dashboard, Kampanye) + Operasional Harian (Input Performa, Analisis AI) + Laporan (Laporan); breadcrumb "Ruang Marketing › …"; chip "Marketing" + "Data Dummy" di header; tanpa Kelola Pengguna |
| Halaman terlarang | `/input-performa` & `/analisis` → "Akses Ditolak" kontekstual Admin (penjelasan kewenangan Marketing Staff) + tautan "Laporan Keseluruhan"; tanpa tautan "Buka Analisis AI" | `/pengguna` → "Akses Ditolak" kontekstual Staff (penjelasan kewenangan Admin) + tautan "Buka Analisis AI"; tanpa tautan "Laporan Keseluruhan" |
| Kampanye | `/kampanye` menampilkan Tambah Kampanye, 10 Edit, 10 Hapus; detail kampanye: aksi hanya Edit Kampanye + Laporan, badge "Hanya lihat" dan catatan read-only, tanpa Simpan Tindak Lanjut/CTA analisis; catatan grafik menjelaskan analisis dijalankan Marketing Staff | `/kampanye` tanpa Tambah/Edit/Hapus; detail kampanye: CTA Input Performa, Analisis AI, Laporan, editor Simpan Tindak Lanjut, tanpa "Hanya lihat"; catatan grafik mengarahkan ke menu Analisis AI |
| Pengguna | `/pengguna` memuat deskripsi "Halaman khusus Admin", copy cakupan per role akurat (tanpa klaim "Akses penuh sistem"), modal edit menampilkan hint batas kewenangan Admin vs Marketing Staff | Tidak dapat membuka halaman (lihat halaman terlarang) |
| Laporan | Judul "Laporan" dengan dua tab: Ringkasan Keseluruhan & Laporan per Kampanye; konten overview tampil lengkap | Judul "Laporan per Kampanye" dengan satu tab; form pilih kampanye tersedia |
| Operasional | Tidak tersedia (route guard + API 403) | `/input-performa` menampilkan tab Input Manual & Impor CSV dengan form; `/analisis` menampilkan form + tombol Jalankan Analisis |
| Mobile 390px | Header: tombol menu, ikon logo (teks logo tersembunyi), chip "Admin", badge "Data Dummy"; tanpa overflow horizontal di dashboard, drawer, pengguna, halaman ditolak | Header: tombol menu, ikon logo, chip "Marketing", badge "Data Dummy"; tanpa overflow horizontal di dashboard, drawer, kampanye, detail kampanye |

Verifikasi live API terhadap layanan berjalan (tanpa mutasi data):

- Tanpa token → `401 not_authenticated` pada `/api/performance/sample-csv`.
- Admin → `403 forbidden` pada `GET /api/performance/sample-csv`; Staff → `200` pada endpoint yang sama.
- Staff → `403 forbidden` pada `GET /api/users`, `GET /api/reports/overview`, `GET /api/reports/overview/export`; Admin → `200` untuk ketiganya.
- Endpoint baca bersama (`GET /api/dashboard`, `GET /api/detections?only_anomalies=false&limit=6`, `GET /api/meta/options`) → `200` untuk Admin maupun Staff.
- Jumlah data setelah verifikasi tidak berubah: 4 pengguna, 10 kampanye, 455 baris performa, 455 deteksi, 37 anomali (`done` 23 / `reviewing` 7 / `new` 7).

### 7.7 Verifikasi Pendaftaran Mandiri (24 Des 2026)

Verifikasi dilakukan terhadap layanan lokal (`http://127.0.0.1:5173`, API `:8000`, AI `:8001`) memakai dua akun uji baru (`rina.daftar.<stamp>@uji.local` desktop 1440px, `budi.daftar.<stamp>@uji.local` mobile 390px) yang kemudian dihapus dengan `python scripts/bootstrap.py --reseed --skip-frontend --skip-evaluate` sehingga `data/app.db` kembali ke seed bersih (4 pengguna, 10 kampanye, 455 baris, 455 deteksi, 37 anomali). Screenshot sesi ini bersifat sementara (folder temp, tidak di-commit).

| Pemeriksaan | Hasil (desktop 1440px & mobile 390px) |
|---|---|
| Mode masuk | Tombol "Daftar sebagai Marketing Staff" tampil; daftar akun demo hanya tampil di mode masuk; tanpa overflow horizontal (`scrollWidth === innerWidth`). |
| Mode daftar | Form nama lengkap, email, kata sandi, konfirmasi kata sandi; **tanpa** pilihan role; kartu info "Role akun baru: Marketing Staff" + penjelasan akses Admin dikelola Admin; tombol "Buat akun & masuk" dan tautan "Masuk di sini"; tanpa akun demo; tanpa overflow. |
| Validasi klien | Nama 1 karakter → "Nama lengkap minimal 2 karakter."; email tidak valid → "Format email tidak valid."; sandi 6 karakter → "Kata sandi minimal 8 karakter."; konfirmasi berbeda → "Konfirmasi kata sandi tidak cocok." |
| Validasi server | Mendaftar dengan `admin@monitor.local` → `409 email_taken`, tampil "Pendaftaran gagal" + "Email sudah digunakan oleh akun lain." |
| Registrasi sukses | `201`, langsung diarahkan ke `/` berjudul "Dashboard Marketing"; token & user (`role: marketing_staff`, `role_label: Marketing Staff`) tersimpan di `localStorage`; header menampilkan chip role + badge "Data Dummy" dan navigasi Ruang Marketing (Dashboard, Kampanye, Input Performa, Analisis AI, Laporan) tanpa menu Kelola Pengguna. |
| Login ulang & RBAC | Logout → login ulang dengan akun baru sukses sebagai Marketing Staff. `/input-performa` dapat diakses (tab Input Manual & Impor CSV, form tersedia). `/pengguna` menampilkan "Akses Ditolak" kontekstual Staff dengan tautan "Buka Analisis AI". |
| Sisi Admin | Login Admin → `/pengguna` menampilkan 5 pengguna termasuk pendaftar baru dengan role Marketing Staff; deskripsi halaman menyebut pengguna dapat mendaftar sendiri sebagai Marketing Staff. |
| Mobile 390px | Login, mode daftar, Dashboard Marketing, `/input-performa`, `/pengguna` (Akses Ditolak), drawer navigasi Ruang Marketing, dan logout kembali ke `/login` tanpa overflow horizontal; `scrollWidth === 390` di semua halaman. |
| Data dummy | Setelah verifikasi, dijalankan `--reseed`: 4 pengguna, 10 kampanye, 455 baris, 455 deteksi, 37 anomali (`new` 7 / `reviewing` 7 / `done` 23). |

## 8. Keterbatasan Pengujian

- E2E browser dijalankan interaktif melalui Playwright MCP; belum ada pipeline CI yang menjalankan ulang skrip E2E otomatis.
- Migration Supabase (`supabase/migrations/`) adalah artefak jalur produksi dan **belum dieksekusi** terhadap proyek Supabase/PostgreSQL sungguhan; seluruh test dan benchmark berjalan pada runtime lokal FastAPI + SQLite.
- Benchmark NFR diukur via loopback pada satu mesin pengembangan; bukan uji beban multi-pengguna atau jaringan nyata.
- Test 1.000 baris menguji batas atas analisis per panggilan (`AI_MAX_ROWS=5000`); dataset seed hanya 455 baris.
