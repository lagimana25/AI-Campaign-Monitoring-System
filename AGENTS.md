# AGENTS.md — Panduan Coding Agent

Panduan ringkas untuk agent AI maupun kontributor manusia yang bekerja di repositori **AI Campaign Monitoring System** (studi kasus PRD Dentsu Indonesia; seluruh data adalah **data dummy**).

## Status Arsitektur Aktif (setelah migrasi tahap 5)

- **Runtime web aktif**: aplikasi mandiri React 19 + TypeScript 7 + Vite 8 + Tailwind v4 yang berjalan **100% di browser** — LocalStorage (`campaign-monitor-db-v1`) + Web Worker (`assets/worker-*.js`) untuk Isolation Forest TypeScript. Tidak ada backend, proxy `/api`, `.env`, atau `VITE_API_BASE_URL` saat runtime. Dapat di-deploy statis ke Vercel (`vercel.json`).
- Facade `apps/web/src/lib/api.ts` mempertahankan 26 method kontrak lama + 3 method cadangan lokal (`downloadBackup`, `importBackup`, `resetDemoData`). Logika domain ada di `apps/web/src/lib/local/*` dan `ai/*`.
- Test aktif: **91 test Node** di `apps/web/tests` (`node --test tests/*.test.ts`, 13 berkas `*.test.ts` + `helpers.ts`).
- **Backend lama & artefak jalur produksi Supabase tidak dihapus** dan tidak dipakai runtime web: `services/api`, `services/ai` (90 test pytest), `supabase/`, `Dockerfile.*`, `scripts/*.py`/`dev.mjs` lama. Perlakukan sebagai referensi historis.

## Stack

| Lapisan | Teknologi | Lokasi | Status |
|---|---|---|---|
| Frontend (runtime aktif) | React 19, TypeScript 7, Vite 8, Tailwind CSS v4, TanStack Query v5, React Router v7, Recharts 3, LocalStorage, Web Worker | `apps/web` | Aktif |
| Layanan lokal & AI (runtime aktif) | TypeScript (`src/lib/local/*`, `ai/detector.ts` port Isolation Forest/scikit-learn, `ai/evaluation.ts`, `ai/worker.ts`, `ai/bridge.ts`) | `apps/web/src/lib/local` | Aktif |
| Backend lama (referensi) | Python 3.13, FastAPI, Uvicorn, Pydantic v2, PyJWT HS256, SQLite | `services/api` | Tidak dipakai web |
| Layanan AI lama (referensi) | FastAPI + scikit-learn (`IsolationForest`, `StandardScaler`) | `services/ai` | Tidak dipakai web |
| Jalur produksi lama (artefak) | PostgreSQL + RLS (Supabase) — belum dijalankan | `supabase/` | Artefak historis |

## Struktur Folder

```
apps/web/                 Aplikasi mandiri Vite + React (src/pages, src/components, src/lib, src/lib/local, src/lib/local/ai, src/auth, tests, vercel.json)
vercel.json               Konfigurasi deploy statis Vercel (framework vite, output apps/web/dist)
services/api/             (Legacy) FastAPI API lokal (api_service/routers, schema_sqlite.sql, tests; 65 test)
services/ai/              (Legacy) FastAPI AI (ai_service/detector.py, main.py, tests; 25 test)
scripts/export_web_seed.py  Ekspor seed + dataset evaluasi JSON untuk frontend (butuh data/app.db bersih)
scripts/                  (Legacy) bootstrap.py, dev.mjs, generate_data.py, seed_demo.py, evaluate_model.py, benchmark_nfr.py
data/simulated/           Dataset dummy deterministik (campaigns, performance, ground_truth)
data/examples/            Contoh CSV unggahan (berisi baris valid & tidak valid)
reports/model_evaluation.json  Referensi angka evaluasi model (runtime web menghitung via TS dari evaluationDataset.json)
supabase/                 (Legacy) Migration PostgreSQL + RLS + README
docs/                     ARCHITECTURE, SYSTEM_FLOW, DEPLOYMENT, TESTING, MODEL_EVALUATION, PRD_TRACEABILITY, specs/, evidence/
```

## Perintah Penting

Jalankan dari root repositori. **Penting:** path repositori ini mengandung karakter `&`; jangan memakai shim `.bin` / `npm run typecheck` / `npm run build` untuk pemeriksaan langsung — panggil Node atau Python secara eksplisit.

```powershell
# --- Runtime web aktif (tanpa backend) ---
cd apps\web
npm ci                                                       # sekali saja
node node_modules/typescript/bin/tsc -b --pretty false       # typecheck (exit 0)
node node_modules/vite/bin/vite.js build                     # build produksi ke apps/web/dist
node --test tests/*.test.ts                                  # 91 test lokal (Node test runner)
node node_modules/vite/bin/vite.js preview --port 4173       # pratinjau http://localhost:4173

# --- Backend lama (hanya referensi historis; tidak diperlukan runtime web) ---
python scripts/bootstrap.py                 # .venv, dependensi, .env, npm ci, seed SQLite, evaluasi Python
python scripts/bootstrap.py --reseed        # reset data/app.db ke seed bersih
node scripts/dev.mjs                        # menjalankan AI 8001, API 8000, Web 5173 versi lama
.\.venv\Scripts\python.exe -m pytest services\api\tests services\ai\tests -q --no-header -p no:cacheprovider   # 90 test legacy
```

- Deploy statis: `vercel.json` di root (install `cd apps/web && npm ci`, build `cd apps/web && npm run build`, output `apps/web/dist`, rewrite SPA). Tanpa Environment Variables. Lihat `docs/DEPLOYMENT.md`.
- Aplikasi web tidak memakai `AI_PORT`/`API_PORT`/`WEB_PORT`; port web `5173` (dev) dan `4173` (preview).
- Seed web (`apps/web/src/lib/local/seedData.json`): 4 pengguna, 10 kampanye, 455 performa, 455 deteksi, 37 anomali (`done` 23 / `reviewing` 7 / `new` 7). Reset lewat tombol Admin "Reset Data Demo" atau bersihkan LocalStorage `campaign-monitor-db-v1`. Bangun ulang dari SQLite bersih: `python scripts/bootstrap.py --reseed` lalu `python scripts/export_web_seed.py`.
- Akun demo: `admin@monitor.local / Admin123!`, `bagas@monitor.local / Admin123!` (Admin), `staff@monitor.local / Staff123!`, `dimas@monitor.local / Staff123!` (Marketing Staff).
- Pendaftaran mandiri: pengguna umum dapat mendaftar dari `/login` (mode "Daftar sebagai Marketing Staff", `POST /api/auth/register` publik) dan selalu mendapat role `marketing_staff` + auto-login; role Admin hanya dari seed atau promosi Admin lain lewat `PATCH /api/users/{user_id}`.

## Aturan Kode

- **Bahasa Indonesia** untuk seluruh teks UI, pesan error, komentar penjelas, dan dokumentasi. Kode (nama variabel/fungsi/tabel) berbahasa Inggris.
- **Format error konsisten**: `ApiError(status, code, message, fields?)` di `apps/web/src/lib/local/errors.ts` (setara `{"detail": {"code", "message", "fields"?: {...}}}` lama, pesan Bahasa Indonesia via `errorMessage`). Jangan mengembalikan string error mentah untuk error domain. Backend lama memakai `AppError` di `services/api/api_service/errors.py`.
- **Otorisasi di lapisan layanan lokal adalah sumber kebenaran** (`requireUser`/`requireAdmin`/`requireStaff` di `apps/web/src/lib/local/auth.ts`); frontend menambah route guard + menu role-aware (halaman "Akses Ditolak") tetapi bukan pengganti otorisasi layanan. Jangan melemahkan matriks RBAC saat menambah method `api.ts`.
- **Rahasia hanya di `.env`** (di-ignore; relevan untuk backend lama). Jangan pernah commit `.env`, token, atau kredensial. `.env.example` hanya berisi placeholder. Web statis tidak membaca `.env`; secret sesi lokal dibuat acak di browser.
- **Jangan ubah seed tanpa memperbarui dokumentasi angka** (lihat `docs/TESTING.md §6` dan `README.md`); seed memakai UUID deterministik (`uuid5`) sehingga ID kampanye stabil. Seed dibangun lewat `scripts/export_web_seed.py`.
- **Data Dummy**: label "Data Dummy" wajib tampil di shell aplikasi; jangan menambah data klien nyata.
- **Model AI**: fitur, parameter, skor, severity, alasan, saran, dan minimal 14 hari mengikuti PRD Bagian 10 (lihat `docs/ARCHITECTURE.md §7`). Port aktif ada di `apps/web/src/lib/local/ai/detector.ts`; perubahan padanya wajib diikuti `evaluation.ts`/`evaluationDataset.json`, test `apps/web/tests/ai*.test.ts`, dan memastikan recall ≥ 80%. Bila backend lama diubah juga, jalankan `scripts/evaluate_model.py`.
- **Konsisten dengan pola sekitarnya**: token warna Tailwind v4 di `apps/web/src/index.css` (`@theme`), kelas utilitas mentah `.card`, `.btn-*`, `.badge-*`, `.input`, `.table-scroll`, `table.data`; ikon `lucide-react`; angka monospace `font-mono`/`.num-cell`; format Rupiah & tanggal Indonesia di `apps/web/src/lib/format.ts`.
- **Migrasi Supabase lama** (`supabase/migrations/*.sql`) adalah artefak historis.
- **Dokumentasi** yang perlu dijaga sinkron: `README.md`, `docs/ARCHITECTURE.md`, `docs/SYSTEM_FLOW.md`, `docs/DEPLOYMENT.md`, `docs/TESTING.md`, `docs/MODEL_EVALUATION.md`, `docs/PRD_TRACEABILITY.md`.

## Jebakan yang Sudah Diketahui

- **Path mengandung `&`** (mis. `Sistem_Campign & Monitoring_UAS`): `npm.cmd run ...` / shim `.bin` bisa gagal di sebagian shell. Gunakan `node node_modules/typescript/bin/tsc`, `node node_modules/vite/bin/vite.js`, dan `node --test tests/*.test.ts` (di `apps/web`) langsung.
- **Laporan per kampanye di React Query** memakai `staleTime: 15_000` + `placeholderData` kondisional. Mereset filter ke data yang baru diambil < 15 detik tidak memicu pemanggilan ulang layanan (bukan bug). Jangan menunggu request jaringan untuk reset tersebut di E2E.
- **Mesin AI gagal**: `analysis.ts` mengembalikan `503 ai_unavailable` dan **tidak menulis apa pun** ke LocalStorage sebelum semua panggilan mesin sukses. Worker yang gagal dimuat jatuh ke eksekusi langsung di thread utama; error domain dari worker diteruskan sebagai error (bukan fallback). Frontend menampilkan kartu "Mesin AI tidak dapat dijalankan" + tombol "Coba lagi".
- **Playwright + transisi CSS**: animasi `.btn`/toast bisa macet di `currentTime 0` pada browser otomasi; panggil `document.getAnimations().forEach(a => a.finish())` sebelum screenshot. Ini artefak otomasi, bukan bug produk.
- **Data browser E2E termutasi**: LocalStorage (`campaign-monitor-db-v1`) berubah oleh input/impor/tindak lanjut/analisis. Setelah uji, login Admin → **Reset Data Demo**, atau bersihkan LocalStorage, agar kembali ke seed bersih (4 pengguna / 10 kampanye / 455 performa / 455 deteksi; 37 anomali: `done` 23 / `reviewing` 7 / `new` 7).
- **`data/app.db` (legacy)** juga dapat termutasi bila backend lama dijalankan/E2E lama; reset dengan `python scripts/bootstrap.py --reseed` bila memakai backend lama.
- **Screenshot/CSV E2E aktif** tersimpan di `apps/web/.playwright-mcp/` (ter-ignore git); `docs/evidence/` lama berasal dari backend lama dan bukan acuan angka runtime web. Angka seed bersih acuan ada di `docs/TESTING.md §6`.

## Kriteria Selesai Sebelum Mengklaim Perbaikan

1. `node --test tests/*.test.ts` di `apps/web` lulus (91 test) dan `node node_modules/typescript/bin/tsc -b --pretty false` exit 0; `node node_modules/vite/bin/vite.js build` sukses bila frontend berubah.
2. Perubahan mesin AI (`src/lib/local/ai/*`) diverifikasi dengan test `ai.test.ts`/`ai-worker.test.ts` dan recall ≥ 80% (evaluasi dihitung dari `evaluationDataset.json`).
3. Perubahan UI diverifikasi di desktop (1440px) dan mobile (390px) tanpa overflow horizontal dan tanpa console error (build produksi `vite preview`).
4. Dokumentasi terkait diperbarui (termasuk tabel test/bukti di `docs/TESTING.md` dan `docs/PRD_TRACEABILITY.md`).
5. Jika backend lama juga diubah: `pytest` 90 test lulus dan `scripts/evaluate_model.py` dijalankan ulang (tidak wajib untuk perubahan web statis).

## Aturan Git & GitHub

- Commit bertahap per fitur/tahap dengan pesan jelas (mis. `feat(ai): ...`, `feat(api): ...`, `feat(web): ...`, `docs: ...`).
- **Minta izin pengguna sebelum membuat repositori GitHub, menambah remote, atau `git push`.** Jangan pernah force-push atau menulis kredensial ke riwayat git.
