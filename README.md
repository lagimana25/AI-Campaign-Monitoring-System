# AI Campaign Monitoring System

Sistem informasi berbasis web untuk memantau performa banyak kampanye iklan digital dan mendeteksi kampanye yang performanya tidak normal menggunakan **Isolation Forest**. Sejak migrasi tahap 5, aplikasi berjalan **100% mandiri di browser** (React + TypeScript + LocalStorage + Web Worker) sehingga dapat di-deploy sebagai situs statis di Vercel **tanpa backend maupun database hosting**.

> **Seluruh data dalam sistem ini adalah DATA DUMMY** (nama klien, kampanye, akun, dan angka performa bersifat fiktif). Tidak ada data pribadi, data klien, atau data Dentsu yang asli.

Studi kasus: Dentsu Indonesia (iProspect, Carat, Dentsu Creative) — dokumen kebutuhan: PRD v1.0.

## Fitur

| Kode | Fitur | Admin | Marketing Staff |
|---|---|---|---|
| FR-01 | Login/logout & pendaftaran mandiri (auto-login sebagai Marketing Staff), sesi HMAC-SHA256 Web Crypto (480 menit), menu & halaman dibatasi per role | Ya | Ya |
| FR-02 | Dashboard role-aware: Admin memantau kampanye, biaya, anomali terbuka, aktivitas analisis tim, dan pengguna; Marketing Staff memantau performa, kesiapan analisis, rekomendasi AI, dan status kampanye (kartu ringkasan, grafik tren, filter periode/kanal) | Ya | Ya |
| FR-03 | Kelola kampanye (tambah, ubah, hapus dengan konfirmasi cascade), pencarian & filter | Ya | Lihat saja |
| FR-04 | Input performa harian manual atau impor CSV (pratinjau valid/tidak valid, validasi, konfirmasi timpa duplikat, metrik turunan, unduh contoh CSV) | — | Ya |
| FR-05 | Analisis AI Isolation Forest per kampanye / semua kampanye / rentang tanggal, minimal 14 hari, dijalankan di Web Worker | — | Ya |
| FR-06 | Laporan per kampanye & laporan keseluruhan (filter periode/kanal/klien, ekspor CSV) dan tindak lanjut anomali + catatan | Laporan keseluruhan + baca hasil/tindak lanjut | Laporan per kampanye + ubah tindak lanjut |
| — | Kelola pengguna (tambah, ubah nama/role/password; pendaftaran mandiri selalu Marketing Staff) | Ya | Daftar mandiri |
| — | Cadangan & reset data lokal: unduh cadangan JSON, pulihkan cadangan, reset ke data demo (khusus Admin di Dashboard) | Ya | — |

- **Pemisahan ruang kerja role**: Admin memakai "Ruang Admin" (Dashboard, Kampanye, Laporan, Kelola Pengguna, Cadangan & Reset Data) dan Marketing Staff memakai "Ruang Marketing" (Dashboard, Kampanye, Operasional Harian: Input Performa & Analisis AI, Laporan). Otorisasi ditegakkan di lapisan layanan lokal (`require_admin`/`require_staff`) dan dicerminkan di frontend (route guard + menu role-aware + halaman "Akses Ditolak").
- **Pendaftaran mandiri**: halaman Masuk menyediakan mode "Daftar sebagai Marketing Staff". Akun baru selalu `marketing_staff` dan langsung masuk otomatis; email duplikat → `409 email_taken`. Role Admin hanya dari seed atau promosi Admin lain lewat menu Kelola Pengguna.
- **Tindak lanjut anomali**: status `Baru` → `Sedang Ditinjau` → `Selesai` beserta catatan; kampanye kembali "Normal" bila seluruh anomali selesai ditindaklanjuti.
- **Analisis AI lokal di Web Worker**: seluruh 10 fitur, `StandardScaler`, `IsolationForest` (100 estimator, `contamination` 0,07 dalam rentang 0,05–0,10, `random_state=42`), severity kuantil 2%/5%, alasan, dan rekomendasi diport ke TypeScript (`src/lib/local/ai/detector.ts`). Bila `Worker` tidak tersedia/gagal, eksekusi jatuh ke thread utama; kegagalan mesin dikembalikan sebagai `503 ai_unavailable` tanpa menulis data.
- **Cadangan lokal**: Admin dapat mengunduh seluruh database lokal (pengguna, kampanye, performa, deteksi, tindak lanjut, catatan) sebagai berkas JSON, memulihkannya (maks. 10 MB, validasi struktur ketat `422 invalid_backup`), atau mereset ke data demo. Jika akun Admin yang sedang masuk tidak ada di cadangan/seed, pengguna dipaksa keluar dan login ulang (`requires_relogin`).
- **Data Dummy** ditampilkan sebagai badge di shell aplikasi.
- **Antarmuka SaaS dashboard modern**: halaman Masuk dua kolom (panel merek berilustrasi dashboard AI beranimasi + formulir "Welcome Back" dengan validasi field-level, tampilkan/sembunyikan kata sandi, dan tombol akun demo), shell dengan sidebar terang + topbar profil + drawer mobile, serta komponen konsisten (kartu, tombol, filter, tabel, modal, toast, badge, grafik, state kosong/loading). Palet warna asli dipertahankan (aksen ungu `#7257e8`, kanvas `#f5f6f8`, ink `#111827`), font Inter + JetBrains Mono, animasi CSS native yang menghormati `prefers-reduced-motion`. Topbar menyertakan lonceng notifikasi anomali terbuka yang terhubung ke data dashboard. Bahasa Indonesia, responsif desktop hingga 390px.

## Arsitektur Singkat

```
Browser (React 19 + Vite, situs statis)
  ├─ UI (pages/components, TanStack Query, React Router)
  ├─ src/lib/api.ts — facade 26 method kontrak lama + 3 method cadangan lokal
  ├─ src/lib/local/* — layanan domain lokal, validasi, laporan, CSV, backup, seed
  ├─ LocalStorage key `campaign-monitor-db-v1` — database JSON berversi (schema_version 1)
  └─ Web Worker (`ai/worker.ts`) — Isolation Forest TypeScript + evaluasi model
```

- **Tanpa jaringan**: tidak ada `fetch` ke API, proxy Vite, `.env`, atau backend saat runtime. Semua data tersimpan di LocalStorage browser dan bertahan setelah refresh.
- **Database lokal**: `{ schema_version: 1, users, campaigns, performance_records, detection_results }`. Seed demo diekspor dari database seed bersih lewat `scripts/export_web_seed.py` ke `apps/web/src/lib/local/seedData.json`; dataset evaluasi model ke `evaluationDataset.json`.
- **Autentikasi**: kata sandi di-hash PBKDF2-HMAC-SHA256 240.000 iterasi (format `pbkdf2_sha256$240000$salt$digest`); sesi berupa token HMAC-SHA256 Web Crypto (480 menit) dengan secret lokal; logout bersifat stateless.
- **Kontrak error**: bentuk `{"detail": {"code", "message", "fields"?}}` dipertahankan di `ApiError` lokal (validasi per field meniru format Pydantic).
- **Backend lama dipertahankan sebagai referensi historis**: `services/api`, `services/ai`, `services/api` tests, skrip Python (`bootstrap.py`, `dev.mjs`, `seed_demo.py`, `evaluate_model.py`, `benchmark_nfr.py`), dan artefak `supabase/` tidak lagi dipakai runtime aplikasi web. Tidak dihapus agar jejak migrasi & perbandingan tetap dapat diaudit.
- Detail: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md), [`docs/SYSTEM_FLOW.md`](docs/SYSTEM_FLOW.md), dan [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md).

## Prasyarat & Menjalankan

- **Node.js 20.19+ dan npm** (diuji pada Node 26; dibutuhkan Vite 8).
- Tidak memerlukan Python, Docker, akun Supabase, atau koneksi internet selain saat pertama kali memasang dependensi (font sudah di-bundle lewat `@fontsource-variable`).

```powershell
# 1) Pasang dependensi frontend bila belum ada
cd apps\web
npm ci

# 2) Jalankan server pengembangan (tanpa proxy/backend)
node node_modules/vite/bin/vite.js --port 5173

# 3) Atau build & pratinjau produksi statis
node node_modules/typescript/bin/tsc -b --pretty false
node node_modules/vite/bin/vite.js build
node node_modules/vite/bin/vite.js preview --port 4173
```

Buka **http://localhost:5173** (pengembangan) atau **http://localhost:4173** (pratinjau build). Catatan Windows: karena path repositori dapat mengandung `&`, panggil `node` langsung seperti di atas (lihat [`AGENTS.md`](AGENTS.md)).

### Deployment Vercel (statis, tanpa backend)

Root repositori sudah menyediakan `vercel.json` (`framework: vite`, install `cd apps/web && npm ci`, build `cd apps/web && npm run build`, output `apps/web/dist`, rewrite SPA ke `/index.html`). `apps/web/vercel.json` juga tersedia bila Root Directory proyek Vercel diarahkan ke `apps/web`.

1. Impor repositori di Vercel (atau jalankan `vercel` dari root).
2. Tidak perlu Environment Variables — tidak ada `VITE_API_BASE_URL` maupun layanan backend.
3. Setelah deploy, buka domain Vercel: aplikasi langsung memuat seed demo di LocalStorage browser pengunjung.
4. Karena seluruh data tersimpan di browser masing-masing pengunjung, data **tidak dibagi antar perangkat/pengguna** dan akan hilang bila penyimpanan situs dibersihkan. Gunakan fitur **Unduh Cadangan** (Admin) untuk menyimpan/memindahkan data JSON.

Detail langkah, verifikasi, dan batasan: [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md).

## Akun Demo

| Peran | Nama | Email | Kata sandi |
|---|---|---|---|
| Admin | Rina Wulandari | `admin@monitor.local` | `Admin123!` |
| Admin | Bagas Pratama | `bagas@monitor.local` | `Admin123!` |
| Marketing Staff | Alya Putri | `staff@monitor.local` | `Staff123!` |
| Marketing Staff | Dimas Saputra | `dimas@monitor.local` | `Staff123!` |

Halaman login juga menyediakan tombol pengisian cepat akun demo dan mode daftar mandiri untuk membuat akun Marketing Staff baru (tanpa pilihan role).

## Data Demo (Seed Bersih)

- 4 pengguna, 10 kampanye fiktif di 4 kanal (Google Ads, Meta Ads, YouTube Ads, TikTok Ads), 455 baris performa harian, 455 hasil deteksi berisi **37 anomali** (`done` 23, `reviewing` 7, `new` 7).
- ID kampanye penting: `Always-On Performance Q4` `257cd1ea-963c-5867-9ec5-220445a1eea9` (60 baris, 22 Okt–20 Des 2026), `Gen Z Discovery Push` `534a0ff1-6f6c-53e0-b34b-5605a3ee515b` (40 baris, 11 Nov–20 Des 2026).
- Dashboard default (30 hari terakhir: 21 Nov–20 Des 2026): 8 kampanye aktif, total biaya **Rp1.406.579.000**, **15.968** konversi, **13** anomali aktif, 260 baris data; perubahan biaya +24,6% dan konversi +23,9% dibanding periode sebelumnya (22 Okt–20 Nov 2026: Rp1.129.194.000 / 12.885 konversi).
- Laporan keseluruhan default (periode 30 hari yang sama): 10 kampanye (3 normal, 7 anomali, 0 belum dianalisis, 0 belum cukup data), 25 anomali pada periode, 13 anomali terbuka, biaya Rp1.406.579.000, 15.968 konversi.
- Dataset sumber: `data/simulated/` (deterministik, dibuat `scripts/generate_data.py`) dan contoh CSV unggahan `data/examples/performance_upload_demo.csv` (4 baris valid + 2 baris tidak valid).
- Reset data kapan saja: tombol **Reset Data Demo** di kartu Cadangan & Reset Data (Admin) atau bersihkan LocalStorage browser (`campaign-monitor-db-v1`). Untuk membangun ulang seed JSON dari database Python bersih: `python scripts/bootstrap.py --reseed` lalu `python scripts/export_web_seed.py`.

## Pengujian & Evaluasi Model

- **91 test otomatis Node lulus** di `apps/web/tests` (13 berkas `*.test.ts` + `helpers.ts`, 15 suite, Node test runner): auth, pengguna, RBAC, kampanye, performa/CSV, tindak lanjut, dashboard, laporan/ekspor, analisis, AI engine, AI worker/bridge, cadangan/restore/reset, dan unduhan berkas. Jalankan dari `apps/web`: `node --test tests/*.test.ts` (waktu ±5 detik).
- **Evaluasi model** (dataset 455 baris, 28 anomali disisipkan) dihitung di TypeScript dari `evaluationDataset.json`: recall **100%** (target ≥ 80%), precision **75,68%**, F1 **86,15%**, accuracy **98,02%** (TP 28, FP 9, FN 0, TN 418) — identik dengan `reports/model_evaluation.json` hasil skrip Python. Laporan: [`docs/MODEL_EVALUATION.md`](docs/MODEL_EVALUATION.md).
- **Verifikasi E2E browser** (Playwright MCP, build produksi `vite preview` di `http://localhost:4173`): login Admin & Marketing Staff, validasi field-level & toggle kata sandi, dashboard role-aware hasil redesign, sidebar/drawer mobile, RBAC halaman "Akses Ditolak", CRUD kampanye, input manual + impor CSV, analisis AI via Web Worker tanpa request API, tindak lanjut anomali, laporan + unduhan CSV, cadangan/restore/reset + `requires_relogin`, logout yang kembali ke `/` saat login akun lain, tanpa overflow horizontal di 1440px/1366×768/390px dan tanpa console error. Ringkasan: [`docs/TESTING.md`](docs/TESTING.md).
- **Test/legacy Python (90 test)** masih dapat dijalankan dengan `.\.venv\Scripts\python.exe -m pytest services\api\tests services\ai\tests -q --no-header -p no:cacheprovider` sebagai referensi backend lama; tidak dipakai runtime web.

## Daftar Skrip

| Perintah | Fungsi |
|---|---|
| `node node_modules/vite/bin/vite.js` (di `apps/web`) | Server pengembangan Vite (`:5173`, tanpa proxy/backend). |
| `node node_modules/typescript/bin/tsc -b --pretty false` (di `apps/web`) | Typecheck TypeScript. |
| `node node_modules/vite/bin/vite.js build` (di `apps/web`) | Build produksi statis ke `apps/web/dist` (termasuk chunk worker AI). |
| `node node_modules/vite/bin/vite.js preview --port 4173` (di `apps/web`) | Pratinjau lokal hasil build. |
| `node --test tests/*.test.ts` (di `apps/web`) | Menjalankan 91 test otomatis Node (layanan lokal + AI + worker + backup). |
| `python scripts/export_web_seed.py` | Mengekspor seed database bersih + dataset evaluasi ke JSON frontend (butuh `data/app.db` seed bersih dari backend lama). |
| `python scripts/generate_data.py` | Membuat ulang dataset simulasi deterministik (`data/simulated/`, `data/examples/`). |
| `python scripts/bootstrap.py [--reseed]` | (Legacy) Menyiapkan lingkungan Python/backend lama; tidak diperlukan untuk menjalankan web statis. |
| `python scripts/evaluate_model.py` | (Legacy) Menulis ulang `reports/model_evaluation.json` dari layanan AI Python. |
| `node scripts/dev.mjs` | (Legacy) Menjalankan backend Python + frontend lama sekaligus. |

> Catatan Windows: bila path repositori mengandung `&` atau PowerShell memblokir `npm.ps1`, panggil `node`/`.venv` langsung seperti pada tabel.

## Variabel Lingkungan

Aplikasi web statis **tidak memerlukan variabel lingkungan**. Tidak ada `.env` yang dibaca saat build/runtime frontend. File `.env.example` dan variabel backend (`APP_SECRET`, `DATABASE_PATH`, `AI_SERVICE_URL`, `CORS_ORIGINS`, `AI_CONTAMINATION`, `AI_MIN_DAYS`, `AI_MAX_ROWS`, `VITE_API_BASE_URL`, `VITE_PROXY_TARGET`, `AI_PORT`/`API_PORT`/`WEB_PORT`) hanya relevan untuk backend lama di `services/` dan tidak dipakai oleh aplikasi web.

## Struktur Proyek

```
apps/web/                     Frontend React + TypeScript + Vite + Tailwind v4 (aplikasi mandiri)
  src/pages/                  Login, Dashboard, Kampanye, Detail, Input Performa, Analisis, Laporan, Pengguna, Akses Ditolak
  src/components/             AppShell, BackupRestoreCard, ModelInfoCard, form, modal, grafik, AnomalyCard, tab laporan, states
  src/lib/api.ts              Facade 26 method kontrak + 3 method cadangan lokal
  src/lib/local/              Layanan lokal: errors, storage, crypto, session, db, domain, validate, auth, users,
                              campaigns, performance, detections, dashboard, reports, meta, analysis, backup, files
  src/lib/local/ai/           detector.ts, evaluation.ts, worker.ts, bridge.ts (Isolation Forest di TypeScript)
  src/lib/local/seedData.json           Seed demo (4 pengguna / 10 kampanye / 455 performa / 455 deteksi)
  src/lib/local/evaluationDataset.json  Dataset evaluasi model (dari data/simulated)
  src/auth/                   AuthProvider (sesi lokal) + guards (RequireAuth, RoleRoute)
  tests/                      13 berkas Node test (91 test, 15 suite) + helpers.ts
vercel.json                   Konfigurasi deploy statis Vercel (root repo)
services/                     Backend lama FastAPI API + AI (referensi historis, tidak dipakai web)
scripts/                      export_web_seed.py (aktif untuk seed) + skrip Python/Node legacy
data/                         Dataset dummy deterministik + contoh CSV + database SQLite lama
reports/                      model_evaluation.json (referensi evaluasi)
supabase/                     Migration PostgreSQL + RLS (artefak jalur produksi lama)
docs/                         ARCHITECTURE, SYSTEM_FLOW, TESTING, DEPLOYMENT, MODEL_EVALUATION, PRD_TRACEABILITY, evidence/, specs/
```

## Dokumen

| Dokumen | Isi |
|---|---|
| [`AGENTS.md`](AGENTS.md) | Panduan coding agent: stack, perintah, aturan kode, jebakan, alur commit. |
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | Arsitektur aplikasi lokal (LocalStorage, Web Crypto, Web Worker), modul, kontrak API & kode error, model AI, catatan backend lama. |
| [`docs/SYSTEM_FLOW.md`](docs/SYSTEM_FLOW.md) | Alur end-to-end lokal: autentikasi, input performa/CSV, analisis AI, tindak lanjut, laporan, cadangan/restore/reset. |
| [`docs/TESTING.md`](docs/TESTING.md) | 91 test Node, verifikasi E2E browser 25 Des 2026, evaluasi model, cara reproduksi, catatan evidence lama. |
| [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) | Deployment statis Vercel tanpa backend, batasan penyimpanan browser, dan catatan jalur backend lama. |
| [`docs/MODEL_EVALUATION.md`](docs/MODEL_EVALUATION.md) | Metrik evaluasi, tabel per jenis/kanal/kampanye, daftar false positive, keterbatasan, port TypeScript. |
| [`docs/PRD_TRACEABILITY.md`](docs/PRD_TRACEABILITY.md) | Keterlacakan FR-01..FR-06, matriks role, NFR, T-01..T-15 ke implementasi lokal + test Node + bukti. |
| [`docs/specs/2026-12-21-ai-campaign-monitoring-design.md`](docs/specs/2026-12-21-ai-campaign-monitoring-design.md) | Dokumen desain awal yang disetujui. |

## Keterbatasan & Catatan

- **Data tersimpan per browser**: LocalStorage terikat pada origin dan perangkat; tidak ada sinkronisasi antar perangkat/pengguna. Kapasitas LocalStorage umumnya 5–10 MB; kegagalan kuota ditampilkan sebagai `507 storage_full`. Gunakan cadangan JSON untuk memindahkan/menyimpan data.
- **Keamanan sisi klien**: hashing kata sandi (PBKDF2) dan token HMAC berjalan di browser; secret sesi juga tersimpan di LocalStorage. Ini bukan batas keamanan setara server — siapa pun yang memiliki akses ke browser/DevTools dapat membaca data lokal. Jangan gunakan untuk data klien nyata; aplikasi ini adalah demo data dummy.
- **Model AI** hanya mendeteksi dan memberi saran; keputusan tetap pada Marketing Staff dan sistem tidak mengubah anggaran iklan otomatis. Peringatan palsu atau anomali terlewat mungkin terjadi (lihat [`docs/MODEL_EVALUATION.md`](docs/MODEL_EVALUATION.md)).
- **Backend lama & jalur Supabase tidak dihapus**: `services/`, skrip Python/Node lama, dan `supabase/` dipertahankan sebagai referensi historis; tidak dipakai oleh aplikasi web statis dan tidak diperlukan untuk deployment Vercel.
- Ekspor laporan tersedia dalam CSV (PDF opsional tidak dibuat).
- Repositori GitHub: pembuatan repositori GitHub, penambahan remote, dan `git push` dilakukan **setelah izin pengguna**.
