# Deployment — AI Campaign Monitoring System

Dokumen ini menjelaskan cara men-deploy aplikasi web statis **AI Campaign Monitoring System** ke Vercel (atau hosting statis lain) **tanpa backend, tanpa database hosting, dan tanpa Environment Variables**. Seluruh data adalah **data dummy** yang tersimpan di LocalStorage browser pengunjung.

## 1. Topologi Deployment

| Komponen | Lokasi | Catatan |
|---|---|---|
| Aplikasi React/Vite | CDN statis Vercel (output `apps/web/dist`) | Berisi HTML, JS/CSS, font ter-bundle, favicon, dan chunk Web Worker `assets/worker-*.js`. |
| Database | LocalStorage browser (`campaign-monitor-db-v1`) | Terisi otomatis dari seed demo saat pertama dibuka; terikat pada origin & perangkat pengunjung. |
| Mesin AI | Web Worker di browser (`assets/worker-*.js`) | Isolation Forest TypeScript; tidak ada panggilan jaringan. |
| Backend / database hosting | **Tidak ada** | Tidak perlu API, AI service, Supabase, atau volume persisten. |

Tidak ada `VITE_API_BASE_URL`, proxy `/api`, CORS, `APP_SECRET`, atau layanan lain yang perlu dikonfigurasi.

## 2. Konfigurasi yang Sudah Tersedia

### Root repositori (`vercel.json`)

```json
{
  "$schema": "https://openapi.vercel.sh/vercel.json",
  "framework": "vite",
  "installCommand": "cd apps/web && npm ci",
  "buildCommand": "cd apps/web && npm run build",
  "outputDirectory": "apps/web/dist",
  "rewrites": [{ "source": "/(.*)", "destination": "/index.html" }]
}
```

### Bila Root Directory diarahkan ke `apps/web` (`apps/web/vercel.json`)

```json
{
  "$schema": "https://openapi.vercel.sh/vercel.json",
  "framework": "vite",
  "rewrites": [{ "source": "/(.*)", "destination": "/index.html" }]
}
```

- `rewrites` SPA diperlukan agar deep link seperti `/kampanye/<id>` atau `/laporan?tab=kampanye` mengembalikan `index.html`.
- `apps/web/package.json` menyediakan skrip `build` = `tsc -b && vite build` dan dependensi terkunci di `apps/web/package-lock.json` (dipakai `npm ci`).
- Node.js: `>=20.19` (diuji Node 26, Vite 8).

## 3. Langkah Deploy ke Vercel

### Opsi A — Dashboard / impor Git

1. Pastikan repositori sudah memiliki commit terbaru dan **izin pengguna** telah diberikan untuk membuat repo GitHub/remote/`git push` (lihat `AGENTS.md`).
2. Di Vercel: **Add New → Project**, impor repositori.
3. Biarkan **Root Directory** di root repositori (Vercel membaca `vercel.json`). Alternatif: ubah Root Directory ke `apps/web` (memakai `apps/web/vercel.json`).
4. Framework Preset: Vite; Install/Build/Output mengikuti konfigurasi di atas.
5. **Environment Variables: kosongkan/tidak perlu diisi.**
6. Klik **Deploy**. Setelah selesai, buka domain `https://<proyek>.vercel.app`.

### Opsi B — Vercel CLI

```powershell
# dari root repositori (butuh login & izin pengguna)
vercel
vercel --prod
```

Tidak ada environment variable yang perlu ditambahkan.

### Hosting statis lain

Jalankan build lalu unggah isi `apps/web/dist` ke hosting statis apa pun (Netlify, GitHub Pages, Cloudflare Pages, Nginx):

```powershell
cd apps\web
node node_modules\typescript\bin\tsc -b --pretty false
node node_modules\vite\bin\vite.js build
# unggah isi apps/web/dist; arahkan semua rute tak dikenal ke /index.html
```

## 4. Build & Pratinjau Lokal

Karena path repositori dapat mengandung `&`, panggil `node` langsung (hindari shim `.bin` / `npm.ps1`):

```powershell
cd apps\web
npm ci                                                      # sekali saja
node node_modules\typescript\bin\tsc -b --pretty false      # typecheck
node node_modules\vite\bin\vite.js build                    # build produksi -> apps/web/dist
node node_modules\vite\bin\vite.js preview --port 4173      # pratinjau http://localhost:4173
```

Hasil build tipikal: `dist/index.html`, `dist/assets/index-*.js` (±1,47 MB; gzip ±353 kB), `dist/assets/index-*.css` (±65 kB), `dist/assets/worker-*.js` (±83 kB), dan font woff2 di `dist/assets/`. Peringatan ukuran chunk > 500 kB hanya informasi, bukan error.

> Preview server memakai `strictPort: true` pada port 4173. Setelah rebuild, hentikan proses preview lama atau gunakan port lain agar aset baru tersaji.

## 5. Verifikasi Setelah Deploy

1. Buka domain Vercel di jendela incognito/baru (LocalStorage kosong → otomatis memuat seed demo).
2. Login Admin `admin@monitor.local / Admin123!`:
   - Dashboard Admin menampilkan badge **Data Dummy**, 10 kampanye, 455 baris performa; kartu **Cadangan & Reset Data** tersedia.
   - `/pengguna` dapat dibuka; `/input-performa` dan `/analisis` menampilkan "Akses Ditolak".
   - Unduh Cadangan menghasilkan `cadangan-campaign-monitor-*.json`; Reset Data Demo mengembalikan seed.
3. Logout, login Marketing Staff `staff@monitor.local / Staff123!`:
   - Dashboard Marketing tampil; menu "Kelola Pengguna" dan kartu cadangan tidak ada.
   - `/analisis` menjalankan analisis via Web Worker (di DevTools → Network terlihat `assets/worker-*.js`, **tanpa** request API).
   - `/input-performa` dan `/laporan?tab=kampanye` + ekspor CSV berfungsi.
4. Refresh halaman (F5): sesi dan data tetap ada.
5. Deep link langsung ke `/kampanye/<id>` dan `/laporan` berhasil (rewrite SPA).
6. DevTools → Network: tidak ada request ke `/api` atau domain backend lain; Console tanpa error.
7. Uji desktop 1440px dan mobile 390px: tidak ada overflow horizontal.

## 6. Keterbatasan & Catatan Operasional

- **Data per browser & per origin**: LocalStorage tidak tersinkron antar perangkat/pengguna dan berbeda antara domain preview (`*.vercel.app`) dengan domain kustom. Data hilang bila penyimpanan situs dibersihkan atau mode privat/incognito ditutup.
- **Kuota penyimpanan**: LocalStorage umumnya 5–10 MB. Kegagalan kuota ditampilkan sebagai `507 storage_full`; kegagalan storage non-kuota memakai fallback memori sementara. Seed demo ±0,4 MB.
- **Keamanan sisi klien**: hashing password (PBKDF2) dan token HMAC berjalan di browser dan dapat dibaca lewat DevTools. Ini bukan batas keamanan setara server; hanya untuk data dummy, bukan data klien nyata.
- **Perpindahan data**: gunakan **Unduh Cadangan** (Admin) untuk menyimpan JSON, lalu **Pulihkan Cadangan** di browser/origin tujuan. Jika akun Admin yang sedang login tidak ada di berkas cadangan, sesi diakhiri dan pengguna diminta login ulang.
- **Tidak ada Environment Variables**: jangan menambahkan `VITE_API_BASE_URL` atau konfigurasi lama lain; aplikasi tidak membacanya.
- **Cache aset**: Vercel memberi hash pada nama aset sehingga pembaruan build otomatis invalidasi; `index.html` dilayani dengan rewrite SPA.

## 7. Jalur Backend Lama (Referensi Historis, Tidak Dipakai Runtime Web)

Dokumen ini sebelumnya menjelaskan deployment frontend Vercel + API FastAPI + layanan AI.

- **Konten lama tidak lagi berlaku untuk aplikasi web saat ini.** Tidak ada `VITE_API_BASE_URL`, CORS, Docker, atau volume `/data` yang dibutuhkan.
- `services/api`, `services/ai`, `services/api/tests`, `services/ai/tests`, `Dockerfile.api`, `Dockerfile.ai`, `scripts/bootstrap.py`, `scripts/dev.mjs`, `scripts/seed_demo.py`, `scripts/evaluate_model.py`, `scripts/benchmark_nfr.py`, `.env.example`, dan `supabase/` dipertahankan di repositori sebagai artefak migrasi/audit. Jalankan hanya bila Anda secara eksplisit menguji backend lama (butuh Python/.venv, `.env`, dan port 8000/8001).
- Jangan mencampurkan konfigurasi lama (mis. `VITE_API_BASE_URL` berisi URL backend) ke proyek Vercel aplikasi statis ini.
- Untuk membangun ulang seed/dataset JSON dari backend lama: siapkan `data/app.db` bersih (`python scripts/bootstrap.py --reseed`) lalu jalankan `python scripts/export_web_seed.py`; hasilnya `apps/web/src/lib/local/seedData.json` dan `evaluationDataset.json` (commit bila berubah).
