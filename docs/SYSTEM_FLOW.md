# Alur Sistem (System Flow) — AI Campaign Monitoring System

Dokumen ini memuat diagram alur utama sistem dalam sintaks Mermaid (dirender otomatis oleh GitHub/VS Code). Penjelasan komponen dan kontrak ada di [`ARCHITECTURE.md`](ARCHITECTURE.md).

## 1. Alur Bisnis End-to-End

```mermaid
flowchart TD
    A["Admin login (FR-01)"] --> B["Admin menyiapkan data kampanye (FR-03)<br/>dan mengelola akun (promosi role)"]
    B --> C["Marketing Staff login (FR-01)"]
    R["Pengguna umum daftar mandiri di /login<br/>role selalu Marketing Staff + auto-login (FR-01)"] --> D
    C --> D["Input performa harian (FR-04)<br/>manual atau impor CSV + pratinjau"]
    D --> E{"Data dalam rentang<br/>minimal 14 hari?"}
    E -- "Tidak" --> F["Status 'Data Belum Cukup'<br/>tidak ada hasil disimpan (FR-05)"]
    E -- "Ya" --> G["POST /api/analysis/run<br/>API memanggil layanan AI POST /analyze"]
    G --> H["Isolation Forest menghitung skor,<br/>label, keparahan, alasan, saran"]
    H --> I["API menyimpan detection_results<br/>(satu baris per record)"]
    I --> J["Peringatan tampil di Dashboard,<br/>Detail Kampanye, Laporan (FR-02, FR-06)"]
    J --> K["Marketing Staff meninjau alasan & saran,<br/>memperbarui tindak lanjut + catatan"]
    K --> L{"Semua anomali<br/>berstatus Selesai?"}
    L -- "Belum" --> M["Status monitoring kampanye: Anomali"]
    L -- "Ya" --> N["Status monitoring kampanye: Normal"]
    J --> O["Admin melihat laporan keseluruhan<br/>Staff melihat laporan per kampanye"]
    M --> O
    N --> O
    O --> P["Filter periode / kanal / klien<br/>lalu ekspor CSV"]
```

## 2. Login & Kontrol Sesi

```mermaid
sequenceDiagram
    actor U as Pengguna
    participant W as React (Web)
    participant A as API lokal
    participant DB as SQLite

    U->>W: Isi email & kata sandi
    W->>A: POST /api/auth/login
    A->>DB: Cari user by email (case-insensitive)
    alt Kredensial benar
        A-->>W: 200 access_token (JWT HS256) + user
        W->>W: Simpan token & user di localStorage
        W-->>U: Arahkan ke Dashboard sesuai role
    else Kredensial salah
        A-->>W: 401 invalid_credentials
        W-->>U: Pesan "Email atau kata sandi salah..."
    end

    Note over W,A: Setiap request berikutnya membawa Authorization: Bearer token
    W->>A: GET /api/dashboard (dst.)
    A->>DB: Verifikasi user masih ada + cek role
    alt Token tidak valid / user dihapus
        A-->>W: 401 invalid_token
        W->>W: Hapus token, event unauthorized, arahkan ke /login
    else Role tidak berhak
        A-->>W: 403 forbidden
        W-->>U: Pesan Akses ditolak
    end
```

Menu, tombol, dan route (`RequireAuth`, `RoleRoute`) dibatasi sesuai role; otorisasi API tetap penegak utama:

| Halaman / aksi | Admin | Marketing Staff |
|---|---|---|
| Dashboard (`/`) | Ya — monitoring sistem: kampanye aktif, biaya, anomali aktif, pengguna terdaftar, peringatan terbuka (read-only), aktivitas analisis tim, tim & kewenangan role | Ya — operasional: total biaya, konversi, anomali aktif, siap dianalisis, rekomendasi AI terbaru, kesiapan analisis, status kampanye |
| Daftar & detail kampanye, lihat hasil deteksi | Ya (tombol mutasi tampil; kartu anomali read-only ber-badge "Hanya lihat") | Ya (tanpa tombol mutasi; editor tindak lanjut tampil) |
| Tambah/ubah/hapus kampanye | Ya | Tidak (menu/tombol tersembunyi, API 403) |
| Kelola pengguna (`/pengguna`) | Ya (halaman khusus Admin) | Tidak (dialihkan ke `/akses-ditolak` kontekstual + tautan "Buka Analisis AI", API 403) |
| Input performa (`/input-performa`), unduh contoh CSV (`sample-csv`), jalankan analisis (`/analisis`) | Tidak (dialihkan ke `/akses-ditolak` kontekstual + tautan "Laporan Keseluruhan", API 403) | Ya |
| Ubah tindak lanjut anomali | Tidak (kartu anomali read-only, API 403) | Ya |
| Laporan keseluruhan (`/laporan?tab=overview`) | Ya (judul halaman "Laporan") | Tidak (API 403; `?tab=overview` dialihkan ke laporan kampanye) |
| Laporan per kampanye | Ya | Ya (judul halaman "Laporan per Kampanye") |

Di mobile, navigasi diakses melalui drawer. Identitas ruang kerja ("Ruang Admin"/"Ruang Marketing"), breadcrumb, chip role di header, dan badge "Data Dummy" tetap tampil; menu yang tidak menjadi kewenangan role tidak dirender.

### 2.1 Pendaftaran Mandiri (FR-01)

```mermaid
sequenceDiagram
    actor U as Pengguna Umum
    participant W as React (LoginPage)
    participant A as API lokal
    participant DB as SQLite

    U->>W: Buka /login, pilih "Daftar sebagai Marketing Staff"
    W-->>U: Form nama lengkap, email, kata sandi + konfirmasi<br/>(tanpa pilihan role; info "Role akun baru: Marketing Staff")
    U->>W: Isi form & tekan "Buat akun & masuk"
    W->>W: Validasi klien: nama >= 2 karakter, format email,<br/>sandi >= 8 karakter, konfirmasi cocok
    alt Validasi klien gagal
        W-->>U: Pesan error bahasa Indonesia
    else Valid
        W->>A: POST /api/auth/register {full_name, email, password}
        A->>A: Trim nama, lowercase email, cek email unik (case-insensitive)
        alt Email sudah terdaftar
            A-->>W: 409 email_taken ("Email sudah digunakan oleh akun lain.")
            W-->>U: Pesan pendaftaran gagal
        else Email baru
            A->>DB: INSERT users (role = marketing_staff, hash PBKDF2)
            A-->>W: 201 {message, access_token, token_type, expires_in, user}
            W->>W: Simpan token & user di localStorage (auto-login)
            W-->>U: Arahkan ke Dashboard Marketing (Ruang Marketing)
        end
    end
```

Catatan: field `role` pada body diabaikan API; pendaftar tidak pernah mendapat role Admin. Promosi role hanya dilakukan Admin lain lewat `PATCH /api/users/{user_id}` di menu Kelola Pengguna.

## 3. Input Performa: Manual & Impor CSV (FR-04)

```mermaid
flowchart TD
    subgraph MAN["Input Manual"]
        M1["Pilih kampanye, tanggal,<br/>biaya, impresi, klik, konversi"] --> M2["Validasi klien:<br/>angka >= 0, klik <= impresi"]
        M2 --> M3["POST /api/performance"]
        M3 --> M4{"Baris (kampanye, tanggal)<br/>sudah ada?"}
        M4 -- "Tidak" --> M5["201 tersimpan + hitung<br/>CTR, CPC, CPA, CVR"]
        M4 -- "Ya" --> M6["409 duplicate_record"]
        M6 --> M7["Dialog konfirmasi timpa"]
        M7 -- "Timpa" --> M8["POST ulang dengan overwrite=true<br/>baris ditimpa, deteksi lama dihapus"]
        M7 -- "Batal" --> M9["Tidak ada perubahan"]
    end

    subgraph CSV["Impor CSV"]
        C1["Unduh contoh CSV (opsional)"] --> C2["Pilih file CSV + opsi timpa"]
        C2 --> C3["POST /api/performance/import/preview<br/>(tidak menulis DB)"]
        C3 --> C4["Pratinjau: ringkasan jumlah<br/>valid / tidak valid per baris"]
        C4 --> C5{"Ada baris valid?"}
        C5 -- "Tidak" --> C6["Tidak dapat disimpan<br/>perbaiki file / aktifkan timpa"]
        C5 -- "Ya" --> C7["POST /api/performance/import/commit"]
        C7 --> C8["Hanya baris valid tersimpan<br/>baris tidak valid dilaporkan & dilewati"]
    end
```

Aturan validasi (sama untuk manual dan CSV): semua angka ≥ 0; `clicks <= impressions`; `impressions`, `clicks`, `conversions` bilangan bulat; tanggal `YYYY-MM-DD`; kampanye harus ada; satu baris per `(campaign_id, record_date)`; header CSV wajib `campaign_id, date, cost, impressions, clicks, conversions`.

Endpoint `GET /api/performance/sample-csv` khusus Marketing Staff (`require_staff`); Admin mendapat `403 forbidden` di API dan tidak melihat CTA unduh contoh CSV karena halaman `/input-performa` memang dibatasi untuk staff.

## 4. Analisis AI & Penanganan Kegagalan Layanan AI (FR-05)

```mermaid
sequenceDiagram
    actor S as Marketing Staff
    participant W as React (Web)
    participant A as API lokal
    participant DB as SQLite
    participant AI as Layanan AI (FastAPI :8001)

    S->>W: Pilih kampanye / semua + rentang tanggal, klik "Jalankan Analisis"
    W->>A: POST /api/analysis/run
    A->>DB: Ambil kampanye + baris performa dalam rentang
    A->>A: Hitung hari unik per kampanye

    loop Setiap kampanye dengan >= 14 hari
        A->>AI: POST /analyze {campaign_id, records[]}
        alt AI sehat
            AI-->>A: 200 {status: analyzed, results[]}
        else AI mati / timeout / 5xx
            AI--xA: koneksi gagal
            A-->>W: 503 ai_unavailable (DB tidak diubah)
            W-->>S: Kartu "Layanan AI tidak dapat dihubungi" + tombol "Coba lagi"
            Note over W,AI: Fitur lain (dashboard, laporan, input, CRUD) tetap berjalan
        else AI menolak payload (4xx)
            AI-->>A: 4xx
            A-->>W: 422 ai_rejected
        end
    end

    Note over A: Semua panggilan AI selesai lebih dulu — all-or-nothing
    A->>DB: Satu transaksi: hapus deteksi lama pada rentang,<br/>simpan hasil baru (anomali & normal) dengan status 'new'
    A-->>W: 200 {totals, campaigns[]}
    W-->>S: Tampilkan skor, keparahan, alasan, saran per kampanye

    S->>W: Klik "Coba lagi" setelah AI hidup
    W->>A: POST /api/analysis/run (ulang)
    A->>AI: POST /analyze
    AI-->>A: 200 hasil
    A->>DB: Simpan deteksi
    A-->>W: 200 sukses
    W-->>S: Hasil analisis tampil
```

Catatan penting:

- **Kampanye dengan data < 14 hari** → status `insufficient_data` ("Data Belum Cukup"), tidak dipanggil ke AI, tidak ada deteksi baru yang ditulis, dan hasil lama pada rentang tersebut tidak dihapus.
- **Kegagalan AI tidak menulis apa pun** ke database (tidak ada penghapusan deteksi lama, tidak ada hasil setengah jadi).
- **Analisis ulang** pada rentang yang sama mengganti `detection_results` untuk record dalam rentang tersebut dengan hasil terbaru; status tindak lanjut anomali dimulai ulang dari `new` (catatan sebelumnya ikut terganti). Baris normal juga mendapat baris deteksi (`is_anomaly = 0`) dengan alasan "Pola performa masih dalam rentang normal.".
- Modifikasi data performa (timpa manual/CSV atau hapus kampanye) menghapus deteksi terkait sehingga status kampanye kembali "Belum Dianalisis" sampai dianalisis ulang.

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

Anomali dianggap **aktif/terbuka** (`open_anomaly_count`) selama status tindak lanjutnya `new` atau `reviewing`. Kartu "anomali aktif" di dashboard = anomali terbuka yang tanggal performanya berada dalam periode terpilih (dan kanal terpilih). Di laporan keseluruhan, "anomali periode" = seluruh anomali pada periode terpilih, "anomali terbuka" = anomali pada periode tersebut yang belum `done`. Status monitoring kampanye sendiri dihitung dari seluruh data kampanye (lihat tabel di atas).

## 6. Alur Laporan & Ekspor CSV (FR-06)

```mermaid
flowchart LR
    L["/laporan"] --> R{"Role?"}
    R -- "Admin" --> T1["Tab 'Ringkasan Keseluruhan' (default)<br/>?tab=overview"]
    R -- "Marketing Staff" --> T2["Tab 'Laporan per Kampanye'<br/>?tab=kampanye"]
    T1 --> O["GET /api/reports/overview<br/>filter from, to, channel, client"]
    T2 --> C["Pilih kampanye + filter from, to<br/>GET /api/reports/campaign/:id"]
    O --> O2["Kartu ringkasan, rekap per kanal,<br/>rincian per kampanye"]
    C --> C2["Ringkasan metrik, grafik tren,<br/>daftar anomali + alasan & saran,<br/>toggle data harian"]
    O2 --> E1["Ekspor CSV:<br/>GET /api/reports/overview/export<br/>laporan-keseluruhan-from-to.csv"]
    C2 --> E2["Ekspor CSV:<br/>GET /api/reports/campaign/:id/export<br/>laporan-kampanye-xxxx-from-to.csv"]
    E1 --> D["downloadFile: fetch + Bearer -> blob -><br/>unduh via anchor + toast nama file"]
    E2 --> D
    O2 -- "Klik 'Laporan Kampanye'" --> T2
    C2 -- "Klik 'Lihat' / 'Tindak Lanjut'" --> DP["/kampanye/:id?anomali=detectionId<br/>(highlight kartu anomali)"]
```

- Laporan keseluruhan mengikuti filter periode, kanal, dan klien yang aktif; laporan per kampanye mengikuti filter tanggal.
- Periode default = 30 hari terakhir yang berakhir pada tanggal data terbaru (bukan tanggal sistem).
- URL laporan tersinkron dengan state (`?tab=overview|kampanye&kampanye=<id>`), sehingga refresh/deep link mempertahankan tampilan. Staff yang membuka `?tab=overview` otomatis diarahkan ke tab "Laporan per Kampanye".

## 7. Ringkasan Endpoint per Alur

| Alur | Endpoint utama |
|---|---|
| Login/sesi | `POST /api/auth/login`, `GET /api/auth/me`, `POST /api/auth/logout` |
| Dashboard | `GET /api/dashboard?from&to&channel`, `GET /api/meta/options` |
| Kelola kampanye | `GET/POST /api/campaigns`, `GET/PATCH/DELETE /api/campaigns/{id}` |
| Kelola pengguna | `GET/POST /api/users`, `PATCH /api/users/{id}` |
| Input performa | `POST /api/performance`, `POST /api/performance/import/preview|commit`, `GET /api/performance/sample-csv` (khusus Marketing Staff), `GET /api/campaigns/{id}/performance` |
| Analisis AI | `POST /api/analysis/run` → `POST {AI_SERVICE_URL}/analyze` |
| Tindak lanjut | `GET /api/detections`, `PATCH /api/detections/{id}/follow-up` |
| Laporan & ekspor | `GET /api/reports/overview`, `/overview/export`, `/campaign/{id}`, `/campaign/{id}/export`, `GET /api/meta/model-evaluation` |
