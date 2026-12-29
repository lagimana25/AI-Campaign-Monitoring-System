# Keterlacakan PRD (PRD Traceability) — AI Campaign Monitoring System

Dokumen ini memetakan kebutuhan PRD **AI Campaign Monitoring System v1.0** (FR-01 s.d. FR-06, matriks hak akses Bagian 6, non-fungsional, spesifikasi AI Bagian 10, skenario T-01 s.d. T-15) ke **implementasi lokal aktif** (React + TypeScript + LocalStorage + Web Worker, tanpa backend), test otomatis Node, dan bukti E2E. Detail verifikasi di [`TESTING.md`](TESTING.md); arsitektur di [`ARCHITECTURE.md`](ARCHITECTURE.md); alur di [`SYSTEM_FLOW.md`](SYSTEM_FLOW.md); evaluasi model di [`MODEL_EVALUATION.md`](MODEL_EVALUATION.md).

> Seluruh data, akun, dan angka adalah **data dummy**. Runtime aktif: aplikasi statis di browser. Backend lama (`services/`, `supabase/`, skrip Python/Node) dipertahankan sebagai referensi historis dan tidak dipakai runtime web.

## 1. Ringkasan Status

| Area | Status | Keterangan |
|---|---|---|
| FR-01 Login & sesi | Terpenuhi | Token HMAC-SHA256 (480 menit) via Web Crypto, PBKDF2-HMAC-SHA256 240.000 iterasi, role `admin`/`marketing_staff`, `RequireAuth` + `RoleRoute` + halaman "Akses Ditolak", menu role-aware, pendaftaran mandiri (selalu `marketing_staff`, auto-login). |
| FR-02 Dashboard | Terpenuhi | Ringkasan, grafik tren, filter periode/kanal, status kampanye, peringatan/rekomendasi; konten berbeda Admin vs Marketing Staff. |
| FR-03 Kelola kampanye (Admin) | Terpenuhi | CRUD, pencarian/filter, validasi, keunikan nama per klien, konfirmasi hapus + cascade. |
| FR-04 Input performa (Staff) | Terpenuhi | Input manual + impor CSV (pratinjau valid/tidak valid, validasi, konfirmasi timpa, metrik turunan, unduh contoh CSV). |
| FR-05 Analisis AI (Staff) | Terpenuhi | Isolation Forest TypeScript di Web Worker, per kampanye/semua/rentang tanggal, minimal 14 hari, alasan + saran, all-or-nothing + fallback thread. |
| FR-06 Laporan & tindak lanjut | Terpenuhi | Laporan per kampanye (semua login) & keseluruhan (Admin), filter, ekspor CSV, status tindak lanjut + catatan, deep link anomali. |
| Matriks hak akses Bagian 6 | Terpenuhi | Ditegakkan di layanan lokal (`requireAdmin`/`requireStaff`) dan dicerminkan di UI; `tests/rbac.test.ts` + `auth/users/campaigns/performance/reports/detections` test. |
| Pemisahan fungsi Admin vs Staff | Terpenuhi | Dashboard terpisah, ruang kerja "Ruang Admin"/"Ruang Marketing", kartu anomali read-only untuk Admin, halaman Akses Ditolak kontekstual, laporan role-aware, sample CSV khusus Staff. |
| Pendaftaran mandiri | Terpenuhi | Mode daftar di `/login`, `api.register()` publik, auto-login, validasi Indonesia, email duplikat `409 email_taken`, role Admin hanya dari seed/promosi Admin. |
| Cadangan/restore/reset lokal | Terpenuhi | Kartu Admin di Dashboard: unduh JSON, pulihkan tervalidasi (maks 10 MB), reset seed, `requires_relogin`; `tests/backup.test.ts`. |
| NFR kinerja | Terpenuhi | Operasi lokal sinkron + analisis di Web Worker; UI tetap responsif; seed ±0,4 MB; E2E 1440px & 390px tanpa overflow/console error. Benchmark backend lama (dashboard 26,7 ms; analisis 1.000 baris 1,26 dtk) menjadi referensi historis. |
| Keandalan saat AI gagal | Terpenuhi | `503 ai_unavailable` tanpa menulis data; fitur lain tetap jalan; tombol "Coba lagi"; fallback thread bila Worker tidak tersedia. |
| Pengujian | Lulus | **91 test Node lulus** (15 suite, 13 berkas), typecheck exit 0, build produksi sukses, E2E Admin & Staff 25 Des 2026. |
| Backend lama & Supabase | Artefak | `services/`, `supabase/`, Docker, skrip lama tidak dipakai runtime web; 90 test Python tetap tersimpan sebagai referensi. |

## 2. Keterlacakan Kebutuhan Fungsional (FR-01 s.d. FR-06)

| Kode | Kebutuhan PRD | Implementasi utama | Test otomatis (`apps/web/tests`) | Bukti E2E / dokumen | Status |
|---|---|---|---|---|---|
| **FR-01** | Login/logout, sesi aman, menu/halaman dibatasi per role; pendaftaran mandiri sebagai Marketing Staff | [`LoginPage.tsx`](../apps/web/src/pages/LoginPage.tsx), [`AuthProvider.tsx`](../apps/web/src/auth/AuthProvider.tsx), [`guards.tsx`](../apps/web/src/auth/guards.tsx), [`AppShell.tsx`](../apps/web/src/components/AppShell.tsx), [`AccessDeniedPage.tsx`](../apps/web/src/pages/AccessDeniedPage.tsx); [`local/auth.ts`](../apps/web/src/lib/local/auth.ts), [`crypto.ts`](../apps/web/src/lib/local/crypto.ts), [`session.ts`](../apps/web/src/lib/local/session.ts), [`storage.ts`](../apps/web/src/lib/local/storage.ts) | `auth.test.ts` (10), `rbac.test.ts` (5), `users.test.ts` (8) | E2E login Admin/Staff & tombol demo; Staff buka `/pengguna` → "Akses Ditolak"; reset dengan akun tak ada di seed → redirect `/login`; `TESTING.md` §5 | Terpenuhi |
| **FR-02** | Dashboard: ringkasan, tren biaya & konversi, filter periode/kanal, status kampanye, peringatan/rekomendasi sesuai role | [`DashboardPage.tsx`](../apps/web/src/pages/DashboardPage.tsx), [`PerformanceChart.tsx`](../apps/web/src/components/PerformanceChart.tsx), [`StatCard.tsx`](../apps/web/src/components/StatCard.tsx), [`SeriesTable.tsx`](../apps/web/src/components/SeriesTable.tsx); [`local/dashboard.ts`](../apps/web/src/lib/local/dashboard.ts), [`local/detections.ts`](../apps/web/src/lib/local/detections.ts) | `dashboard.test.ts` (3), `detections.test.ts` (3), `rbac.test.ts` (5) | Screenshot `dashboard-admin-1440/390`, `dashboard-staff-1440/390`; ringkasan seed bersih 8 aktif / Rp1.406.579.000 / 15.968 konversi / 13 anomali aktif | Terpenuhi |
| **FR-03** | Admin mengelola kampanye: tambah, ubah, hapus dengan konfirmasi, pencarian/filter, validasi, hapus cascade | [`CampaignsPage.tsx`](../apps/web/src/pages/CampaignsPage.tsx), [`CampaignDetailPage.tsx`](../apps/web/src/pages/CampaignDetailPage.tsx), [`CampaignFormModal.tsx`](../apps/web/src/components/CampaignFormModal.tsx), [`campaignForm.ts`](../apps/web/src/lib/campaignForm.ts); [`local/campaigns.ts`](../apps/web/src/lib/local/campaigns.ts), [`local/validate.ts`](../apps/web/src/lib/local/validate.ts) | `campaigns.test.ts` (8), `rbac.test.ts` (5) | E2E Admin tambah/edit/hapus "E2E Test Campaign" + toast; CSR non-Admin ditolak `403` | Terpenuhi |
| **FR-04** | Marketing Staff input harian manual atau impor CSV: unduh contoh, pratinjau, validasi non-negatif & `clicks <= impressions`, konfirmasi timpa, metrik turunan | [`PerformanceInputPage.tsx`](../apps/web/src/pages/PerformanceInputPage.tsx), [`ManualEntryTab.tsx`](../apps/web/src/components/performance/ManualEntryTab.tsx), [`CsvImportTab.tsx`](../apps/web/src/components/performance/CsvImportTab.tsx); [`local/performance.ts`](../apps/web/src/lib/local/performance.ts), [`local/files.ts`](../apps/web/src/lib/local/files.ts) | `performance.test.ts` (12), `rbac.test.ts` (5) | E2E input manual Gen Z 21 Des (DB 455→456), unduh contoh `contoh-performa-*.csv`, pratinjau, simpan 4 baris valid + 2 dilewati (klik melebihi impressi, biaya negatif); screenshot `manual-entry-saved-1440`, `csv-import-preview-1440`, `csv-import-done-1440` | Terpenuhi |
| **FR-05** | Marketing Staff jalankan analisis Isolation Forest per kampanye/semua, minimal 14 hari, skor/severity/alasan/saran, tahan kegagalan | [`AnalysisPage.tsx`](../apps/web/src/pages/AnalysisPage.tsx), [`AnalysisResult.tsx`](../apps/web/src/components/AnalysisResult.tsx), [`ModelInfoCard.tsx`](../apps/web/src/components/ModelInfoCard.tsx); [`local/analysis.ts`](../apps/web/src/lib/local/analysis.ts), [`local/ai/detector.ts`](../apps/web/src/lib/local/ai/detector.ts), [`ai/evaluation.ts`](../apps/web/src/lib/local/ai/evaluation.ts), [`ai/worker.ts`](../apps/web/src/lib/local/ai/worker.ts), [`ai/bridge.ts`](../apps/web/src/lib/local/ai/bridge.ts) | `ai.test.ts` (9), `ai-worker.test.ts` (5), `analysis.test.ts` (6), `rbac.test.ts` (5) | E2E `/analisis?kampanye=<genZ>`: worker `assets/worker-*.js`, 41 baris / 3 anomali, tanpa request API; `ModelInfoCard` Recall 100,0%; screenshot `analysis-result-1440/390`; [`MODEL_EVALUATION.md`](MODEL_EVALUATION.md) | Terpenuhi |
| **FR-06** | Laporan per kampanye & keseluruhan dengan filter & ekspor CSV; tindak lanjut anomali + catatan; judul/editor role-aware | [`ReportsPage.tsx`](../apps/web/src/pages/ReportsPage.tsx), [`OverviewReportTab.tsx`](../apps/web/src/components/reports/OverviewReportTab.tsx), [`CampaignReportTab.tsx`](../apps/web/src/components/reports/CampaignReportTab.tsx), [`AnomalyCard.tsx`](../apps/web/src/components/AnomalyCard.tsx), [`CampaignDetailPage.tsx`](../apps/web/src/pages/CampaignDetailPage.tsx); [`local/detections.ts`](../apps/web/src/lib/local/detections.ts), [`local/reports.ts`](../apps/web/src/lib/local/reports.ts) | `detections.test.ts` (3), `reports.test.ts` (8), `rbac.test.ts` (5) | E2E Admin filter kanal Google Ads + ekspor `laporan-keseluruhan-*.csv` dan `laporan-kampanye-*.csv`; Staff ubah tindak lanjut high → `done` + catatan; ekspor laporan Gen Z; screenshot laporan & `followup-done-1440`; deep link `?anomali=` | Terpenuhi |

## 3. Matriks Hak Akses (PRD Bagian 6)

Otorisasi ditegakkan di modul layanan lokal (`src/lib/local/*`); frontend menyembunyikan menu/tombol dan memasang `RoleRoute` sebagai lapisan UX. Penolakan mengembalikan `ApiError(403, 'forbidden')`; tanpa sesi `401 not_authenticated`; token salah/kedaluwarsa `401 invalid_token`.

| Aksi | Admin | Marketing Staff | Penegakan & test |
|---|---|---|---|
| Login, dashboard, daftar/detail kampanye, daftar deteksi, opsi meta, laporan per kampanye | Ya | Ya | `requireUser`; `rbac.test.ts`, `dashboard.test.ts`, `campaigns.test.ts`, `reports.test.ts` |
| Pendaftaran mandiri | Publik → selalu `marketing_staff` + auto-login | Publik → selalu `marketing_staff` + auto-login | `auth.test.ts` (role diabaikan, email duplikat, validasi) |
| Tambah/ubah/hapus kampanye | Ya | Tidak (`403`) | `requireAdmin`; `campaigns.test.ts`, `rbac.test.ts`; UI menyembunyikan tombol |
| Kelola pengguna (`/pengguna`) | Ya | Tidak (`403`) | `requireAdmin`; `users.test.ts`, `rbac.test.ts`; `RoleRoute` |
| Input performa manual/CSV, unduh contoh CSV | Tidak (`403`) | Ya | `requireStaff`; `performance.test.ts`, `rbac.test.ts`; `RoleRoute` |
| Jalankan analisis AI (`/analisis`) | Tidak (`403`) | Ya | `requireStaff`; `analysis.test.ts`, `rbac.test.ts`; `RoleRoute` |
| Ubah tindak lanjut anomali | Tidak (`403`) | Ya | `requireStaff`; `detections.test.ts`, `rbac.test.ts`; Admin melihat kartu read-only "Hanya lihat" |
| Laporan keseluruhan + ekspor | Ya | Tidak (`403`) | `requireAdmin`; `reports.test.ts`, `rbac.test.ts`; tab Staff dialihkan ke laporan kampanye |
| Laporan per kampanye + ekspor | Ya | Ya | `requireUser`; `reports.test.ts` |
| Unduh/pulihkan cadangan, reset data demo | Ya | Tidak (`403`) | `requireAdmin`; `backup.test.ts`; kartu tidak dirender untuk Staff |

## 4. Keterlacakan Non-Fungsional & Batasan

| Kebutuhan | Target / Aturan | Implementasi | Bukti verifikasi | Status |
|---|---|---|---|---|
| Performa dashboard | Muat < 3 detik | Agregasi lokal ringan dari LocalStorage; TanStack Query cache; grafik Recharts | E2E build produksi; seed ±0,4 MB; benchmark backend lama (median 26,7 ms) sebagai referensi historis | Terpenuhi |
| Performa analisis | 1.000 baris < 10 detik | Port TypeScript Isolation Forest (100 estimator) di Web Worker; maks 5000 baris; antrean bridge | `ai.test.ts` (evaluasi 455 baris deterministik); E2E Gen Z 41 baris < 1 dtk; benchmark Python lama 1,26 dtk referensi | Terpenuhi |
| Keandalan saat AI gagal | Fitur lain tetap berjalan; pesan jelas + "Coba lagi"; tidak ada data setengah jadi | All-or-nothing di `local/analysis.ts`; error mesin → `503 ai_unavailable`; worker gagal dimuat → fallback thread; error domain diteruskan | `analysis.test.ts`, `ai-worker.test.ts`; UI kartu "Mesin AI tidak dapat dijalankan" + "Coba lagi" | Terpenuhi |
| Keamanan autentikasi | Password tidak plaintext; token kedaluwarsa/tidak valid ditolak; role dicek layanan lokal | PBKDF2-HMAC-SHA256 240.000 iterasi + salt; token HMAC-SHA256 480 menit; `requireUser` memuat ulang user dari DB; register selalu `marketing_staff` | `auth.test.ts`, `rbac.test.ts`; E2E token terhapus saat sesi tidak valid | Terpenuhi |
| Rahasia & konfigurasi | Tidak ada rahasia/Environment Variables untuk web | Web statis tidak membaca `.env`; `.env.example` hanya untuk backend lama & `.env` ter-ignore | `git status --ignored`; [`DEPLOYMENT.md`](DEPLOYMENT.md) | Terpenuhi |
| Data Dummy | Label "Data Dummy" tampil; tidak ada data klien nyata | Dataset deterministik `data/simulated/`; seed JSON; badge di `AppShell`, panel login (desktop & mobile), drawer | Semua screenshot E2E menampilkan badge; [`README.md`](../README.md) | Terpenuhi |
| Usability & responsif | Desktop & mobile tanpa overflow horizontal; antarmuka konsisten dan beranimasi halus | Layout Tailwind v4 responsif; token tema asli (aksen ungu `#7257e8`, kanvas `#f5f6f8`, ink `#111827`); sidebar/topbar + lonceng notifikasi anomali + drawer; `.table-scroll`; tab laporan label pendek + roving `tabIndex`; modal aksesibel; animasi CSS native + `prefers-reduced-motion` | E2E 1440px, 1366×768 & 390px (`scrollWidth == clientWidth`) untuk Admin & Staff; detail di [`TESTING.md`](TESTING.md) §5.4 | Terpenuhi |
| Aksesibilitas dasar | Label form, fokus, navigasi keyboard, ARIA dialog/tab | `<label>` form; `role="dialog"`/`aria-modal`; `role="tablist"`, `aria-selected`; ikon dekoratif `aria-hidden` | Verifikasi E2E keyboard/tab; struktur komponen | Terpenuhi |
| Persistensi data | Data tetap setelah refresh | LocalStorage `campaign-monitor-db-v1` + seed fallback | E2E refresh/deep link; `backup.test.ts` (storage/kuota/fallback) | Terpenuhi |
| Stack & arsitektur | React + AI Isolation Forest; tanpa backend hosting | React 19 + TS + Vite + Tailwind v4; Isolation Forest TypeScript (port `IsolationForest`/`StandardScaler`); LocalStorage + Web Worker | `ARCHITECTURE.md`; test `ai*.test.ts`; build produksi | Terpenuhi |
| Dokumentasi | Instalasi, alur, evaluasi, pengujian, keterlacakan | `README.md`, `ARCHITECTURE.md`, `SYSTEM_FLOW.md`, `MODEL_EVALUATION.md`, `TESTING.md`, `DEPLOYMENT.md`, dokumen ini, `AGENTS.md` | Seluruh dokumen ditautkan dari README | Terpenuhi |

## 5. Keterlacakan Spesifikasi AI (PRD Bagian 10)

| Spesifikasi PRD | Implementasi | Test / Bukti |
|---|---|---|
| 10 fitur: `cost, impressions, clicks, conversions, ctr, cpc, cpa, cvr, cost_change_pct, conversions_change_pct` | `FEATURE_NAMES` + perhitungan di [`detector.ts`](../apps/web/src/lib/local/ai/detector.ts) | `ai.test.ts` (urutan fitur, metrik turunan, pembagian nol aman) |
| Perubahan terhadap rata-rata 7 hari sebelumnya | `cost_change_pct`, `conversions_change_pct` memakai jendela 7 hari kalender `[d-7, d-1]` | `ai.test.ts` (fitur perubahan 7 hari, mengabaikan histori > 7 hari) |
| `StandardScaler` + Isolation Forest (`n_estimators=100`, `contamination=0,07`, `random_state=42`, `max_samples=min(256,n)`), contamination 0,05–0,10 | `createModelConfig` + `analyzeRecords` (PRNG `mulberry32`) | `ai.test.ts` (metadata model, clamp contamination, determinisme, skor anomali lebih rendah) |
| Severity `low`/`medium`/`high` dari kuantil 2%/5% | Ambang kuantil pada skor anomali di `detector.ts` | `ai.test.ts`; metadata `high_threshold`/`medium_threshold`; E2E Gen Z 1 Tinggi / 2 Sedang |
| Alasan berbasis fitur penyimpang (z-score) | `top_features` + kalimat persentase bahasa Indonesia; baris normal memakai kalimat normal | `ai.test.ts`; UI `AnalysisResult`, `AnomalyCard` |
| 4 templat saran + cadangan | `chooseRecommendation` untuk `cost_up_conversion_down`, `low_ctr`, `high_clicks_low_conversion`, `cost_crash`, fallback | `ai.test.ts` (templat rekomendasi PRD) |
| Minimal 14 hari data | `createModelConfig` (`min_days=14`), `analysis.ts` → status `insufficient_data` tanpa hasil | `analysis.test.ts` (di bawah 14 hari, tepat 14 hari, rentang tanggal) |
| Target recall ≥ 80% | Evaluasi pada dataset simulasi berlabel (`evaluationDataset.json`) | `ai.test.ts` — **Recall 100%** (28/28), precision 75,68%, F1 86,15%; [`MODEL_EVALUATION.md`](MODEL_EVALUATION.md) |
| Analisis ulang mengganti hasil pada rentang; perubahan data menghapus deteksi lama | `analysis.ts` mengganti deteksi rentang; input/timpa performa menghapus deteksi record | `analysis.test.ts`; `performance.test.ts` (hapus deteksi lama saat timpa) |
| Eksekusi AI di browser tanpa server | Web Worker `worker.ts` + `bridge.ts` (fallback thread, error domain diteruskan) | `ai-worker.test.ts`; E2E worker `assets/worker-*.js` tanpa request API |

## 6. Keterlacakan Skenario Pengujian T-01 s.d. T-15

| Kode | Skenario | Hasil | Bukti otomatis (`apps/web/tests`) | Bukti E2E / dokumen |
|---|---|---|---|---|
| **T-01** | Login kredensial benar → masuk sesuai role | Lulus | `auth.test.ts`, `rbac.test.ts` | E2E login Admin & Staff (tombol demo), screenshot dashboard kedua role |
| **T-02** | Login kredensial salah → pesan jelas | Lulus | `auth.test.ts` (`401 invalid_credentials`, pesan Indonesia) | E2E alur login redesign; validasi field-level (email kosong/format salah/sandi kosong) dan alert "Email atau kata sandi salah…" tampil |
| **T-03** | Akses aksi/halaman terlarang sesuai role → ditolak | Lulus | `rbac.test.ts`, `auth/users/campaigns/performance/analysis/reports/detections` test | E2E Staff buka `/pengguna` → "Akses Ditolak"; screenshot `access-denied-1440`; Admin read-only kartu anomali |
| **T-04** | Dashboard ringkasan, grafik, filter, status, peringatan/rekomendasi sesuai role | Lulus | `dashboard.test.ts`, `detections.test.ts`, `rbac.test.ts` | Screenshot `dashboard-admin-1440/390`, `dashboard-staff-1440/390`, `dashboard-admin.png`, `dashboard-staff.png`, `mobile-dashboard-admin.png`, `mobile-dashboard-staff.png`; angka seed bersih §6 `TESTING.md` |
| **T-05** | Admin tambah kampanye baru | Lulus | `campaigns.test.ts` | E2E tambah "E2E Test Campaign" + toast sukses |
| **T-06** | Validasi form kampanye (tanggal selesai < mulai, budget, field wajib, duplikat) | Lulus | `campaigns.test.ts` | `campaignForm.ts` + validasi lokal; toast/field error; E2E edit |
| **T-07** | Admin hapus kampanye dengan konfirmasi → cascade | Lulus | `campaigns.test.ts` | E2E hapus dengan dialog konfirmasi; toast; data terkait terhapus |
| **T-08** | Staff input performa manual → tersimpan + metrik turunan | Lulus | `performance.test.ts` | E2E Gen Z 21 Des → toast "Data performa tersimpan"; screenshot `manual-entry-saved-1440` |
| **T-09** | Validasi klik > impressi / angka negatif ditolak | Lulus | `performance.test.ts`, `ai.test.ts` | E2E pratinjau CSV baris 6 (klik melebihi impressi) & baris 7 (biaya negatif) ditandai tidak valid |
| **T-10** | Impor CSV: pratinjau, commit, duplikat, konfirmasi timpa | Lulus | `performance.test.ts` | E2E unduh contoh → pratinjau → simpan 4 baris valid / 2 dilewati; screenshot `csv-import-preview-1440`, `csv-import-done-1440` |
| **T-11** | Analisis AI data ≥ 14 hari → hasil tersimpan & tampil | Lulus | `analysis.test.ts`, `ai.test.ts`, `ai-worker.test.ts` | E2E Gen Z 41 baris → 3 anomali; screenshot `analysis-result-1440/390` |
| **T-12** | Analisis data < 14 hari → "Data Belum Cukup", tanpa hasil | Lulus | `analysis.test.ts` | UI status "Data Belum Cukup"; aturan `analysis.ts` |
| **T-13** | Model AI recall ≥ 80% | Lulus | `ai.test.ts` | Recall 100% (28/28), precision 75,68%, F1 86,15%; `MODEL_EVALUATION.md`; `ModelInfoCard` di halaman Analisis |
| **T-14** | Laporan per kampanye/keseluruhan dengan filter & ekspor CSV | Lulus | `reports.test.ts` | E2E Admin filter Google Ads + ekspor overview & kampanye; Staff ekspor laporan Gen Z; CSV di `.playwright-mcp/` |
| **T-15** | Tindak lanjut anomali (`Baru` → `Sedang Ditinjau` → `Selesai`) + catatan; status kampanye kembali Normal | Lulus | `detections.test.ts`, `analysis.test.ts` | E2E Staff ubah anomali high → `done` + catatan; screenshot `followup-done-1440`; Admin melihat read-only |

## 7. Keterbatasan, Artefak, dan Catatan Kepatuhan

- **Tanpa backend saat runtime**: seluruh otorisasi, validasi, laporan, dan AI berjalan di browser. Ini memenuhi kebutuhan fungsi untuk data dummy, tetapi bukan batas keamanan setara server: data dan secret sesi lokal dapat dibaca lewat DevTools dan tidak tersinkron antar perangkat. Penggunaan data klien nyata memerlukan backend/DB dengan otorisasi server.
- **Penyimpanan per browser**: LocalStorage terikat origin/perangkat; kapasitas 5–10 MB; kegagalan kuota → `507 storage_full`; disediakan unduh/pulihkan cadangan JSON dan reset data demo.
- **Jalur Supabase/PostgreSQL lama** (`supabase/migrations/0001_schema.sql`, `0002_rls.sql`) dan **backend FastAPI lama** (`services/api`, `services/ai`, 90 test Python) dipertahankan sebagai artefak historis, tidak dipakai/diuji sebagai runtime web aktif.
- **Ekspor PDF tidak disediakan.** Laporan diekspor sebagai CSV sesuai kebutuhan; PDF opsional.
- **E2E bukan skrip CI**: dijalankan interaktif via Playwright MCP; bukti di `apps/web/.playwright-mcp/` (ter-ignore git) dan ringkasan di [`TESTING.md`](TESTING.md). `docs/evidence/` lama berasal dari backend lama.
- **Angka bukti E2E dapat berbeda dari seed bersih** karena mutasi data yang disengaja; angka acuan di [`TESTING.md` §6](TESTING.md).
- **Model AI bersifat pendukung keputusan**: false positive (`low`) dan potensi anomali terlewat mungkin terjadi; sistem tidak mengubah anggaran iklan otomatis dan keputusan tetap pada Marketing Staff (lihat [`MODEL_EVALUATION.md`](MODEL_EVALUATION.md)).
