# AGENTS.md — Panduan Coding Agent

Panduan ringkas untuk agent AI maupun kontributor manusia yang bekerja di repositori **AI Campaign Monitoring System** (studi kasus PRD Dentsu Indonesia; seluruh data adalah **data dummy**).

## Stack

| Lapisan | Teknologi | Lokasi |
|---|---|---|
| Frontend | React 19, TypeScript 7, Vite 8, Tailwind CSS v4, TanStack Query v5, React Router v7, Recharts 3 | `apps/web` |
| API lokal (BFF) | Python 3.10+ (diuji 3.13), FastAPI, Uvicorn, Pydantic v2, PyJWT HS256, SQLite | `services/api` |
| Layanan AI | FastAPI + scikit-learn (`IsolationForest`, `StandardScaler`) | `services/ai` |
| Jalur produksi | PostgreSQL + RLS (Supabase) — **artefak, belum dijalankan** | `supabase/` |

## Struktur Folder

```
apps/web/                 Frontend Vite + React (src/pages, src/components, src/lib, src/auth)
services/api/             FastAPI API lokal (api_service/routers, schema_sqlite.sql, tests; 65 test)
services/ai/              FastAPI AI (ai_service/detector.py, main.py, tests; 25 test)
scripts/                  bootstrap.py, dev.mjs, generate_data.py, seed_demo.py, evaluate_model.py, benchmark_nfr.py
data/simulated/           Dataset dummy deterministik (campaigns, performance, ground_truth)
data/examples/            Contoh CSV unggahan (berisi baris valid & tidak valid)
reports/model_evaluation.json  Output evaluasi model (dibaca endpoint /api/meta/model-evaluation)
supabase/                 Migration PostgreSQL + RLS + README (jalur produksi)
docs/                     ARCHITECTURE, SYSTEM_FLOW, TESTING, MODEL_EVALUATION, PRD_TRACEABILITY, specs/, evidence/
```

## Perintah Penting

Jalankan dari root repositori. **Penting:** path repositori ini mengandung karakter `&`; jangan memakai shim `.bin` / `npm run typecheck` / `npm run build` untuk pemeriksaan langsung — panggil Node atau Python secara eksplisit.

```powershell
# 1) Siapkan lingkungan (sekali saja; idempoten)
python scripts/bootstrap.py                 # .venv, dependensi, .env (APP_SECRET acak), npm ci, seed, evaluasi model
python scripts/bootstrap.py --reseed        # reset database demo ke seed bersih (data dummy)

# 2) Jalankan semua layanan (AI 8001, API 8000, Web 5173)
node scripts/dev.mjs                        # atau: npm run dev
node scripts/dev.mjs --check                # hanya periksa prasyarat & port

# 3) Pengujian
.\.venv\Scripts\python.exe -m pytest services\api\tests services\ai\tests -q --no-header -p no:cacheprovider   # 90 test
.\.venv\Scripts\python.exe scripts\evaluate_model.py        # tulis ulang reports/model_evaluation.json
.\.venv\Scripts\python.exe scripts\benchmark_nfr.py         # benchmark NFR (layanan harus berjalan; kampanye bench dihapus otomatis)
cd apps\web
node node_modules/typescript/bin/tsc -b --pretty false      # typecheck (exit 0)
node node_modules/vite/bin/vite.js build                    # build produksi ke apps/web/dist
```

- Port layanan dapat diubah lewat env `AI_PORT`, `API_PORT`, `WEB_PORT` (dipakai `scripts/dev.mjs`).
- `scripts/dev.mjs` menghentikan layanan lain bila salah satu layanan mati.
- Akun demo: `admin@monitor.local / Admin123!`, `bagas@monitor.local / Admin123!` (Admin), `staff@monitor.local / Staff123!`, `dimas@monitor.local / Staff123!` (Marketing Staff).
- Pendaftaran mandiri: pengguna umum dapat mendaftar dari `/login` (mode "Daftar sebagai Marketing Staff", `POST /api/auth/register` publik) dan selalu mendapat role `marketing_staff` + auto-login; role Admin hanya dari seed atau promosi Admin lain lewat `PATCH /api/users/{user_id}`.

## Aturan Kode

- **Bahasa Indonesia** untuk seluruh teks UI, pesan error, komentar penjelas, dan dokumentasi. Kode (nama variabel/fungsi/tabel) berbahasa Inggris.
- **Format error API konsisten**: `{"detail": {"code": "...", "message": "...", "fields"?: {...}}}` lewat `AppError` di `services/api/api_service/errors.py`. Jangan mengembalikan string error mentah untuk error domain.
- **Otorisasi di API adalah sumber kebenaran** (`Depends(require_admin)` / `require_staff` / `get_current_user`); frontend menambah route guard + menu role-aware (halaman "Akses Ditolak") tetapi bukan pengganti otorisasi API.
- **Rahasia hanya di `.env`** (di-ignore). Jangan pernah commit `.env`, token, atau kredensial. `.env.example` hanya berisi placeholder.
- **Jangan ubah seed lama tanpa memperbarui dokumentasi angka** (lihat `docs/TESTING.md` dan `README.md`); seed memakai UUID deterministik (`uuid5`) sehingga ID kampanye stabil.
- **Data Dummy**: label "Data Dummy" wajib tampil di shell aplikasi; jangan menambah data klien nyata.
- **Model AI**: fitur, parameter, skor, severity, alasan, saran, dan minimal 14 hari mengikuti PRD Bagian 10 (lihat `docs/ARCHITECTURE.md`). Perubahan pada `detector.py` wajib diikuti `scripts/evaluate_model.py` dan memastikan recall ≥ 80%.
- **Konsisten dengan pola sekitarnya**: token warna Tailwind v4 di `apps/web/src/index.css` (`@theme`), kelas utilitas mentah `.card`, `.btn-*`, `.badge-*`, `.input`, `.table-scroll`, `table.data`; ikon `lucide-react`; angka monospace `font-mono`/`.num-cell`; format Rupiah & tanggal Indonesia di `apps/web/src/lib/format.ts`.
- **Migrasi Supabase** (`supabase/migrations/*.sql`) harus selaras dengan `services/api/api_service/schema_sqlite.sql` dan matriks RLS di `supabase/README.md`.
- **Dokumentasi** yang perlu dijaga sinkron: `README.md`, `docs/ARCHITECTURE.md`, `docs/SYSTEM_FLOW.md`, `docs/TESTING.md`, `docs/MODEL_EVALUATION.md`, `docs/PRD_TRACEABILITY.md`.

## Jebakan yang Sudah Diketahui

- **Path mengandung `&`** (mis. `Sistem_Campign & Monitoring_UAS`): `npm.cmd run ...` / shim `.bin` bisa gagal di sebagian shell. Gunakan `node node_modules/typescript/bin/tsc`, `node node_modules/vite/bin/vite.js`, dan `.\.venv\Scripts\python.exe` langsung; `scripts/dev.mjs` sudah menangani ini (memanggil Vite via Node).
- **Laporan per kampanye di React Query** memakai `staleTime: 15_000` + `placeholderData` kondisional. Mereset filter ke data yang baru diambil < 15 detik tidak memicu request jaringan (bukan bug). Jangan menunggu `waitForResponse` untuk reset tersebut di E2E.
- **Layanan AI mati**: API mengembalikan `503 ai_unavailable` setelah connect gagal (±2 dtk) atau timeout 20 dtk, dan **tidak menulis apa pun** ke DB sebelum semua panggilan AI sukses. Frontend menampilkan pesan + tombol "Coba lagi".
- **Playwright + transisi CSS**: animasi `.btn`/toast bisa macet di `currentTime 0` pada browser otomasi; panggil `document.getAnimations().forEach(a => a.finish())` sebelum screenshot. Ini artefak otomasi, bukan bug produk.
- **`data/app.db` termutasi oleh E2E**; setelah uji yang mengubah data jalankan `python scripts/bootstrap.py --reseed` agar kembali ke seed bersih (455 baris, 37 anomali: `done` 23 / `reviewing` 7 / `new` 7).
- **Angka di screenshot/CSV evidence 01–35** sebagian diambil saat DB termutasi E2E; angka seed bersih yang menjadi acuan ada di `docs/TESTING.md`.

## Kriteria Selesai Sebelum Mengklaim Perbaikan

1. `pytest` kedua layanan lulus (90 test).
2. `tsc -b` exit 0 dan `vite build` sukses (bila frontend berubah).
3. `scripts/evaluate_model.py` dijalankan ulang bila `detector.py`/dataset berubah; recall ≥ 80%.
4. Perubahan UI diverifikasi di desktop (1440px) dan mobile (390px) tanpa overflow horizontal.
5. Dokumentasi terkait diperbarui (termasuk tabel test/bukti di `docs/TESTING.md` dan `docs/PRD_TRACEABILITY.md`).

## Aturan Git & GitHub

- Commit bertahap per fitur/tahap dengan pesan jelas (mis. `feat(ai): ...`, `feat(api): ...`, `feat(web): ...`, `docs: ...`).
- **Minta izin pengguna sebelum membuat repositori GitHub, menambah remote, atau `git push`.** Jangan pernah force-push atau menulis kredensial ke riwayat git.
