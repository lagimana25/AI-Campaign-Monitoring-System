# Desain Sistem: AI Campaign Monitoring System

Tanggal: 21 Desember 2026
Status: Disetujui melalui PRD `PRD_AI_Campaign_Monitoring_System.docx` (v1.0)
Acuan: seluruh kebutuhan fungsional FR-01 s.d. FR-06, role access Bagian 6, alur bisnis Bagian 7, dan spesifikasi AI Bagian 10.

## 1. Keputusan Arsitektur

PRD menetapkan React, Supabase/PostgreSQL, dan layanan Python (FastAPI + Scikit-learn). Mesin pengembangan saat ini tidak memiliki Supabase CLI, Docker, maupun kredensial proyek Supabase. Agar sistem tetap dapat dijalankan, diuji, dan didemokan tanpa menunggu provisioning cloud, digunakan dua jalur:

| Jalur | Komponen | Keterangan |
|---|---|---|
| Runtime lokal (default) | React + FastAPI API + SQLite + FastAPI AI | Bisa langsung dijalankan; kontrak API dan aturan role mengikuti PRD |
| Jalur produksi | React + Supabase Auth/PostgREST/RLS + FastAPI AI | Skema PostgreSQL, RLS, dan migration disediakan di `supabase/` |

Layanan AI selalu terpisah di port `8001`. API lokal di port `8000` berperan sebagai BFF yang memvalidasi autentikasi/otorisasi lalu memanggil layanan AI. Frontend tidak pernah memanggil layanan AI secara langsung.

## 2. Alur Sistem End-to-End

1. Admin login dan mengelola akun pengguna serta data kampanye.
2. Marketing Staff login dan mengisi data performa harian secara manual atau melalui CSV dengan pratinjau validasi.
3. Marketing Staff memilih kampanye dan rentang tanggal, lalu menjalankan analisis.
4. API mengambil data, memvalidasi jumlah hari (minimal 14 hari dalam rentang), dan memanggil `POST /analyze` pada layanan AI.
5. Layanan AI menghitung fitur turunan, perubahan 7 hari, melakukan Scaling + Isolation Forest, lalu mengembalikan skor, label, keparahan, alasan, dan saran.
6. API menyimpan hasil ke `detection_results` dan mengembalikannya ke frontend.
7. Dashboard, detail kampanye, dan laporan membaca hasil yang sama dari database.
8. Marketing Staff memperbarui status tindak lanjut (`Baru`, `Sedang Ditinjau`, `Selesai`) dan catatan.
9. Admin melihat seluruh laporan; Marketing Staff hanya melihat laporan hasil analisis per kampanye.

Detail diagram dan matriks halaman ada di `docs/ARCHITECTURE.md` dan `docs/SYSTEM_FLOW.md`.

## 3. Batasan Peran

| Aksi | Admin | Marketing Staff |
|---|---|---|
| Login, lihat dashboard, lihat daftar/detail kampanye | Ya | Ya |
| Tambah/ubah/hapus kampanye | Ya | Tidak (403) |
| Kelola pengguna | Ya | Tidak (403) |
| Input performa manual/CSV | Tidak (403) | Ya |
| Jalankan analisis AI | Tidak (403) | Ya |
| Lihat hasil deteksi | Ya | Ya |
| Ubah tindak lanjut anomali | Tidak (403) | Ya |
| Laporan keseluruhan | Ya | Tidak (403) |
| Laporan per kampanye | Ya | Ya |

Otorisasi diterapkan di API (otoritas utama) dan di frontend (menu, tombol, route guard dengan halaman "Akses Ditolak").

## 4. Kontrak Data

Tabel utama mengikuti Bagian 12 PRD: `users`, `campaigns`, `performance_records`, `detection_results`. Pada runtime lokal, `users.password_hash` ditambahkan untuk autentikasi (PBKDF2-HMAC-SHA256, bukan plaintext). Semua nilai uang disimpan sebagai `REAL` di SQLite lokal (NUMERIC di PostgreSQL) dalam Rupiah. Tanggal disimpan sebagai teks `YYYY-MM-DD`.

Aturan integritas:
- Nama kampanye unik per klien (case-insensitive).
- `clicks <= impressions`; semua angka tidak negatif.
- Satu baris per `(campaign_id, record_date)`.
- Hapus kampanye melakukan cascade ke data performa dan hasil deteksi.
- Hasil deteksi disimpan satu baris per record (hasil analisis terbaru); analisis ulang mengganti hasil pada rentang yang dianalisis.
- Status tindak lanjut hanya untuk baris anomali.

## 5. Spesifikasi AI

- Library: Scikit-learn `IsolationForest`, `StandardScaler`.
- Fitur (10): `cost`, `impressions`, `clicks`, `conversions`, `ctr`, `cpc`, `cpa`, `cvr`, `cost_change_pct`, `conversions_change_pct`.
- Perubahan dihitung terhadap rata-rata 7 hari sebelumnya (tanpa hari berjalan); jika belum ada histori, nilainya 0.
- Pembagian nol: `ctr=0` bila impresi 0, `cpc=0` bila klik 0, `cpa=0` bila konversi 0, `cvr=0` bila klik 0.
- Model per kampanye: `n_estimators=100`, `contamination=0.07` (dapat diatur 0.05–0.10 lewat env), `random_state=42`.
- Skor: `score_samples` (makin rendah makin abnormal). Keparahan: kuantil 2% = `high`, kuantil 5% = `medium`, sisanya `low`.
- Alasan: dua fitur dengan |z-score| terbesar, diterjemahkan menjadi kalimat persentase.
- Saran: empat templat sesuai pola di PRD + satu fallback.
- Minimal 14 hari data dalam rentang; kurang dari itu → `insufficient_data`, tidak ada hasil yang disimpan.
- Evaluasi: dataset simulasi dengan anomali berlabel; target recall ≥ 80%.

## 6. Data Simulasi

10 kampanye fiktif, 4 kanal (Google Ads, Meta Ads, YouTube Ads, TikTok Ads), masing-masing 32–60 hari (total > 400 baris). Pola dasar: musiman hari kerja/akhir pekan + noise kecil. Anomali disisipkan dengan label ground truth: lonjakan biaya + konversi turun, CTR anjlok, klik tinggi + konversi turun, biaya turun drastis. Data disimpan di `data/simulated/` dan dimuat ke database oleh skrip seed, termasuk hasil analisis awal dan status tindak lanjut contoh.

## 7. Pengalaman Pengguna

Mode: **app surface** (dashboard operasional), bahasa Indonesia, desktop-first, responsif hingga 390px.

Design brief:
- Purpose: memantau performa banyak kampanye dan menemukan anomali dalam < 1 menit.
- Audience: Admin operasional dan Marketing Staff yang bekerja harian dengan data kampanye.
- Tone: konvensi aplikasi data yang rapi, padat, dan tenang; tanpa dekorasi berlebihan.
- Reference: operations console dan alat analitik enterprise.
- Palette: kanvas abu terang (`#f5f6f8`), permukaan putih, ink deep navy (`#111827`), aksen AI ungu (`#7257e8`, hover `#5b42d0`, latar `#f2efff`); warna semantik untuk status (hijau untuk sukses/normal, merah untuk bahaya, kuning untuk peringatan).
- Type: Inter Variable untuk UI, JetBrains Mono Variable untuk angka/metrik.
- Memorable: tabel kampanye yang mudah dipindai dan panel peringatan yang langsung menjelaskan alasan + saran; halaman Analisis AI menonjolkan hasil analisis dan rekomendasi AI.
- Restraint: bayangan hanya pada overlay/pop; gradien halus terbatas pada sidebar navy, hero halaman, dan panel AI; aksen ungu untuk brand, AI, dan aksi utama; tanpa dekorasi berlebihan.

> Catatan (23 Des 2026): palette dan tipografi di atas diperbarui melalui redesign UI enterprise SaaS (sebelumnya sage/hijau hutan dengan Plus Jakarta Sans). Logika bisnis, API, model AI, dan data dummy tidak berubah.

Setiap halaman memiliki state: loading, kosong, error, sukses, dan kegagalan validasi. Kegagalan layanan AI menampilkan pesan jelas + tombol "Coba lagi" tanpa memblokir fitur lain.

## 8. Pengujian dan Kriteria Selesai

- Unit/integration test layanan AI dan API (pytest).
- Evaluasi model pada data simulasi (precision, recall, F1).
- Build frontend (`tsc` + Vite) tanpa error.
- Uji peran, CRUD, CSV, analisis, laporan, dan tindak lanjut (T-01 s.d. T-15).
- Verifikasi visual di 1440px dan 390px.
- Dokumentasi: README, ARCHITECTURE, SYSTEM_FLOW, TESTING, traceability PRD, AGENTS.md, laporan evaluasi model.

## 9. Di Luar Lingkup

Sesuai Bagian 5.2 PRD: integrasi API Google/Meta Ads, chatbot, optimasi anggaran otomatis, aplikasi mobile native, prediksi performa, data nyata klien/Dentsu.

## 10. Status Implementasi

Diverifikasi 21 Desember 2026: seluruh FR-01 s.d. FR-06, matriks role Bagian 6, dan NFR kinerja/keandalan terimplementasi pada runtime lokal React + FastAPI API + SQLite + FastAPI AI. Test otomatis 67 lulus (42 API + 25 AI), evaluasi model recall 100% (target ≥ 80%), typecheck/build frontend sukses, benchmark NFR dashboard median 26,7 ms dan analisis 1.000 baris median 1,26 detik. Jalur Supabase/PostgreSQL + RLS tersedia sebagai artefak migration dan belum dieksekusi. Bukti dan peta keterlacakan: [`docs/TESTING.md`](../TESTING.md), [`docs/PRD_TRACEABILITY.md`](../PRD_TRACEABILITY.md), [`docs/MODEL_EVALUATION.md`](../MODEL_EVALUATION.md).

> Pembaruan 23 Desember 2026: pemisahan fungsi Admin vs Marketing Staff (dashboard, navigasi, aksi, laporan, dan `GET /api/performance/sample-csv` khusus Staff) menambah 19 test RBAC di `services/api/tests/test_rbac.py`, sehingga total test otomatis menjadi **86 lulus** (61 API + 25 AI). Lihat [`docs/TESTING.md`](../TESTING.md) §3.6 dan §7.6.

> Pembaruan 24 Desember 2026: pendaftaran mandiri (mode "Daftar sebagai Marketing Staff" di [`/login`](../apps/web/src/pages/LoginPage.tsx) + `POST /api/auth/register` publik; selalu role `marketing_staff`, auto-login, validasi berbahasa Indonesia, email duplikat `409 email_taken`) menambah 4 test di `services/api/tests/test_auth_users.py`, sehingga total test otomatis menjadi **90 lulus** (65 API + 25 AI). Lihat [`docs/TESTING.md`](../TESTING.md) §3.2 dan §7.7.
