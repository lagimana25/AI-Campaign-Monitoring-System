# Deployment Online — AI Campaign Monitoring System

Dokumen ini menjelaskan cara menjalankan frontend di Vercel dan kedua layanan backend (API FastAPI + SQLite serta layanan AI FastAPI) di hosting container/PaaS dengan penyimpanan persisten. Seluruh data tetap **data dummy**.

## 1. Topologi Online

| Komponen | Lokasi | Catatan |
|---|---|---|
| Frontend React/Vite | Vercel (static build `apps/web/dist`) | `VITE_API_BASE_URL` harus berisi origin publik API, bukan teks placeholder. |
| API FastAPI + SQLite | Container (`Dockerfile.api`) | Wajib volume persisten yang di-mount ke `/data`; database di `/data/app.db`. |
| Layanan AI FastAPI | Container (`Dockerfile.ai`) | Stateless, cukup health check `GET /health`. |

Frontend memanggil API langsung (lintas origin), sehingga `CORS_ORIGINS` di API wajib memuat domain Vercel, mis. `https://ai-campaign-monitoring-system.vercel.app`.

## 2. Penyebab HTTP 405 pada Login Vercel

`apps/web/src/lib/api.ts` memanggil `POST ${VITE_API_BASE_URL}/api/auth/login`. Bila `VITE_API_BASE_URL` di Vercel masih berisi teks contoh `URL publik backend/API` (atau kosong di produksi), request login dikirim ke domain Vercel sendiri, bukan ke API. Rewrite SPA Vercel melayani path tersebut sebagai berkas statis sehingga `POST` ditolak dengan **HTTP 405**.

Perbaikan:

1. Di Vercel → Project → **Settings → Environment Variables**, isi `VITE_API_BASE_URL` dengan origin publik API, mis. `https://api-anda.example.com` (tanpa trailing slash dan tanpa `/api`).
2. Simpan lalu **Redeploy** (variabel Vite ditanam saat build).
3. Pastikan API sudah berjalan publik dan domain Vercel tercantum di `CORS_ORIGINS`.

Build frontend sekarang juga memvalidasi nilai tersebut: bila diisi teks yang bukan URL `http(s)`, login menampilkan pesan konfigurasi yang jelas alih-alih mengirim request ke path relatif.

## 3. Build & Jalankan Backend dengan Docker

Dari root repositori:

```bash
# Layanan AI
docker build -f Dockerfile.ai -t ai-campaign-monitor-ai .
docker run -d --name campaign-ai -p 8001:8001 -e PORT=8001 ai-campaign-monitor-ai

# Layanan API + volume persisten
docker build -f Dockerfile.api -t ai-campaign-monitor-api .
docker volume create campaign-data
docker run -d --name campaign-api -p 8000:8000 \
  -v campaign-data:/data \
  -e APP_SECRET="$(python -c 'import secrets; print(secrets.token_urlsafe(36))')" \
  -e DATABASE_PATH=/data/app.db \
  -e AI_SERVICE_URL=http://ai-service-anda:8001 \
  -e CORS_ORIGINS=https://ai-campaign-monitoring-system.vercel.app \
  -e AI_TIMEOUT_SECONDS=20 \
  ai-campaign-monitor-api
```

Catatan:

- `Dockerfile.api` menjalankan `scripts/start_api.py`, yang menjalankan Uvicorn di `0.0.0.0:$PORT`.
- Bila database `/data/app.db` masih kosong, startup pertama otomatis menjalankan `scripts/seed_demo.py --if-empty`: membuat 4 akun demo, 10 kampanye, 455 baris performa, 455 hasil deteksi, dan 37 anomali. Database yang sudah berisi data **tidak diubah** saat restart.
- Set `SEED_DEMO_ON_EMPTY=0` bila seeding otomatis tidak diinginkan.
- Database lokal pengembang `data/app.db` tidak disertakan ke image (ada di `.dockerignore`) dan tidak tersentuh oleh seeding online.
- Untuk mengisi ulang database online secara manual: jalankan container dengan volume yang sama lalu `python scripts/seed_demo.py` (perintah ini menghapus data online yang ada). Untuk seeding aman hanya saat kosong gunakan `python scripts/seed_demo.py --if-empty`.

## 4. Deploy ke PaaS (Render/Railway/Fly.io/VPS)

Deploy **dua web service** dari repositori yang sama:

| Service | Dockerfile | Port | Health check | Volume |
|---|---|---|---|---|
| `ai` | `Dockerfile.ai` | ikuti `$PORT` | `/health` | tidak perlu |
| `api` | `Dockerfile.api` | ikuti `$PORT` | `/api/health` | mount ke `/data` |

Environment wajib untuk service `api`:

| Variabel | Nilai |
|---|---|
| `APP_SECRET` | string acak minimal 32 karakter |
| `DATABASE_PATH` | `/data/app.db` |
| `AI_SERVICE_URL` | URL publik service AI (tanpa trailing slash) |
| `CORS_ORIGINS` | `https://ai-campaign-monitoring-system.vercel.app` (tambahkan domain lain bila perlu) |
| `AI_TIMEOUT_SECONDS` | `20` (opsional) |

Environment opsional service `ai`: `AI_CONTAMINATION=0.07`, `AI_MIN_DAYS=14`, `AI_MAX_ROWS=5000`.

Contoh: di Railway/Render buat service dari repo, pilih Dockerfile masing-masing, tambahkan volume persisten ke `/data` pada service API, isi environment di atas, lalu deploy. Pastikan port aplikasi mengikuti variabel `PORT` yang diberikan platform (kedua Dockerfile sudah melakukannya untuk AI; `scripts/start_api.py` membaca `PORT`).

## 5. Verifikasi Online

```bash
# 1) Health check backend
curl https://<url-api>/api/health
curl https://<url-ai>/health

# 2) CORS dari origin Vercel (harus mengembalikan Access-Control-Allow-Origin)
curl -i -X OPTIONS https://<url-api>/api/auth/login \
  -H "Origin: https://ai-campaign-monitoring-system.vercel.app" \
  -H "Access-Control-Request-Method: POST" \
  -H "Access-Control-Request-Headers: content-type"

# 3) Login kedua role
curl -X POST https://<url-api>/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"admin@monitor.local","password":"Admin123!"}'
curl -X POST https://<url-api>/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"staff@monitor.local","password":"Staff123!"}'
```

Lalu buka website Vercel, login Admin (`admin@monitor.local`) dan Marketing Staff (`staff@monitor.local`), pastikan dashboard masing-masing role tampil dan tidak ada error jaringan di DevTools.
