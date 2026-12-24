"""Isolation Forest anomaly detector untuk AI Campaign Monitoring System.

Modul ini murni Python (tanpa dependensi FastAPI) agar dapat dipakai ulang oleh
layanan AI, skrip seed, dan skrip evaluasi model.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date
from typing import Any, Iterable, Mapping, Sequence

import numpy as np
from sklearn.ensemble import IsolationForest
from sklearn.preprocessing import StandardScaler

FEATURE_NAMES: list[str] = [
    "cost",
    "impressions",
    "clicks",
    "conversions",
    "ctr",
    "cpc",
    "cpa",
    "cvr",
    "cost_change_pct",
    "conversions_change_pct",
]

FEATURE_LABELS: dict[str, str] = {
    "cost": "biaya",
    "impressions": "impresi",
    "clicks": "klik",
    "conversions": "konversi",
    "ctr": "CTR",
    "cpc": "CPC",
    "cpa": "CPA",
    "cvr": "conversion rate",
    "cost_change_pct": "biaya",
    "conversions_change_pct": "konversi",
}

PERCENT_FEATURES = {"ctr", "cvr", "cost_change_pct", "conversions_change_pct"}
CURRENCY_FEATURES = {"cost", "cpc", "cpa"}
CHANGE_FEATURES = ("cost_change_pct", "conversions_change_pct")

RECOMMENDATIONS = {
    "cost_up_conversion_down": "Periksa target audiens, bidding, dan efektivitas materi iklan.",
    "low_ctr": "Evaluasi materi kreatif dan relevansi pesan.",
    "high_clicks_low_conversion": "Periksa landing page dan alur pembelian.",
    "cost_crash": "Periksa apakah iklan berhenti tayang atau anggaran habis.",
    "fallback": "Tinjau perubahan metrik utama dan bandingkan dengan aktivitas kampanye sebelum mengambil keputusan.",
}


class InsufficientDataError(ValueError):
    """Data dalam rentang analisis kurang dari batas minimal hari."""

    def __init__(self, days: int, minimum: int) -> None:
        self.days = days
        self.minimum = minimum
        super().__init__(
            f"Data belum cukup: tersedia {days} hari, minimal {minimum} hari untuk analisis."
        )


class TooManyRecordsError(ValueError):
    """Jumlah baris melebihi batas layanan."""


@dataclass(frozen=True)
class ModelConfig:
    n_estimators: int = 100
    contamination: float = 0.07
    random_state: int = 42
    min_days: int = 14
    max_rows: int = 5000

    def __post_init__(self) -> None:
        # PRD membatasi contamination pada rentang 0.05 - 0.1.
        clamped = min(0.10, max(0.05, float(self.contamination)))
        object.__setattr__(self, "contamination", clamped)
        if self.min_days < 2:
            raise ValueError("min_days minimal 2")
        if self.n_estimators < 10:
            raise ValueError("n_estimators minimal 10")
        if self.max_rows < self.min_days:
            raise ValueError("max_rows tidak boleh lebih kecil dari min_days")


@dataclass(frozen=True)
class _Prepared:
    record_ids: list[str]
    dates: list[str]
    feature_rows: list[dict[str, float]]


def _as_float(record: Mapping[str, Any], key: str) -> float:
    value = record.get(key)
    if value is None:
        raise ValueError(f"Kolom '{key}' wajib diisi.")
    if isinstance(value, bool):
        raise ValueError(f"Kolom '{key}' harus berupa angka.")
    try:
        number = float(value)
    except (TypeError, ValueError) as exc:
        raise ValueError(f"Kolom '{key}' harus berupa angka.") from exc
    if not np.isfinite(number):
        raise ValueError(f"Kolom '{key}' harus berupa angka finite.")
    return number


def _prepare(records: Sequence[Mapping[str, Any]]) -> _Prepared:
    if not records:
        raise InsufficientDataError(0, 1)

    parsed: list[tuple[date, str, Mapping[str, Any]]] = []
    for idx, rec in enumerate(records):
        raw_date = str(rec.get("date", "")).strip()
        try:
            parsed_date = date.fromisoformat(raw_date)
        except ValueError as exc:
            raise ValueError(f"Tanggal tidak valid pada baris {idx + 1}: '{raw_date}'.") from exc
        parsed.append((parsed_date, raw_date, rec))
    parsed.sort(key=lambda item: (item[0], item[1]))

    n = len(parsed)
    costs = np.zeros(n, dtype=float)
    impressions = np.zeros(n, dtype=float)
    clicks = np.zeros(n, dtype=float)
    conversions = np.zeros(n, dtype=float)

    for i, (_, _, rec) in enumerate(parsed):
        cost = _as_float(rec, "cost")
        impr = _as_float(rec, "impressions")
        clk = _as_float(rec, "clicks")
        conv = _as_float(rec, "conversions")
        for key, value in (
            ("cost", cost),
            ("impressions", impr),
            ("clicks", clk),
            ("conversions", conv),
        ):
            if value < 0:
                raise ValueError(f"Kolom '{key}' tidak boleh negatif.")
        if clk > impr:
            raise ValueError("Jumlah klik tidak boleh melebihi impresi.")
        if impr != int(impr) or clk != int(clk) or conv != int(conv):
            raise ValueError("Impresi, klik, dan konversi harus berupa bilangan bulat.")
        costs[i] = cost
        impressions[i] = impr
        clicks[i] = clk
        conversions[i] = conv

    dates = [item[0] for item in parsed]

    # Perubahan terhadap rata-rata 7 hari kalender sebelumnya (hari berjalan tidak dihitung).
    cost_change = np.zeros(n, dtype=float)
    conversions_change = np.zeros(n, dtype=float)
    left = 0
    for i in range(n):
        while left < i and (dates[i] - dates[left]).days > 7:
            left += 1
        previous = [j for j in range(left, i) if dates[j] < dates[i]]
        if previous:
            prev_cost = float(np.mean(costs[previous]))
            prev_conv = float(np.mean(conversions[previous]))
            if prev_cost > 0:
                cost_change[i] = (costs[i] - prev_cost) / prev_cost * 100.0
            if prev_conv > 0:
                conversions_change[i] = (conversions[i] - prev_conv) / prev_conv * 100.0

    # Pembagian dengan nol ditangani: metrik turunan bernilai 0 jika penyebut 0.
    ctr = np.divide(clicks, impressions, out=np.zeros(n), where=impressions > 0)
    cpc = np.divide(costs, clicks, out=np.zeros(n), where=clicks > 0)
    cpa = np.divide(costs, conversions, out=np.zeros(n), where=conversions > 0)
    cvr = np.divide(conversions, clicks, out=np.zeros(n), where=clicks > 0)

    matrix = np.column_stack(
        [costs, impressions, clicks, conversions, ctr, cpc, cpa, cvr, cost_change, conversions_change]
    )
    feature_rows = [
        {name: float(matrix[i, j]) for j, name in enumerate(FEATURE_NAMES)} for i in range(n)
    ]
    record_ids = [
        str(parsed[i][2].get("record_id") or f"row-{i}") for i in range(n)
    ]
    raw_dates = [item[1] for item in parsed]
    return _Prepared(record_ids=record_ids, dates=raw_dates, feature_rows=feature_rows)


def _fmt_pct(value: float, digits: int = 1) -> str:
    return f"{value:.{digits}f}".replace(".", ",") + "%"


def _fmt_currency(value: float) -> str:
    return "Rp" + f"{value:,.0f}".replace(",", ".")


def _relative_clause(name: str, value: float, mean: float) -> str | None:
    """Klausa alasan untuk fitur non-perubahan dibanding rata-rata historis."""
    if mean <= 0:
        return None
    ratio = (value - mean) / mean
    if abs(ratio) < 0.02:
        return None
    direction = "naik" if ratio > 0 else "turun"
    pct = f"{abs(ratio) * 100:.0f}%"
    label = FEATURE_LABELS[name]
    text = f"{label} {direction} {pct} dari rata-rata historis"
    if name in PERCENT_FEATURES:
        text += f" ({_fmt_pct(mean * 100)} → {_fmt_pct(value * 100)})"
    elif name in CURRENCY_FEATURES:
        text += f" ({_fmt_currency(mean)} → {_fmt_currency(value)})"
    return text


def _change_clause(name: str, value: float) -> str | None:
    """Klausa untuk fitur perubahan 7 hari; label selalu huruf kecil."""
    if abs(value) < 1:
        return None
    direction = "naik" if value > 0 else "turun"
    label = "biaya" if name == "cost_change_pct" else "konversi"
    return f"{label} {direction} {abs(value):.0f}%"


def _capitalize(text: str) -> str:
    return text[:1].upper() + text[1:]


def _feature_phrase(
    name: str,
    feature_row: Mapping[str, float],
    references: Mapping[str, float],
) -> tuple[str, str]:
    """Mengembalikan (teks, jenis) untuk satu fitur.

    jenis: "change" (dibanding rata-rata 7 hari sebelumnya) atau "relative".
    Fitur perubahan yang nilainya terlalu kecil diganti metrik mentahnya.
    """
    if name in CHANGE_FEATURES:
        text = _change_clause(name, feature_row[name])
        if text is not None:
            return text, "change"
        raw_name = "cost" if name == "cost_change_pct" else "conversions"
        fallback = _relative_clause(raw_name, feature_row[raw_name], references[raw_name])
        if fallback:
            return fallback, "relative"
        label = FEATURE_LABELS[name]
        return f"{label} relatif stabil", "relative"

    text = _relative_clause(name, feature_row[name], references[name])
    if text is None:
        label = FEATURE_LABELS[name]
        return f"{label} relatif stabil", "relative"
    return text, "relative"


def _compose_sentence(phrases: list[tuple[str, str]]) -> str:
    if not phrases:
        return "Pola metrik menyimpang dari kebiasaan historis."
    with_suffix = lambda text, kind: (
        f"{text} dibanding rata-rata 7 hari sebelumnya" if kind == "change" else text
    )
    if len(phrases) == 1:
        text, kind = phrases[0]
        sentence = with_suffix(text, kind)
    else:
        (t1, k1), (t2, k2) = phrases[0], phrases[1]
        if k1 == "change" and k2 == "change":
            sentence = f"{t1} dan {t2} dibanding rata-rata 7 hari sebelumnya"
        elif k1 == "relative" and k2 == "relative":
            sentence = f"{t1} dan {t2}"
        else:
            sentence = f"{with_suffix(t1, k1)}, sedangkan {with_suffix(t2, k2)}"
    return _capitalize(sentence) + "."


def detect_pattern(
    feature_row: Mapping[str, float],
    z_row: np.ndarray,
    feature_means: np.ndarray,
) -> str:
    """Mengklasifikasikan pola penyimpangan untuk memilih saran yang relevan."""
    z = {name: float(z_row[j]) for j, name in enumerate(FEATURE_NAMES)}
    mean_cost = float(feature_means[FEATURE_NAMES.index("cost")])
    mean_ctr = float(feature_means[FEATURE_NAMES.index("ctr")])

    cost_change = feature_row["cost_change_pct"]
    conv_change = feature_row["conversions_change_pct"]
    cost_ratio = ((feature_row["cost"] - mean_cost) / mean_cost) if mean_cost > 0 else 0.0
    ctr_ratio = ((feature_row["ctr"] - mean_ctr) / mean_ctr) if mean_ctr > 0 else 0.0

    if (cost_change > 20 and conv_change < -10) or (
        z["cost_change_pct"] > 1.2 and z["conversions_change_pct"] < -0.8
    ):
        return "cost_up_conversion_down"

    if cost_change < -45 or (cost_change < -30 and cost_ratio < -0.45):
        return "cost_crash"

    if (z["clicks"] > 0.6 and z["conversions"] < -0.6) or (
        z["ctr"] > 0.5 and z["cvr"] < -0.7
    ):
        return "high_clicks_low_conversion"

    if (z["impressions"] > 0.5 and z["ctr"] < -0.7) or (
        z["ctr"] < -0.9 and ctr_ratio < -0.2
    ):
        return "low_ctr"

    return "fallback"


PATTERN_FEATURES: dict[str, list[str]] = {
    "cost_up_conversion_down": ["cost_change_pct", "conversions_change_pct"],
    "cost_crash": ["cost_change_pct", "conversions_change_pct"],
    "high_clicks_low_conversion": ["clicks", "conversions_change_pct"],
    "low_ctr": ["ctr", "impressions"],
}


def build_reason(
    feature_row: Mapping[str, float],
    z_row: np.ndarray,
    references: Mapping[str, float],
    pattern: str,
) -> tuple[str, list[str]]:
    """Menyusun alasan anomali yang sesuai dengan pola penyimpangan."""
    z_abs = {name: abs(float(z_row[j])) for j, name in enumerate(FEATURE_NAMES)}

    if pattern in PATTERN_FEATURES:
        names = PATTERN_FEATURES[pattern]
    else:
        ranked = sorted(FEATURE_NAMES, key=lambda name: z_abs[name], reverse=True)
        names = []
        for name in ranked:
            # Utamakan fitur perubahan bila deviasinya cukup besar.
            if name in CHANGE_FEATURES and z_abs[name] < 0.75:
                continue
            names.append(name)
            if len(names) == 2:
                break
        if not names:
            names = ranked[:2]

    phrases = [_feature_phrase(name, feature_row, references) for name in names]
    return _compose_sentence(phrases), names


def choose_recommendation(pattern: str) -> str:
    """Mengembalikan templat saran evaluasi sesuai pola penyimpangan."""
    return RECOMMENDATIONS.get(pattern, RECOMMENDATIONS["fallback"])


def _round_metrics(row: Mapping[str, float]) -> dict[str, float | int]:
    return {
        "cost": round(float(row["cost"]), 2),
        "impressions": int(row["impressions"]),
        "clicks": int(row["clicks"]),
        "conversions": int(row["conversions"]),
        "ctr": round(float(row["ctr"]), 6),
        "cpc": round(float(row["cpc"]), 2),
        "cpa": round(float(row["cpa"]), 2),
        "cvr": round(float(row["cvr"]), 6),
        "cost_change_pct": round(float(row["cost_change_pct"]), 2),
        "conversions_change_pct": round(float(row["conversions_change_pct"]), 2),
    }


def analyze_records(
    records: Sequence[Mapping[str, Any]],
    config: ModelConfig | None = None,
) -> dict[str, Any]:
    """Menjalankan Isolation Forest untuk satu kampanye.

    Mengembalikan dict berisi status, metadata model, ringkasan, dan hasil per baris.
    Jika hari unik dalam data kurang dari `config.min_days`, lempar InsufficientDataError.
    """
    cfg = config or ModelConfig()
    prepared = _prepare(records)
    n = len(prepared.record_ids)
    unique_days = len({d for d in prepared.dates})
    if unique_days < cfg.min_days:
        raise InsufficientDataError(unique_days, cfg.min_days)
    if n > cfg.max_rows:
        raise TooManyRecordsError(f"Jumlah baris {n} melebihi batas {cfg.max_rows}.")

    feature_rows = prepared.feature_rows
    X = np.array([[row[name] for name in FEATURE_NAMES] for row in feature_rows], dtype=float)
    scaler = StandardScaler()
    X_scaled = scaler.fit_transform(X)

    model = IsolationForest(
        n_estimators=cfg.n_estimators,
        contamination=cfg.contamination,
        random_state=cfg.random_state,
        n_jobs=1,
    )
    model.fit(X_scaled)
    predictions = model.predict(X_scaled)  # 1 = normal, -1 = anomali
    scores = model.score_samples(X_scaled)  # makin rendah makin abnormal
    decisions = model.decision_function(X_scaled)

    high_threshold = float(np.quantile(scores, 0.02))
    medium_threshold = float(np.quantile(scores, 0.05))
    feature_means = np.mean(X, axis=0)
    references = {name: float(feature_means[j]) for j, name in enumerate(FEATURE_NAMES)}

    results: list[dict[str, Any]] = []
    by_severity = {"low": 0, "medium": 0, "high": 0}
    anomaly_count = 0

    for i in range(n):
        is_anomaly = bool(predictions[i] == -1)
        score = float(scores[i])
        if is_anomaly:
            anomaly_count += 1
            if score <= high_threshold:
                severity = "high"
            elif score <= medium_threshold:
                severity = "medium"
            else:
                severity = "low"
            pattern = detect_pattern(feature_rows[i], X_scaled[i], feature_means)
            reason, top_features = build_reason(feature_rows[i], X_scaled[i], references, pattern)
            recommendation = choose_recommendation(pattern)
            by_severity[severity] += 1
        else:
            severity = "low"
            reason = "Pola performa masih dalam rentang normal."
            recommendation = "Tidak diperlukan tindakan khusus; lanjutkan pemantauan rutin."
            top_features = []

        results.append(
            {
                "record_id": prepared.record_ids[i],
                "date": prepared.dates[i],
                "is_anomaly": is_anomaly,
                "anomaly_score": round(score, 6),
                "decision_score": round(float(decisions[i]), 6),
                "severity": severity,
                "reason": reason,
                "recommendation": recommendation,
                "top_features": top_features,
                "metrics": _round_metrics(feature_rows[i]),
            }
        )

    return {
        "status": "analyzed",
        "model": {
            "name": "IsolationForest",
            "library": "scikit-learn",
            "n_estimators": cfg.n_estimators,
            "contamination": cfg.contamination,
            "random_state": cfg.random_state,
            "features": FEATURE_NAMES,
            "scaling": "StandardScaler",
            "high_threshold": round(high_threshold, 6),
            "medium_threshold": round(medium_threshold, 6),
        },
        "summary": {
            "days_analyzed": unique_days,
            "records_analyzed": n,
            "anomalies_found": anomaly_count,
            "by_severity": by_severity,
            "anomaly_rate": round(anomaly_count / n, 4) if n else 0.0,
        },
        "results": results,
    }


def evaluate_predictions(
    truth_dates: Iterable[str],
    predictions: Iterable[Mapping[str, Any]],
) -> dict[str, Any]:
    """Menghitung confusion matrix, precision, recall, dan F1 pada data berlabel."""
    truth = {str(d) for d in truth_dates}
    pred_map = {str(p["date"]): bool(p["is_anomaly"]) for p in predictions}
    tp = sum(1 for d in truth if pred_map.get(d, False))
    fn = sum(1 for d in truth if not pred_map.get(d, False))
    fp = sum(1 for d, flagged in pred_map.items() if flagged and d not in truth)
    tn = sum(1 for d, flagged in pred_map.items() if not flagged and d not in truth)
    precision = tp / (tp + fp) if (tp + fp) else 0.0
    recall = tp / (tp + fn) if (tp + fn) else 0.0
    f1 = (2 * precision * recall / (precision + recall)) if (precision + recall) else 0.0
    return {
        "tp": tp,
        "fp": fp,
        "fn": fn,
        "tn": tn,
        "precision": round(precision, 4),
        "recall": round(recall, 4),
        "f1": round(f1, 4),
        "support": len(truth),
    }
