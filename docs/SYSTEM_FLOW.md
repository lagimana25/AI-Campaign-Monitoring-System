# Alur Sistem (System Flow) — AI Campaign Monitoring System

Dokumen ini memuat diagram alur utama **arsitektur lokal aktif** (React + LocalStorage + Web Worker, tanpa backend) dalam sintaks Mermaid. Penjelasan komponen dan kontrak ada di [`ARCHITECTURE.md`](ARCHITECTURE.md). Seluruh data adalah **data dummy**.

## 1. Alur Bisnis End-to-End

```mermaid
flowchart TD
    A["Admin login (FR-01)"] --> B["Admin menyiapkan kampanye (FR-03)<br/>dan mengelola pengguna (promosi role)"]
    B --> C["Marketing Staff login / daftar mandiri (FR-01)"]
    R["Pengguna umum daftar di /login<br/>role selalu Marketing Staff + auto-login"] --> D
    C --> D["Input performa harian (FR-04)<br/>manual atau impor CSV + pratinjau"]
    D --> E{"Data dalam rentang<br/>minimal 14 hari?"}
    E -- "Tidak" --> F["Status 'Data Belum Cukup'<br/>tidak ada hasil disimpan (FR-05)"]
    E -- "Ya" --> G["api.runAnalysis() lokal<br/>Web Worker Isolation Forest"]
    G --> H["Isolation Forest menghitung skor,<br/>label, keparahan, alasan, saran"]
    H --> I["Simpan detection_results di LocalStorage<br/>(satu baris per record)"]
    I --> J["Peringatan tampil di Dashboard,<br/>Detail Kampanye, Laporan (FR-02, FR-06)"]
    J --> K["Marketing Staff meninjau alasan & saran,<br/>memperbarui tindak lanjut + catatan"]
    K --> L{"Semua anomali<br/>berstatus Selesai?"}
    L -- "Belum" --> M["Status monitoring kampanye: Anomali"]
    L -- "Ya" --> N["Status monitoring kampanye: Normal"]
    J --> O["Admin melihat laporan keseluruhan<br/>Staff melihat laporan per kampanye"]
    M --> O
    N --> O
    O --> P["Filter periode / kanal / klien<br/>lalu ekspor CSV"]
    O --> Q["Admin: Unduh / Pulihkan Cadangan JSON<br/>atau Reset Data Demo"]
```

## 2. Login & Kontrol Sesi

```mermaid
sequenceDiagram
    actor U as Pengguna
    participant W as React UI
    participant L as Layanan lokal (auth.ts)
    participant DB as LocalStorage (campaign-monitor-db-v1)

    U->>W: Isi email & kata sandi
    W->>L: api.login(email, password)
    L->>DB: Cari user by email (case-insensitive)
    L->>L: Verifikasi PBKDF2-HMAC-SHA256 240.000 iterasi
    alt Kredensial benar
        L->>L: Buat token HMAC-SHA256 (480 menit)
        L-->>W: 200 {access_token, expires_in, user}
        W->>W: Simpan token & user di localStorage
        W-->>U: Arahkan ke Dashboard sesuai role
    else Kredensial salah
        L-->>W: ApiError(401, invalid_credentials)
        W-->>U: "Email atau kata sandi salah..."
    end

    Note over W,L: Setiap panggilan berikutnya memakai token di localStorage
    W->>L: api.me() / api.dashboard() / dst.
    L->>DB: Verifikasi token + muat ulang user
    alt Token tidak valid / user dihapus / kedaluwarsa
        L-->>W: ApiError(401, invalid_token)
        W->>W: Event unauthorized, hapus sesi, arahkan ke /login
    else Role tidak berhak
        L-->>W: ApiError(403, forbidden)
        W-->>U: Halaman "Akses Ditolak" / pesan error
    end
```

Menu, tombol, dan route (`RequireAuth`, `RoleRoute`) dibatasi sesuai role; penegakan utama ada di layanan lokal:

| Halaman / aksi | Admin | Marketing Staff |
|---|---|---|
| Dashboard (`/`) | Ya — monitoring sistem, peringatan terbuka (read-only), aktivitas analisis tim, tim & role, kartu Cadangan & Reset Data | Ya — performa, anomali aktif, kesiapan analisis, rekomendasi AI terbaru |
| Daftar & detail kampanye, lihat hasil deteksi | Ya (mutasi kampanye; kartu anomali read-only "Hanya lihat") | Ya (tanpa mutasi kampanye; editor tindak lanjut) |
| Tambah/ubah/hapus kampanye | Ya | Tidak (`403 forbidden`) |
| Kelola pengguna (`/pengguna`) | Ya | Tidak (`403`; dialihkan ke `/akses-ditolak` kontekstual) |
| Input performa (`/input-performa`), contoh CSV, analisis AI (`/analisis`) | Tidak (`403`; dialihkan ke `/akses-ditolak` + tautan "Laporan Keseluruhan") | Ya |
| Ubah tindak lanjut anomali | Tidak (`403`; kartu read-only) | Ya |
| Laporan keseluruhan (`/laporan?tab=overview`) | Ya | Tidak (`403`; `?tab=overview` dialihkan ke laporan kampanye) |
| Laporan per kampanye | Ya | Ya |
| Unduh/pulihkan cadangan, reset data demo | Ya | Tidak (`403`) |

Di mobile navigasi diakses lewat drawer; chip role, breadcrumb ruang kerja, dan badge "Data Dummy" tetap tampil.

### 2.1 Pendaftaran Mandiri (FR-01)

```mermaid
sequenceDiagram
    actor U as Pengguna Umum
    participant W as React (LoginPage)
    participant L as auth.ts
    participant DB as LocalStorage

    U->>W: Buka /login, pilih "Daftar sebagai Marketing Staff"
    W-->>U: Form nama lengkap, email, kata sandi + konfirmasi (tanpa pilihan role)
    U->>W: Isi form & tekan "Buat akun & masuk"
    W->>W: Validasi klien: nama >= 2 karakter, format email,<br/>sandi >= 8 karakter, konfirmasi cocok
    alt Validasi klien gagal
        W-->>U: Pesan error bahasa Indonesia per field
    else Valid
        W->>L: api.register({full_name, email, password})
        L->>L: Trim nama, lowercase email, cek email unik (case-insensitive)
        alt Email sudah terdaftar
            L-->>W: ApiError(409, email_taken)
            W-->>U: "Email sudah digunakan oleh akun lain."
        else Email baru
            L->>DB: INSERT user (role = marketing_staff, hash PBKDF2)
            L->>L: Buat token sesi
            L-->>W: 201 {message, access_token, user}
            W->>W: Simpan token & user (auto-login)
            W-->>U: Arahkan ke Dashboard Marketing
        end
    end
```

Field `role` di body diabaikan; pendaftar tidak pernah menjadi Admin. Promosi role hanya lewat Admin lain di menu Kelola Pengguna.

## 3. Input Performa: Manual & Impor CSV (FR-04)

```mermaid
flowchart TD
    subgraph MAN["Input Manual"]
        M1["Pilih kampanye, tanggal,<br/>biaya, impresi, klik, konversi"] --> M2["Validasi klien:<br/>angka >= 0, klik <= impresi, bulat"]
        M2 --> M3["api.createPerformance(payload)"]
        M3 --> M4{"Baris (kampanye, tanggal)<br/>sudah ada?"}
        M4 -- "Tidak" --> M5["201 tersimpan + hitung<br/>CTR, CPC, CPA, CVR"]
        M4 -- "Ya" --> M6["409 duplicate_record"]
        M6 --> M7["Dialog konfirmasi timpa"]
        M7 -- "Timpa" --> M8["Kirim ulang overwrite=true<br/>baris ditimpa, deteksi lama dihapus"]
        M7 -- "Batal" --> M9["Tidak ada perubahan"]
    end

    subgraph CSV["Impor CSV"]
        C1["Unduh contoh CSV (opsional)"] --> C2["Pilih file CSV + opsi timpa"]
        C2 --> C3["api.previewCsv(file, overwrite)<br/>(tidak menulis DB)"]
        C3 --> C4["Pratinjau: ringkasan jumlah<br/>valid / tidak valid per baris"]
        C4 --> C5{"Ada baris valid?"}
        C5 -- "Tidak" --> C6["Tidak dapat disimpan<br/>perbaiki file / aktifkan timpa"]
        C5 -- "Ya, akan menimpa" --> C7["Dialog konfirmasi timpa<br/>lalu api.commitCsv(file, overwrite)"]
        C5 -- "Ya, tanpa timpa" --> C8["api.commitCsv(file, false) langsung"]
        C7 --> C9["Hanya baris valid tersimpan<br/>baris tidak valid dilaporkan & dilewati"]
        C8 --> C9
    end
```

Aturan validasi: semua angka ≥ 0; `clicks <= impressions`; `impressions`, `clicks`, `conversions` bilangan bulat; tanggal `YYYY-MM-DD`; kampanye harus ada; satu baris per `(campaign_id, record_date)`; header CSV wajib `campaign_id, date, cost, impressions, clicks, conversions` (maks 2 MB / 5.000 baris).

Unduh contoh CSV dan impor CSV khusus Marketing Staff (`requireStaff`); Admin mendapat `403 forbidden` dan tidak melihat halaman `/input-performa`.

## 4. Analisis AI & Penanganan Kegagalan (FR-05)

```mermaid
sequenceDiagram
    actor S as Marketing Staff
    participant W as React UI
    participant L as analysis.ts
    participant WR as Web Worker (detector.ts)
    participant DB as LocalStorage

    S->>W: Pilih kampanye / semua + rentang tanggal, klik "Jalankan Analisis AI"
    W->>L: api.runAnalysis(payload)
    L->>DB: Ambil kampanye + baris performa dalam rentang
    L->>L: Hitung hari unik per kampanye

    loop Setiap kampanye dengan >= 14 hari
        L->>WR: postMessage {type: analyze, records[]}
        alt Worker sehat
            WR-->>L: {status: analyzed, results[]}
        else Worker / mesin gagal
            WR--xL: error
            L-->>W: ApiError(503, ai_unavailable) (DB tidak diubah)
            W-->>S: Kartu "Mesin AI tidak dapat dijalankan" + tombol "Coba lagi"
            Note over W,WR: Fitur lain (dashboard, laporan, input, CRUD) tetap berjalan
        else Worker gagal dimuat
            L->>L: Fallback eksekusi langsung di thread utama
        end
    end

    Note over L: Semua panggilan selesai lebih dulu — all-or-nothing
    L->>DB: Satu penyimpanan: hapus deteksi lama pada rentang,<br/>simpan hasil baru (anomali & normal) dengan status 'new'
    L-->>W: 200 {totals, campaigns[]}
    W-->>S: Tampilkan skor, keparahan, alasan, saran per kampanye
```

Catatan penting:

- **Kampanye dengan data < 14 hari** → status `insufficient_data` ("Data Belum Cukup"), tidak dianalisis, tidak ada deteksi baru; hasil lama pada rentang itu dibiarkan.
- **Kegagalan mesin AI tidak menulis apa pun** ke LocalStorage (tidak ada penghapusan deteksi lama, tidak ada hasil setengah jadi). Error domain dari worker diteruskan sebagai error.
- **Analisis ulang** pada rentang yang sama mengganti `detection_results` record dalam rentang tersebut; status tindak lanjut dimulai ulang dari `new`. Baris normal juga mendapat baris deteksi (`is_anomaly = false`).
- **Modifikasi data performa** (input/timpa manual atau CSV) atau hapus kampanye menghapus deteksi record terkait sehingga kampanye kembali "Belum Dianalisis" sampai dianalisis ulang.
- Analisis dan evaluasi model berjalan di Web Worker (`assets/worker-*.js`) tanpa request jaringan.

## 5. Siklus Hidup Tindak Lanjut Anomali & Status Monitoring (FR-06)

```mermaid
stateDiagram-v2
    [*] --> new: Anomali ditemukan analisis AI
    new --> reviewing: Staff meninjau (catatan opsional)
    reviewing --> done: Tindak lanjut selesai (catatan)
    new --> done: Langsung selesai
    reviewing --> new: Dikembalikan ke Baru
    done --> reviewing: Ditinjau ulang
    new --> new: Ubah catatan
    reviewing --> reviewing: Ubah catatan
    done --> done: Ubah catatan
    done --> [*]: Semua anomali kampanye 'done' -> status Normal
```

Status monitoring kampanye diturunkan dari data (bukan disimpan):

| Kondisi | Status | Label |
|---|---|---|
| `data_days = 0` | `not_analyzed` | Belum Dianalisis |
| `0 < data_days < 14` | `insufficient_data` | Data Belum Cukup |
| `data_days >= 14`, belum ada deteksi | `not_analyzed` | Belum Dianalisis |
| Ada deteksi dan ≥ 1 anomali `follow_up_status != 'done'` | `anomaly` | Anomali |
| Ada deteksi dan semua anomali `done` | `normal` | Normal |

Anomali aktif/terbuka = `is_anomaly && follow_up_status != 'done'`. Di dashboard, "anomali aktif" dibatasi periode & kanal terpilih; di laporan keseluruhan, "anomali periode" = seluruh anomali pada periode, "anomali terbuka" = yang belum `done`.

## 6. Alur Laporan & Ekspor CSV (FR-06)

```mermaid
flowchart LR
    L["/laporan"] --> R{"Role?"}
    R -- "Admin" --> T1["Tab 'Ringkasan Keseluruhan' (default)<br/>?tab=overview"]
    R -- "Marketing Staff" --> T2["Tab 'Laporan per Kampanye'<br/>?tab=kampanye"]
    T1 --> O["api.overviewReport({from,to,channel,client})"]
    T2 --> C["Pilih kampanye + filter from, to<br/>api.campaignReport(id, {from,to})"]
    O --> O2["Kartu ringkasan, rekap per kanal,<br/>rincian per kampanye"]
    C --> C2["Ringkasan metrik, grafik tren,<br/>daftar anomali + alasan & saran,<br/>toggle data harian"]
    O2 --> E1["Ekspor CSV lokal:<br/>api.exportOverviewReport<br/>laporan-keseluruhan-from-to.csv"]
    C2 --> E2["Ekspor CSV lokal:<br/>api.exportCampaignReport<br/>laporan-kampanye-xxxx-from-to.csv"]
    E1 --> D["Blob + anchor tersembunyi -><br/>unduh + toast nama file"]
    E2 --> D
    O2 -- "Klik 'Laporan Kampanye'" --> T2
    C2 -- "Klik 'Lihat' / 'Tindak Lanjut'" --> DP["/kampanye/:id?anomali=detectionId<br/>(highlight kartu anomali)"]
```

- Laporan keseluruhan mengikuti filter periode, kanal, dan klien; laporan per kampanye mengikuti filter tanggal.
- Periode default dashboard/overview = 30 hari terakhir yang berakhir pada tanggal data terbaru. Laporan per kampanye default seluruh data kampanye.
- URL laporan tersinkron (`?tab=overview|kampanye&kampanye=<id>`); Staff yang membuka `?tab=overview` dialihkan ke tab "Laporan per Kampanye".
- CSV ber-BOM UTF-8; nama file mengikuti filter aktif.

## 7. Cadangan, Pemulihan & Reset Data (Admin)

```mermaid
flowchart TD
    A["Admin membuka Dashboard"] --> B["Kartu Cadangan & Reset Data"]
    B --> C{"Aksi"}
    C -- "Unduh Cadangan" --> D["api.downloadBackup()<br/>cadangan-campaign-monitor-YYYYMMDD-HHmm.json"]
    C -- "Pulihkan Cadangan" --> E["Pilih berkas JSON (maks 10 MB)"]
    E --> F["Konfirmasi dialog"]
    F --> G["api.importBackup(isi berkas)"]
    G --> H{"JSON valid &<br/>struktur sesuai?"}
    H -- "Tidak" --> I["ApiError(422, invalid_backup)<br/>pesan tampil di dialog, dialog tetap terbuka"]
    H -- "Ya" --> J["Simpan DB hasil pulihkan"]
    J --> K{"Admin saat ini ada<br/>di data cadangan?"}
    K -- "Tidak" --> L["requires_relogin=true:<br/>hapus token, logout, queryClient.clear(),<br/>toast info, arahkan ke /login"]
    K -- "Ya" --> M["Toast sukses + invalidateQueries"]
    C -- "Reset Data Demo" --> N["Konfirmasi dialog"]
    N --> O["api.resetDemoData() -> seed 4/10/455/455"]
    O --> K
```

Reset/pulihkan hanya untuk Admin (`requireAdmin`); tombol dan kartu tidak dirender untuk Marketing Staff dan panggilan langsung tetap ditolak `403`.

## 8. Ringkasan Pemanggilan per Alur

| Alur | Method `api.ts` lokal |
|---|---|
| Login/sesi | `login`, `register`, `me`, `logout` |
| Dashboard | `dashboard`, `metaOptions` |
| Kelola kampanye | `campaigns`, `campaign`, `createCampaign`, `updateCampaign`, `deleteCampaign` |
| Kelola pengguna | `users`, `createUser`, `updateUser` |
| Input performa | `createPerformance`, `previewCsv`, `commitCsv`, `downloadSampleCsv` |
| Analisis AI | `runAnalysis` → `bridge` → `worker` / `detector.analyzeRecords` |
| Tindak lanjut | `detections`, `updateFollowUp` |
| Laporan & ekspor | `overviewReport`, `campaignReport`, `exportOverviewReport`, `exportCampaignReport`, `modelEvaluation` |
| Cadangan & reset | `downloadBackup`, `importBackup`, `resetDemoData` |
