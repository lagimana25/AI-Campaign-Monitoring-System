# Laporan Evaluasi Model — Isolation Forest

Dokumen ini merangkum hasil evaluasi model deteksi anomali pada dataset simulasi berlabel. Pada arsitektur lokal aktif, evaluasi dihitung di browser/Node oleh mesin AI TypeScript (`apps/web/src/lib/local/ai/evaluation.ts`) dari `apps/web/src/lib/local/evaluationDataset.json`, lalu ditampilkan di halaman **Analisis AI** melalui kartu `ModelInfoCard` (`api.modelEvaluation()`). Angka acuan identik dengan artefak referensi [`reports/model_evaluation.json`](../reports/model_evaluation.json) (hasil skrip Python lama).

## 1. Ringkasan Eksekutif

| Metrik | Nilai | Target PRD |
|---|---|---|
| Recall | **100,00%** (28/28) | ≥ 80% — **terpenuhi** |
| Precision | **75,68%** (28/37) | — |
| F1-score | **86,15%** | — |
| Accuracy | **98,02%** | — |
| False Negative | **0** | — |
| False Positive | **9** (semuanya tingkat keparahan `low`) | — |

Recall 100% berarti seluruh 28 anomali yang sengaja disisipkan pada data uji berhasil ditandai oleh model; 9 hari normal ikut ditandai (false positive) sehingga precision 75,68%. Karena setiap peringatan menyertakan alasan dan saran, false positive berisiko rendah dan dapat disaring oleh Marketing Staff lewat tindak lanjut.

## 2. Metode Evaluasi

- **Dataset**: `evaluationDataset.json` diekspor dari `data/simulated/` — data dummy deterministik yang dibuat `scripts/generate_data.py`: **10 kampanye**, 4 kanal (Google Ads, Meta Ads, YouTube Ads, TikTok Ads), **455 baris** performa harian (32–60 hari per kampanye), **28 anomali berlabel** (`ground_truth.csv`, 4 jenis × 7 kejadian, laju 6,15%).
- **Jenis anomali yang disisipkan**: biaya naik + konversi turun (`cost_spike_conv_drop`), CTR anjlok + impresi naik (`ctr_collapse`), klik tinggi + konversi turun (`click_surge_low_conv`), biaya turun drastis (`cost_crash`).
- **Jalur inferensi**: `analyzeRecords()` di `apps/web/src/lib/local/ai/detector.ts` — fungsi yang sama yang dipanggil halaman Analisis AI via Web Worker (`bridge.ts`) — dijalankan **per kampanye** dengan konfigurasi produksi: Isolation Forest `n_estimators=100`, `max_samples=min(256,n)`, `contamination=0.07`, `random_state=42` (PRNG `mulberry32`), `StandardScaler`, minimal 14 hari, 10 fitur (`cost, impressions, clicks, conversions, ctr, cpc, cpa, cvr, cost_change_pct, conversions_change_pct`).
- **Port TypeScript**: `detector.ts` adalah port dari `services/ai/ai_service/detector.py`; skor, label, severity, alasan, dan saran identik dengan implementasi Python rujukan.
- **Pencocokan label**: tanggal yang diprediksi `is_anomaly = true` dibandingkan dengan tanggal pada `ground_truth.csv` kampanye yang sama → TP/FP/FN/TN, lalu precision, recall, F1, accuracy. Recall juga dipecah per jenis anomali dan per kanal (`evaluatePredictions`).
- **Definisi**: `Precision = TP/(TP+FP)`, `Recall = TP/(TP+FN)`, `F1 = 2·P·R/(P+R)`, `Accuracy = (TP+TN)/(TP+FP+FN+TN)`.

## 3. Hasil Keseluruhan

| TP | FP | FN | TN | Precision | Recall | F1 | Accuracy |
|---:|---:|---:|---:|---:|---:|---:|---:|
| 28 | 9 | 0 | 418 | 0,7568 (75,68%) | 1,0000 (100%) | 0,8615 (86,15%) | 0,9802 (98,02%) |

Total prediksi anomali = 28 TP + 9 FP = **37 anomali** per kampanye, sama dengan jumlah anomali pada seed database (`done` 23, `reviewing` 7, `new` 7).

## 4. Hasil per Kampanye

| Kampanye | Kanal | Baris | Anomali disisipkan | Anomali terdeteksi | TP | FP | FN | TN | Precision | Recall | F1 |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| High-Intent Search | Google Ads | 50 | 3 | 4 | 3 | 1 | 0 | 46 | 0,7500 | 1,0000 | 0,8571 |
| Search Demand Capture | Google Ads | 55 | 4 | 4 | 4 | 0 | 0 | 51 | 1,0000 | 1,0000 | 1,0000 |
| Always-On Performance Q4 | Google Ads | 60 | 4 | 5 | 4 | 1 | 0 | 55 | 0,8000 | 1,0000 | 0,8889 |
| Gen Z Discovery Push | TikTok Ads | 40 | 2 | 3 | 2 | 1 | 0 | 37 | 0,6667 | 1,0000 | 0,8000 |
| Mid-Season Promo | Meta Ads | 32 | 2 | 3 | 2 | 1 | 0 | 29 | 0,6667 | 1,0000 | 0,8000 |
| Brand Video Boost | YouTube Ads | 45 | 3 | 4 | 3 | 1 | 0 | 41 | 0,7500 | 1,0000 | 0,8571 |
| Retargeting Cart Recovery | Meta Ads | 48 | 3 | 4 | 3 | 1 | 0 | 44 | 0,7500 | 1,0000 | 0,8571 |
| Short Video Awareness | YouTube Ads | 38 | 2 | 3 | 2 | 1 | 0 | 35 | 0,6667 | 1,0000 | 0,8000 |
| Festival Campaign | TikTok Ads | 35 | 2 | 3 | 2 | 1 | 0 | 32 | 0,6667 | 1,0000 | 0,8000 |
| Year-End Sale Conversion | Meta Ads | 52 | 3 | 4 | 3 | 1 | 0 | 48 | 0,7500 | 1,0000 | 0,8571 |

Seluruh kampanye mencapai recall 100%. Satu-satunya kampanye tanpa false positive adalah Search Demand Capture (precision 1,0); kampanye lain memiliki tepat satu false positive ber-severity `low`.

## 5. Recall per Jenis Anomali

| Jenis anomali | Label | Disisipkan | Terdeteksi | Recall |
|---|---|---:|---:|---:|
| `click_surge_low_conv` | Klik tinggi, konversi turun | 7 | 7 | 100% |
| `cost_crash` | Biaya turun drastis | 7 | 7 | 100% |
| `cost_spike_conv_drop` | Biaya naik, konversi turun | 7 | 7 | 100% |
| `ctr_collapse` | CTR anjlok, impresi naik | 7 | 7 | 100% |

Keempat pola anomali dari PRD (Bagian 10.4) terdeteksi seluruhnya.

## 6. Recall per Kanal

| Kanal | Disisipkan | Terdeteksi | Recall |
|---|---:|---:|---:|
| Google Ads | 11 | 11 | 100% |
| Meta Ads | 8 | 8 | 100% |
| TikTok Ads | 4 | 4 | 100% |
| YouTube Ads | 5 | 5 | 100% |

## 7. Analisis False Positive & False Negative

**False Negative: tidak ada (0).**

**False Positive (9)** — seluruhnya bertingkat keparahan `low` (skor antara −0,5247 dan −0,6130; mendekati ambang keputusan model):

| # | Kampanye | Tanggal | Skor | Severity | Alasan dari model |
|---:|---|---|---:|---|---|
| 1 | High-Intent Search | 2026-11-19 | −0,524689 | low | Konversi naik 61% dibanding rata-rata 7 hari sebelumnya, sedangkan conversion rate naik 24% dari rata-rata historis (4,9% → 6,0%). |
| 2 | Always-On Performance Q4 | 2026-12-13 | −0,524664 | low | Impresi turun 29% dari rata-rata historis dan klik turun 30% dari rata-rata historis. |
| 3 | Gen Z Discovery Push | 2026-11-19 | −0,612986 | low | Konversi naik 66% dibanding rata-rata 7 hari sebelumnya, sedangkan konversi naik 55% dari rata-rata historis. |
| 4 | Mid-Season Promo | 2026-11-22 | −0,556545 | low | Konversi turun 36% dari rata-rata historis, sedangkan konversi turun 32% dibanding rata-rata 7 hari sebelumnya. |
| 5 | Brand Video Boost | 2026-11-17 | −0,568915 | low | Konversi naik 49% dari rata-rata historis, sedangkan konversi naik 51% dibanding rata-rata 7 hari sebelumnya. |
| 6 | Retargeting Cart Recovery | 2026-12-15 | −0,554551 | low | Konversi naik 55% dibanding rata-rata 7 hari sebelumnya, sedangkan klik naik 31% dari rata-rata historis. |
| 7 | Short Video Awareness | 2026-12-06 | −0,584692 | low | Klik turun 15% dari rata-rata historis, sedangkan konversi turun 40% dibanding rata-rata 7 hari sebelumnya. |
| 8 | Festival Campaign | 2026-12-02 | −0,544347 | low | Klik naik 38% dari rata-rata historis dan CTR naik 24% dari rata-rata historis (1,2% → 1,5%). |
| 9 | Year-End Sale Conversion | 2026-12-02 | −0,524807 | low | Biaya naik 33% dari rata-rata historis (Rp4.314.942 → Rp5.723.000) dan klik naik 32% dari rata-rata historis. |

Pola false positive didominasi oleh fluktuasi positif (lonjakan konversi/klik) dan penurunan moderat yang secara statistik menyimpang dari pola historis kampanye, tetapi bukan penurunan performa. Karena semuanya `low` dan disertai alasan yang menyebut arah perubahan ("naik"/"turun"), pengguna dapat dengan cepat menilai bahwa peringatan tersebut bukan masalah.

## 8. Interpretasi & Keterbatasan

- **Kekuatan**: recall 100% pada keempat pola anomali dan seluruh kanal; deterministik (`random_state=42`, PRNG mulberry32, `n_jobs=1` setara) sehingga hasil dapat direproduksi di browser maupun Node; skor dan alasan konsisten dengan penyimpangan fitur.
- **Trade-off**: `contamination=0.07` membuat model menandai sekitar 7% hari per kampanye sebagai anomali. Pada data dengan anomali sebenarnya lebih sedikit (2 dari 32 hari untuk Mid-Season Promo), kelebihan tersebut muncul sebagai false positive `low`. Nilai `contamination` di-clamp 0,05–0,10 oleh `createModelConfig` (default 0,07).
- **Keterbatasan** (sesuai PRD): model belajar dari pola historis kampanye itu sendiri sehingga kampanye baru, perubahan musiman, atau lonjakan positif wajar dapat ditandai; model tidak mengetahui sebab bisnis di balik anomali dan hanya memberi saran berbasis pola. Keputusan tetap pada Marketing Staff; sistem tidak mengubah anggaran iklan otomatis.
- **Cakupan evaluasi**: metrik dihitung pada data dummy deterministik; performa pada data nyata dapat berbeda.
- **Tanpa backend**: evaluasi tidak lagi memanggil `GET /api/meta/model-evaluation`; angka dihitung langsung di TypeScript dari dataset yang dibundel.

## 9. Reproduksi

```powershell
# dari apps/web — verifikasi mesin AI & laporan evaluasi (Node test runner)
node --test tests/ai.test.ts tests/ai-worker.test.ts

# dari root — membangun ulang seed + dataset evaluasi dari backend lama (opsional, jarang)
.\.venv\Scripts\python.exe scripts\bootstrap.py --reseed
.\.venv\Scripts\python.exe scripts\export_web_seed.py
```

- `buildModelEvaluation()` di `ai/evaluation.ts` membaca `evaluationDataset.json` dan menghasilkan metrik yang sama dengan `reports/model_evaluation.json` (referensi).
- Test otomatis terkait: `tests/ai.test.ts` (fitur, clamp contamination, determinisme, recall ≥ 80% pada dataset simulasi) dan `tests/auth.test.ts`/`tests/reports.test.ts` (metadata & akses).
- Tampilan di aplikasi: kartu **Model Deteksi** (`ModelInfoCard`) pada halaman **Analisis AI** menampilkan library (IsolationForest · TypeScript), fitur, parameter, Recall, Precision, F1-Score, status target recall, TP/FP/FN, hasil per pola anomali, dan dataset.
