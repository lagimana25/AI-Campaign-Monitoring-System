# AI Campaign Monitoring System

Sistem informasi berbasis web untuk memantau performa banyak kampanye iklan digital dan mendeteksi kampanye yang performanya tidak normal menggunakan **Isolation Forest** (scikit-learn). Hasil deteksi ditampilkan sebagai peringatan lengkap dengan tingkat keparahan, alasan, dan saran evaluasi, lalu ditindaklanjuti dan diekspor menjadi laporan.

> **Seluruh data dalam sistem ini adalah DATA DUMMY** (nama klien, kampanye, akun, dan angka performa bersifat fiktif). Tidak ada data pribadi, data klien, atau data Dentsu yang asli. Profil perusahaan di PRD hanya bersumber dari informasi publik.

Studi kasus: Dentsu Indonesia (iProspect, Carat, Dentsu Creative) — dokumen kebutuhan: PRD v1.0.

## Fitur

| Kode | Fitur | Admin | Marketing Staff |
|---|---|---|---|
| FR-01 | Login/logout & pendaftaran mandiri (auto-login sebagai Marketing Staff) dengan email & kata sandi, sesi JWT, menu & halaman dibatasi per role | Ya | Ya |
| FR-02 | Dashboard role-aware: Admin memantau kampanye, biaya, anomali terbuka, aktivitas analisis tim, dan pengguna; Marketing Staff memantau performa, kesiapan analisis, rekomendasi AI, dan status kampanye (kartu ringkasan, grafik tren, filter periode/kanal) | Ya | Ya |
| FR-03 | Kelola kampanye (tambah, ubah, hapus dengan konfirmasi cascade), pencarian & filter | Ya | Lihat saja |
| FR-04 | Input performa harian manual atau impor CSV (pratinjau valid/tidak valid, validasi, konfirmasi timpa duplikat, metrik turunan) | — | Ya |
| FR-05 | Analisis AI Isolation Forest per kampanye / semua kampanye / rentang tanggal, minimal 14 hari | — | Ya |
| FR-06 | Laporan per kampanye & laporan keseluruhan (filter periode/kanal/klien, ekspor CSV) dan tindak lanjut anomali | Laporan keseluruhan + baca hasil/tindak lanjut | Laporan per kampanye + ubah tindak lanjut |
| — | Kelola pengguna (tambah, ubah nama/role/password; pendaftaran mandiri selalu Marketing Staff) | Ya | Daftar mandiri |

- **Pemisahan ruang kerja role**: Admin memakai "Ruang Admin" (Dashboard, Kampanye, Laporan, Kelola Pengguna) dan Marketing Staff memakai "Ruang Marketing" (Dashboard, Kampanye, Operasional Harian: Input Performa & Analisis AI, Laporan). Kop/header menampilkan role aktif, halaman "Akses Ditolak" menjelaskan batas kewenangan secara kontekstual, dan CTA/tindak lanjut menyesuaikan role (Admin memantau hasil analisis secara read-only). Batas yang sama ditegakkan di API (`require_admin`/`require_staff`), termasuk `GET /api/performance/sample-csv` yang khusus Marketing Staff.
- **Pendaftaran mandiri (self-registration)**: halaman Masuk menyediakan mode "Daftar sebagai Marketing Staff" (nama lengkap, email, kata sandi + konfirmasi, tanpa pilihan role). `POST /api/auth/register` bersifat publik dan selalu membuat akun `marketing_staff` (field `role` diabaikan), lalu langsung masuk otomatis (auto-login). Email duplikat (case-insensitive) → `409 email_taken`. Role Admin tetap hanya berasal dari seed atau promosi oleh Admin lain via menu Kelola Pengguna.
- **Tindak lanjut anomali**: status `Baru` → `Sedang Ditinjau` → `Selesai` beserta catatan; kampanye kembali "Normal" bila seluruh anomali selesai ditindaklanjuti.
- **Tahan kegagalan AI**: bila layanan AI mati, API mengembalikan `503 ai_unavailable` tanpa menulis data, dan pengguna melihat pesan jelas + tombol "Coba lagi"; fitur lain tetap berjalan.
- **Data Dummy** ditampilkan sebagai badge di shell aplikasi.
- Antarmuka bahasa Indonesia, responsif dari desktop hingga 390px.

## Arsitektur Singkat

```
Browser (React 19 + Vite :5173, proxy /api)
        │
        ▼
API lokal FastAPI :8000  (BFF: JWT, otorisasi role, SQLite data/app.db, laporan, CSV)
        │  HTTP POST /analyze (timeout 20 dtk)
        ▼
Layanan AI FastAPI :8001  (IsolationForest + StandardScaler, scikit-learn)
```

- Runtime lokal memakai **FastAPI API + SQLite** sebagai pengganti jalur Supabase untuk pengembangan/demo/uji.
- Jalur produksi sesuai PRD (**React + Supabase Auth/PostgREST/RLS + FastAPI AI**) tersedia sebagai artefak migration di `supabase/` (belum dieksekusi; lihat `supabase/README.md`).
- Deployment online (frontend Vercel + backend Docker dengan volume persisten): lihat [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md).
- Detail: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) dan [`docs/SYSTEM_FLOW.md`](docs/SYSTEM_FLOW.md).

## Prasyarat

- **Python 3.10+** (diuji pada 3.13)
- **Node.js 20.19+ dan npm** (diuji pada Node 26 — dibutuhkan oleh Vite 8)
- Git (opsional untuk menjalankan; wajib untuk riwayat commit)
- Tidak memerlukan Docker, akun Supabase, atau koneksi internet selain saat pertama kali memasang dependensi.

## Instalasi Cepat

Jalankan dari root repositori (di Windows gunakan PowerShell/CMD):

```powershell
python scripts/bootstrap.py     # siapkan .venv, dependensi Python, .env, dependensi frontend, seed DB, evaluasi model
node scripts/dev.mjs            # jalankan AI (:8001), API (:8000), Web (:5173) sekaligus
```

Buka **http://127.0.0.1:5173**. Hentikan semua layanan dengan `Ctrl+C`.

`bootstrap.py` bersifat idempoten dan melakukan:

1. Membuat virtual env `.venv` bila belum ada.
2. Memasang dependensi Python dari `requirements.txt` (FastAPI, scikit-learn, PyJWT, pytest, dll.).
3. Membuat `.env` dari `.env.example` dengan `APP_SECRET` acak bila `.env` belum ada (tidak menimpa `.env` yang sudah ada).
4. Menjalankan `npm ci` di `apps/web` bila `node_modules` belum ada.
5. Mengisi database demo `data/app.db` (10 kampanye, 4 kanal, 455 baris performa, 37 anomali) bila belum ada.
6. Menjalankan evaluasi model dan menulis `reports/model_evaluation.json`.

Opsi `bootstrap.py`: `--reseed` (kosongkan & isi ulang DB demo), `--force-install` (pasang ulang dependensi Python), `--reinstall-frontend`, `--skip-frontend`, `--skip-evaluate`.

`scripts/dev.mjs` memeriksa prasyarat dan ketersediaan port terlebih dahulu, menjalankan ketiga layanan dengan log berprefiks (`ai`, `api`, `web`), lalu mengumumkan alamat saat semua siap. Gunakan `node scripts/dev.mjs --check` untuk hanya memeriksa. Port dapat diubah lewat environment `AI_PORT`, `API_PORT`, `WEB_PORT`. Bila salah satu layanan berhenti, layanan lain ikut dihentikan.

### Instalasi Manual (tanpa bootstrap)

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
Copy-Item .env.example .env            # lalu isi APP_SECRET dengan string acak minimal 32 karakter
cd apps\web; npm ci; cd ..\..
.\.venv\Scripts\python.exe scripts\seed_demo.py
.\.venv\Scripts\python.exe scripts\evaluate_model.py
node scripts/dev.mjs
```

Dokumentasi API interaktif: http://127.0.0.1:8000/api/docs (Swagger UI) dan http://127.0.0.1:8001/docs (layanan AI).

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
- Reset kapan saja: `python scripts/bootstrap.py --reseed`.

## Daftar Skrip

| Perintah | Fungsi |
|---|---|
| `python scripts/bootstrap.py [opsi]` | Menyiapkan seluruh lingkungan pengembangan dari nol. |
| `node scripts/dev.mjs [--check]` / `npm run dev` / `npm run dev:check` | Menjalankan (atau memeriksa) AI + API + Web sekaligus. |
| `python scripts/generate_data.py` | Membuat ulang dataset simulasi deterministik (`data/simulated/`, `data/examples/`). |
| `python scripts/seed_demo.py [--if-empty]` | Mereset tabel runtime lokal dan memuat data dummy + hasil analisis awal + status tindak lanjut contoh; `--if-empty` hanya mengisi database yang masih kosong. |
| `python scripts/start_api.py` | Entry point API untuk hosting online: seed demo otomatis bila database kosong lalu menjalankan Uvicorn di `0.0.0.0:$PORT`. |
| `docker build -f Dockerfile.api .` / `docker build -f Dockerfile.ai .` | Membangun image container API (dengan volume `/data`) dan layanan AI untuk deployment publik; lihat [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md). |
| `python scripts/evaluate_model.py` | Mengevaluasi Isolation Forest pada dataset berlabel; menulis `reports/model_evaluation.json`. |
| `python scripts/benchmark_nfr.py` | Benchmark NFR terhadap layanan berjalan: dashboard, laporan, ekspor, login, dan analisis 1.000 baris end-to-end (memakai kampanye sementara lalu menghapusnya). |
| `.\.venv\Scripts\python.exe -m pytest services\api\tests services\ai\tests -q --no-header -p no:cacheprovider` | Menjalankan 90 unit/integration test. |
| `node node_modules/typescript/bin/tsc -b --pretty false` (di `apps/web`) | Typecheck TypeScript. |
| `node node_modules/vite/bin/vite.js build` (di `apps/web`) | Build produksi frontend ke `apps/web/dist`. |

> Catatan Windows: bila path repositori mengandung karakter `&` atau PowerShell memblokir `npm.ps1`, panggil `node`/`.venv` langsung seperti pada tabel.

## Variabel Lingkungan

Salin dari `.env.example` (dibuat otomatis oleh `bootstrap.py` dengan `APP_SECRET` acak).

| Variabel | Default | Keterangan |
|---|---|---|
| `APP_SECRET` | nilai dev (hanya bila `.env` tidak ada) | Kunci tanda tangan JWT HS256; wajib acak panjang di produksi. |
| `ACCESS_TOKEN_EXPIRE_MINUTES` | `480` | Masa berlaku token (menit). |
| `DATABASE_PATH` | `data/app.db` | Lokasi database SQLite lokal. |
| `AI_SERVICE_URL` | `http://127.0.0.1:8001` | Alamat layanan AI (diatur otomatis oleh `scripts/dev.mjs`). |
| `AI_TIMEOUT_SECONDS` | `20` | Batas waktu panggilan API → layanan AI. |
| `CORS_ORIGINS` | `http://localhost:5173,http://127.0.0.1:5173` | Origin frontend yang diizinkan. |
| `AI_CONTAMINATION` | `0.07` | Proporsi anomali Isolation Forest (di-clamp 0.05–0.10). |
| `AI_MIN_DAYS` | `14` | Minimum hari data untuk analisis (dipakai API & AI). |
| `AI_MAX_ROWS` | `5000` | Batas jumlah baris per panggilan analisis. |
| `VITE_API_BASE_URL` | kosong | Base URL API untuk frontend (origin `http(s)`, tanpa `/api`); kosong = memakai proxy Vite `/api` saat lokal. Wajib diisi URL publik API untuk Vercel. |
| `SEED_DEMO_ON_EMPTY` | `1` | Dipakai `scripts/start_api.py`: seed data dummy otomatis bila database online masih kosong; set `0` untuk menonaktifkan. |
| `VITE_PROXY_TARGET` | `http://127.0.0.1:8000` | Target proxy `/api` Vite (diatur `scripts/dev.mjs`). |
| `AI_PORT` / `API_PORT` / `WEB_PORT` | `8001` / `8000` / `5173` | Port layanan untuk `scripts/dev.mjs`. |

`.env` sudah masuk `.gitignore`; hanya `.env.example` yang di-commit.

## Pengujian & Evaluasi Model

- **90 test lulus** (`pytest`): 65 test API (auth & pengguna termasuk 4 test pendaftaran mandiri, kampanye, performa & CSV, analisis AI, dashboard & laporan, serta 19 test matriks RBAC di `test_rbac.py`) + 25 test layanan AI (detektor, API, termasuk analisis 1.000 baris < 10 detik dan recall ≥ 80%). Rincian di [`docs/TESTING.md`](docs/TESTING.md).
- **Evaluasi model** (dataset 455 baris, 28 anomali disisipkan): recall **100%** (target ≥ 80%), precision **75,68%**, F1 **86,15%**, accuracy **98,02%** (TP 28, FP 9, FN 0, TN 418). Laporan lengkap: [`docs/MODEL_EVALUATION.md`](docs/MODEL_EVALUATION.md) dan `reports/model_evaluation.json`.
- **Benchmark NFR**: dashboard median **26,7 ms** (target < 3 detik); analisis 1.000 baris end-to-end via API median **1,26 detik** (target < 10 detik) — detail dan tabel lengkap di `docs/TESTING.md`.
- **Bukti E2E**: 48 screenshot & CSV di `docs/evidence/` (login, dashboard, CRUD, CSV, analisis, kegagalan AI, tindak lanjut, laporan, ekspor, tampilan mobile) — dipetakan ke skenario T-01..T-15 di `docs/TESTING.md` dan [`docs/PRD_TRACEABILITY.md`](docs/PRD_TRACEABILITY.md).

## Struktur Proyek

```
├── apps/web/                 Frontend React + TypeScript + Vite + Tailwind v4
│   ├── src/pages/            Login, Dashboard, Kampanye, Detail, Input Performa, Analisis, Laporan, Pengguna, Akses Ditolak
│   ├── src/components/       AppShell, form, modal, grafik, kartu anomali, tab laporan, states
│   ├── src/lib/              api.ts (kontrak endpoint), types.ts, format.ts, labels.ts
│   └── src/auth/             AuthProvider (JWT + user), guards (RequireAuth, RoleRoute)
├── services/
│   ├── api/                  FastAPI API lokal + SQLite (routers, security, errors, tests)
│   │   ├── api_service/      schema_sqlite.sql, domain.py, ai_client.py, config.py, ...
│   │   └── tests/            65 test
│   └── ai/                   FastAPI layanan AI (detector.py, main.py, tests; 25 test)
├── scripts/                  bootstrap.py, dev.mjs, generate_data.py, seed_demo.py, evaluate_model.py, benchmark_nfr.py
├── data/
│   ├── simulated/            Dataset dummy deterministik (CSV)
│   └── examples/             Contoh CSV unggahan
├── reports/                  model_evaluation.json
├── supabase/                 Migration PostgreSQL + RLS + README (jalur produksi, artefak)
├── docs/                     Dokumentasi + specs/ + evidence/
├── AGENTS.md                 Panduan ringkas untuk coding agent (wajib dibaca sebelum mengubah kode)
├── package.json              Skrip root (npm run dev / dev:check)
├── requirements.txt          Dependensi Python
└── .env.example              Contoh konfigurasi environment
```

## Dokumen

| Dokumen | Isi |
|---|---|
| [`AGENTS.md`](AGENTS.md) | Panduan coding agent: stack, perintah, aturan kode, jebakan, alur commit. |
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | Komponen, port, kontrak endpoint & kode error, skema data, model AI, keputusan desain. |
| [`docs/SYSTEM_FLOW.md`](docs/SYSTEM_FLOW.md) | Diagram alur end-to-end, sekuens analisis & kegagalan AI, state machine tindak lanjut, alur laporan. |
| [`docs/TESTING.md`](docs/TESTING.md) | 90 test, bukti E2E (screenshot/CSV), hasil benchmark NFR, cara reproduksi. |
| [`docs/MODEL_EVALUATION.md`](docs/MODEL_EVALUATION.md) | Metrik evaluasi, tabel per jenis/kanal/kampanye, daftar false positive, keterbatasan. |
| [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) | Deployment online: Vercel env `VITE_API_BASE_URL`, Docker API/AI, volume persisten, seed akun demo, CORS, verifikasi. |
| [`docs/PRD_TRACEABILITY.md`](docs/PRD_TRACEABILITY.md) | Keterlacakan FR-01..FR-06, matriks role, NFR, T-01..T-15 → kode/test/bukti. |
| [`docs/specs/2026-12-21-ai-campaign-monitoring-design.md`](docs/specs/2026-12-21-ai-campaign-monitoring-design.md) | Dokumen desain yang disetujui. |
| [`supabase/README.md`](supabase/README.md) | Pemetaan tipe SQLite → PostgreSQL, matriks RLS, cara menerapkan migration. |

## Keterbatasan & Catatan

- **Jalur Supabase belum dieksekusi**: migration `supabase/migrations/0001_schema.sql` dan `0002_rls.sql` disediakan sebagai artefak siap pakai, tetapi belum diterapkan ke proyek Supabase sungguhan (tidak ada Supabase CLI/Docker/kredensial di lingkungan pengembangan). Runtime yang diuji adalah API lokal + SQLite.
- Model AI hanya membantu mendeteksi dan memberi saran; keputusan tetap pada Marketing Staff dan sistem tidak mengubah anggaran iklan otomatis. Peringatan palsu atau anomali terlewat mungkin terjadi (lihat `docs/MODEL_EVALUATION.md`).
- Ekspor laporan tersedia dalam CSV (PDF opsional tidak dibuat).
- Repositori GitHub: riwayat commit tersedia di repositori git lokal (`main`). Pembuatan repositori GitHub dan `git push` dilakukan **setelah izin pengguna**.
