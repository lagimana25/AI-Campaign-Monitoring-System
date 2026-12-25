# Pengujian & Bukti Verifikasi — AI Campaign Monitoring System

Dokumen ini merangkum hasil verifikasi **arsitektur lokal aktif** (React + TypeScript + LocalStorage + Web Worker, tanpa backend), cara menjalankan ulang, 91 test otomatis Node, evaluasi model, dan bukti E2E browser. Keterlacakan ke PRD ada di [`PRD_TRACEABILITY.md`](PRD_TRACEABILITY.md); angka evaluasi model di [`MODEL_EVALUATION.md`](MODEL_EVALUATION.md); arsitektur di [`ARCHITECTURE.md`](ARCHITECTURE.md).

> Seluruh data dalam sistem dan bukti di dokumen ini adalah **data dummy**.

## 1. Ringkasan Verifikasi Terakhir

Diverifikasi pada **25 Desember 2026** (Windows, Node 26, path mengandung `&`, dari `apps/web`):

| Pemeriksaan | Perintah | Hasil |
|---|---|---|
| Test otomatis lokal | `node --test tests/*.test.ts` | **91 passed, 0 failed** (15 suite dalam 13 berkas test), durasi ±4,7 dtk |
| Typecheck frontend | `node node_modules/typescript/bin/tsc -b --pretty false` | exit `0`, tanpa error |
| Build produksi | `node node_modules/vite/bin/vite.js build` | exit `0`; `dist/assets/index-IDp4lyNo.js` 1.470,70 kB (gzip 352,93 kB), `index-Ysw0mvOy.css` 65,00 kB (gzip 14,23 kB), `worker-DcdIIGQS.js` 83,36 kB; hanya peringatan ukuran chunk > 500 kB |
| E2E browser Admin | Playwright MCP pada `http://localhost:4173` (build produksi) | Login, dashboard, cadangan/restore/reset, RBAC, CRUD kampanye, laporan + ekspor CSV; tanpa error console; desktop 1440px & mobile 390px tanpa overflow horizontal |
| E2E browser Marketing Staff | Playwright MCP pada `http://localhost:4173` | Login, dashboard role-aware, akses ditolak, tindak lanjut anomali, input manual, impor CSV, analisis AI via Web Worker (tanpa request API), laporan + ekspor CSV; tanpa error console; desktop & mobile tanpa overflow |
| Evaluasi model | dihitung di TypeScript dari `evaluationDataset.json` | Recall **100%** (target ≥ 80% LULUS), precision 75,68%, F1 86,15%, accuracy 98,02% (TP 28, FP 9, FN 0, TN 418) |

> Peringatan `ExperimentalWarning: localStorage is not available` dari Node test runner muncul saat modul mengakses `localStorage` tanpa `--localstorage-file`; test memakai `MemoryStorage`, bukan kegagalan. Peringatan ukuran chunk Vite hanya informasi.

## 2. Cara Menjalankan Ulang

Jalankan dari `apps/web` (panggil `node` langsung karena path dapat mengandung `&`):

```powershell
cd apps\web

# 1) Test otomatis lokal (91 test)
node --test tests/*.test.ts
# ringkasan TAP: node --test --test-reporter=tap tests/*.test.ts

# 2) Typecheck & build produksi
node node_modules/typescript/bin/tsc -b --pretty false
node node_modules/vite/bin/vite.js build

# 3) Pratinjau build di http://localhost:4173
node node_modules/vite/bin/vite.js preview --port 4173
```

- Test memakai `MemoryStorage` dan database seed deterministik; tidak menyentuh LocalStorage browser maupun `data/app.db`.
- Preview memakai `strictPort: true`; hentikan proses preview lama sebelum menjalankan ulang setelah rebuild.
- Membangun ulang seed/dataset dari backend lama (opsional): dari root jalankan `.\.venv\Scripts\python.exe scripts\bootstrap.py --reseed` lalu `.\.venv\Scripts\python.exe scripts\export_web_seed.py`.

## 3. Test Otomatis Lokal (91 Test)

### 3.1 Sebaran per Berkas (`apps/web/tests`)

| Berkas | Test | Suite | Cakupan utama |
|---|---:|---:|---|
| `auth.test.ts` | 10 | 1 | Login/register/logout/me, PBKDF2, token HMAC, kedaluwarsa, akun terhapus, email duplikat, validasi Indonesia, auto-login |
| `users.test.ts` | 8 | 1 | Daftar/tambah/ubah pengguna, role, password, larangan demosi diri, update kosong, 404, akses non-Admin |
| `rbac.test.ts` | 5 | 1 | Matriks Admin vs Marketing Staff, penolakan tanpa sesi, akses baca bersama, operasional staff |
| `campaigns.test.ts` | 8 | 1 | CRUD, keunikan nama per klien, validasi, filter/pencarian, detail, hapus berantai, 404 |
| `performance.test.ts` | 12 | 1 | Input manual, metrik turunan, pembagian nol, validasi, duplikat + timpa, pratinjau/commit CSV, header/encoding/ukuran, sampel CSV, hapus deteksi lama |
| `detections.test.ts` | 3 | 1 | Daftar deteksi, filter, tindak lanjut anomali + catatan, validasi status/catatan |
| `dashboard.test.ts` | 3 | 1 | Periode default 30 hari dari data terbaru, ringkasan, tren, filter kanal/tanggal, DB kosong aman |
| `reports.test.ts` | 8 | 1 | Laporan keseluruhan Admin-only + filter, ekspor CSV overview/kampanye, laporan per kampanye, metadata & periode |
| `analysis.test.ts` | 6 | 1 | Analisis per/semua kampanye, minimal 14 hari, rentang tanggal, all-or-nothing tanpa tulis saat gagal, penulisan deteksi, pembersihan deteksi lama |
| `ai.test.ts` | 9 | 2 | 10 fitur & perubahan 7 hari, StandardScaler + Isolation Forest, clamp contamination, determinisme, severity kuantil, alasan & rekomendasi PRD, evaluasi recall ≥ 80% |
| `ai-worker.test.ts` | 5 | 1 | Worker AI: analisis/evaluasi via worker, fallback tanpa Worker, kegagalan Worker, error domain diteruskan |
| `backup.test.ts` | 11 | 2 | Unduh cadangan (envelope, nama berkas), pulihkan dari string/objek/BOM, validasi struktur `422 invalid_backup`, reset seed, `requires_relogin`, Admin-only, kuota/fallback memori/DB rusak |
| `files.test.ts` | 3 | 1 | `triggerDownload` Blob + anchor, media type, kegagalan DOM → `download_unavailable` |
| **Total** | **91** | **15** | |

`helpers.ts` menyediakan `MemoryStorage`, login/seed helper, dan asersi `ApiError`.

## 4. Evaluasi Model

- Mesin evaluasi TypeScript (`buildModelEvaluation`) menjalankan `analyzeRecords` pada `evaluationDataset.json` per kampanye dan menghitung TP/FP/FN/TN.
- Hasil identik dengan `reports/model_evaluation.json` rujukan: recall **100%** (28/28), precision **75,68%**, F1 **86,15%**, accuracy **98,02%**, FP 9 (semua `low`), FN 0.
- Diuji di `tests/ai.test.ts` (termasuk asersi recall ≥ 80%) dan ditampilkan di kartu `ModelInfoCard` pada halaman Analisis AI.
- Rincian tabel per kampanye, pola, kanal, dan false positive: [`MODEL_EVALUATION.md`](MODEL_EVALUATION.md).

## 5. Verifikasi E2E Browser (25 Desember 2026)

Dijalankan interaktif via Playwright MCP pada **build produksi** (`vite preview`, `http://localhost:4173`). Screenshot dan CSV bukti tersimpan di `apps/web/.playwright-mcp/` (ter-ignore git).

### 5.1 Admin

| Langkah | Hasil |
|---|---|
| Login seed `admin@monitor.local` | Masuk ke Dashboard Admin, badge Data Dummy tampil |
| Layout 1440px | `scrollWidth 1440 = clientWidth 1440`; kartu **Cadangan & Reset Data** tampil |
| Unduh Cadangan | Berhasil mengunduh `cadangan-campaign-monitor-20261225-1241.json` |
| Pulihkan berkas valid | Data kembali 10 kampanye / 455 performa / 455 deteksi |
| Pulihkan berkas rusak `{rusak` | Pesan "Berkas cadangan bukan JSON yang valid." muncul di dialog; dialog tetap terbuka |
| Reset Data Demo | Data kembali 4 pengguna / 10 kampanye / 455 performa / 455 deteksi |
| Tambah Admin "Admin Baru" + login | User baru `admin.baru@monitor.local` (role admin) dapat login |
| Reset Data Demo oleh Admin yang tidak ada di seed | Redirect ke `/login`, token dihapus (`campaign-monitor-token` null), toast info tampil, DB kembali ke seed bersih |
| CRUD kampanye | Tambah "E2E Test Campaign" → Edit "E2E Test Campaign Edit" → Hapus dengan konfirmasi; toast sukses masing-masing |
| Laporan keseluruhan | Filter kanal Google Ads; ekspor `laporan-keseluruhan-2026-11-21-2026-12-20.csv` |
| Laporan per kampanye | Ekspor `laporan-kampanye-257cd1ea-2026-10-22-2026-12-20.csv` |
| Mobile 390px | Laporan overview & per kampanye `scrollWidth 390 = clientWidth 390`; tanpa console error |

### 5.2 Marketing Staff

| Langkah | Hasil |
|---|---|
| Login tombol demo Marketing Staff | Heading "Dashboard Marketing"; tidak ada kartu cadangan (`count 0`) maupun link "Kelola Pengguna" |
| Layout 1440px & 390px | Tanpa overflow horizontal (`scrollWidth == clientWidth`) |
| Buka `/pengguna` | Halaman "Akses Ditolak" kontekstual (bukan menu Admin) |
| Detail kampanye Gen Z (`534a0ff1-…`) | 3 kartu anomali tampil |
| Tindak lanjut anomali `high` (`1ae94c99-…`) | Status diubah ke `done` + catatan; toast "Status tindak lanjut berhasil diperbarui."; DB pada record berubah |
| Input manual Gen Z `2026-12-21` | cost 1.500.000, impressions 50.000, clicks 1.200, conversions 40 → "Data performa tersimpan"; DB performa 460 |
| Unduh contoh CSV | `contoh-performa-257cd1ea.csv` (4 baris valid + 2 tidak valid) |
| Pratinjau & simpan CSV | Pratinjau valid/tidak valid; commit langsung tanpa dialog timpa (`will_overwrite=0`); "Impor selesai: 4 baris valid berhasil disimpan (4 baru, 0 ditimpa); 2 baris tidak valid dilewati." (baris 6 klik melebihi impressi, baris 7 biaya negatif); DB performa 460, deteksi 455 |
| Mobile tab CSV | `scrollWidth 390 = clientWidth 390` |
| `/analisis?kampanye=<genZ>` | Worker `assets/worker-DcdIIGQS.js` dibuat; tombol "Jalankan Analisis AI" → "Analisis selesai: 41 baris diproses, 3 anomali ditemukan." (1 Tinggi 29 Nov, 2 Sedang 21 Des & 12 Des); DB 456 deteksi / 37 anomali |
| Request saat analisis | Hanya font woff2 diunduh; **tidak ada request API**; resource worker tercatat |
| ModelInfoCard | IsolationForest · TypeScript; Recall 100,0%, Precision 75,7%, F1 86,2%, TP 28 / FP 9 / FN 0; parameter 100/0,07/42/min 14; dataset 10 kampanye / 455 baris / 28 anomali |
| Mobile halaman analisis | `scrollWidth 390 = clientWidth 390` |
| Laporan per kampanye Gen Z + ekspor | Ekspor `laporan-kampanye-534a0ff1-2026-11-11-2026-12-21.csv`; mobile 390px tanpa overflow; tanpa console error |

### 5.3 Bukti Tersimpan (`apps/web/.playwright-mcp/`, ter-ignore git)

Screenshot: `dashboard-admin-1440.png`, `dashboard-admin-390.png`, `dashboard-staff-1440.png`, `dashboard-staff-390.png`, `backup-card-1440.png`, `backup-card-390.png`, `access-denied-1440.png`, `relogin-after-reset-1440.png`, `reports-admin-1440.png`, `reports-overview-admin-1440.png`, `reports-staff-campaign-1440.png`, `followup-done-1440.png`, `manual-entry-saved-1440.png`, `csv-import-preview-1440.png`, `csv-import-done-1440.png`, `analysis-result-1440.png`, `analysis-result-390.png`, dan tangkapan layar pendukung lain.

CSV: `laporan-keseluruhan-2026-11-21-2026-12-20.csv`, `laporan-kampanye-257cd1ea-2026-10-22-2026-12-20.csv`, `laporan-kampanye-534a0ff1-2026-11-11-2026-12-21.csv`, `contoh-performa-257cd1ea.csv`.

## 6. Angka Seed Bersih (Acuan)

- 4 pengguna (`admin@monitor.local`, `bagas@monitor.local`, `staff@monitor.local`, `dimas@monitor.local`), 10 kampanye, 455 baris performa, 455 hasil deteksi, **37 anomali** (`done` 23, `reviewing` 7, `new` 7).
- Dashboard default 30 hari (21 Nov–20 Des 2026): 8 kampanye aktif, total biaya **Rp1.406.579.000**, **15.968** konversi, **13** anomali aktif, 260 baris; perubahan biaya +24,6%, konversi +23,9% vs 22 Okt–20 Nov 2026.
- Laporan keseluruhan default (periode sama): 10 kampanye (3 normal, 7 anomali, 0 belum dianalisis, 0 belum cukup data), 25 anomali periode, 13 anomali terbuka, biaya Rp1.406.579.000, 15.968 konversi.
- E2E di atas sengaja memutasi data browser (input manual, impor CSV, tindak lanjut, analisis ulang). Untuk mengembalikan browser ke seed bersih: login Admin → **Reset Data Demo**, atau bersihkan LocalStorage (`campaign-monitor-db-v1`).
- Catatan: `docs/evidence/` berisi tangkapan layar dari **backend lama** (sebelum migrasi) dan tidak menjadi acuan angka arsitektur lokal; angka seed bersih di atas yang berlaku.

## 7. Backend Lama (Referensi Historis)

Suite Python lama tetap tersimpan di `services/api/tests` dan `services/ai/tests` (**90 test**: 65 API + 25 AI) dan dapat dijalankan dengan `.\.venv\Scripts\python.exe -m pytest services\api\tests services\ai\tests -q --no-header -p no:cacheprovider` setelah `python scripts/bootstrap.py`. Suite tersebut menguji backend FastAPI/SQLite/layanan AI lama, **bukan** runtime web statis saat ini. Benchmark NFR (`scripts/benchmark_nfr.py`) juga milik jalur lama.

## 8. Batasan Pengujian

- **E2E tidak berupa skrip CI**: verifikasi browser dijalankan interaktif via Playwright MCP; screenshot/CSV bukti ter-ignore git. Test otomatis Node dan build dapat dijalankan ulang kapan saja.
- **Test Node memakai `MemoryStorage`**, bukan LocalStorage browser sungguhan; perilaku kuota/fallback diuji lewat storage palsu. Integrasi LocalStorage nyata diverifikasi di E2E browser.
- **Web Worker di Node** diuji melalui bridge/fallback dan harness worker; eksekusi Worker nyata di browser diverifikasi di E2E (resource `assets/worker-*.js`, tanpa request API).
- **Keamanan sisi klien**: pengujian memverifikasi hashing/token/otorisasi logis, bukan batas keamanan fisik browser (secret dapat dibaca lewat DevTools).
- **Bukti E2E dapat berbeda dari seed bersih** karena mutasi data yang disengaja; angka acuan ada di §6.
