import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  FEATURE_NAMES,
  InsufficientDataError,
  TooManyRecordsError,
  analyzeRecords,
  createModelConfig,
  evaluatePredictions,
  type DetectorRecordInput,
} from '../src/lib/local/ai/detector.ts';
import { buildModelEvaluation } from '../src/lib/local/ai/evaluation.ts';
import { analyzeInWorker, evaluateInWorker } from '../src/lib/local/ai/bridge.ts';
import {
  shiftDate,
  seriesValues,
  STRONG_ANOMALY,
  type SeriesOverrides,
} from './helpers.ts';

function makeRecords(
  days: number,
  options: {
    start?: string;
    anomalies?: Record<number, SeriesOverrides>;
    prefix?: string;
    stringify?: boolean;
  } = {},
): DetectorRecordInput[] {
  const { start = '2026-01-01', anomalies = {}, prefix = 'rec', stringify = false } = options;
  const records: DetectorRecordInput[] = [];
  for (let index = 0; index < days; index += 1) {
    const values = { ...seriesValues(index), ...(anomalies[index] ?? {}) };
    records.push({
      record_id: `${prefix}-${index}`,
      date: shiftDate(start, index),
      cost: stringify ? String(values.cost) : values.cost,
      impressions: stringify ? String(values.impressions) : values.impressions,
      clicks: stringify ? String(values.clicks) : values.clicks,
      conversions: stringify ? String(values.conversions) : values.conversions,
    });
  }
  return records;
}

function tinyEvaluationDataset() {
  const performance: Array<Record<string, string>> = [];
  for (let index = 0; index < 15; index += 1) {
    const values = { ...seriesValues(index), ...(index === 14 ? STRONG_ANOMALY : {}) };
    performance.push({
      campaign_id: 'c1',
      date: shiftDate('2026-01-01', index),
      cost: String(values.cost),
      impressions: String(values.impressions),
      clicks: String(values.clicks),
      conversions: String(values.conversions),
    });
  }
  return {
    campaigns: [{ id: 'c1', name: 'Kampanye Uji', channel: 'Google Ads' }],
    performance,
    ground_truth: [
      {
        campaign_id: 'c1',
        date: '2026-01-15',
        anomaly_type: 'cost_spike_conv_drop',
        anomaly_label: 'Biaya naik, konversi turun',
      },
    ],
  };
}

describe('Mesin AI Isolation Forest lokal (detector)', () => {
  it('konfigurasi model default dan clamp contamination 0.05–0.10', () => {
    assert.deepEqual(createModelConfig(), {
      n_estimators: 100,
      contamination: 0.07,
      random_state: 42,
      min_days: 14,
      max_rows: 5000,
    });
    assert.equal(createModelConfig({ contamination: 0.01 }).contamination, 0.05);
    assert.equal(createModelConfig({ contamination: 0.9 }).contamination, 0.1);
    assert.equal(createModelConfig({ contamination: 0.08 }).contamination, 0.08);
    const custom = createModelConfig({
      n_estimators: 50,
      contamination: 0.09,
      random_state: 7,
      min_days: 5,
      max_rows: 100,
    });
    assert.deepEqual(custom, {
      n_estimators: 50,
      contamination: 0.09,
      random_state: 7,
      min_days: 5,
      max_rows: 100,
    });
    assert.throws(() => createModelConfig({ min_days: 1 }), /min_days minimal 2/);
    assert.throws(() => createModelConfig({ n_estimators: 5 }), /n_estimators minimal 10/);
    assert.throws(() => createModelConfig({ max_rows: 10 }), /max_rows tidak boleh lebih kecil dari min_days/);
  });

  it('menolak data kosong, kurang dari 14 hari, dan baris berlebih', () => {
    assert.throws(
      () => analyzeRecords([]),
      (error: unknown) => {
        assert.ok(error instanceof InsufficientDataError);
        assert.equal(error.name, 'InsufficientDataError');
        assert.equal(error.days, 0);
        assert.equal(error.minimum, 1);
        return true;
      },
    );
    assert.throws(
      () => analyzeRecords(makeRecords(13)),
      (error: unknown) => {
        assert.ok(error instanceof InsufficientDataError);
        assert.equal(error.name, 'InsufficientDataError');
        assert.equal(error.days, 13);
        assert.equal(error.minimum, 14);
        assert.equal(
          error.message,
          'Data belum cukup: tersedia 13 hari, minimal 14 hari untuk analisis.',
        );
        return true;
      },
    );
    // 14 hari tepat memenuhi batas minimum.
    const minimal = analyzeRecords(makeRecords(14));
    assert.equal(minimal.summary.days_analyzed, 14);
    assert.equal(minimal.results.length, 14);

    assert.throws(
      () => analyzeRecords(makeRecords(15), { max_rows: 14 }),
      (error: unknown) => {
        assert.ok(error instanceof TooManyRecordsError);
        assert.equal(error.name, 'TooManyRecordsError');
        assert.equal(error.message, 'Jumlah baris 15 melebihi batas 14.');
        return true;
      },
    );
  });

  it('memvalidasi kolom, tanggal, nilai negatif, pecahan, dan klik melebihi impresi', () => {
    const base = makeRecords(14);
    const mutate = (index: number, patch: Record<string, unknown>) => {
      const copy = base.map((row) => ({ ...row })) as Array<Record<string, unknown>>;
      Object.assign(copy[index], patch);
      return copy as unknown as DetectorRecordInput[];
    };
    assert.throws(
      () => analyzeRecords(mutate(0, { date: '14-01-2026' })),
      /Tanggal tidak valid pada baris 1: '14-01-2026'\./,
    );
    assert.throws(
      () => analyzeRecords(mutate(3, { date: '2026-02-30' })),
      /Tanggal tidak valid pada baris 4: '2026-02-30'\./,
    );
    assert.throws(
      () => analyzeRecords(mutate(0, { cost: undefined })),
      /Kolom 'cost' wajib diisi\./,
    );
    assert.throws(
      () => analyzeRecords(mutate(0, { cost: 'bukan-angka' })),
      /Kolom 'cost' harus berupa angka\./,
    );
    assert.throws(
      () => analyzeRecords(mutate(0, { conversions: true })),
      /Kolom 'conversions' harus berupa angka\./,
    );
    assert.throws(
      () => analyzeRecords(mutate(0, { cost: -1 })),
      /Kolom 'cost' tidak boleh negatif\./,
    );
    assert.throws(
      () => analyzeRecords(mutate(0, { clicks: 10_000_000 })),
      /Jumlah klik tidak boleh melebihi impresi\./,
    );
    assert.throws(
      () => analyzeRecords(mutate(0, { impressions: 1_000_000_000.5 })),
      /Impresi, klik, dan konversi harus berupa bilangan bulat\./,
    );

    // String numerik diterima dan dikonversi seperti data CSV.
    const stringy = analyzeRecords(makeRecords(14, { stringify: true }));
    assert.equal(stringy.results.length, 14);
    assert.equal(stringy.status, 'analyzed');
  });

  it('menganalisis 30 hari, mendeteksi anomali kuat, deterministik, dan lengkap', () => {
    const records = makeRecords(30, { anomalies: { 24: STRONG_ANOMALY } });
    const result = analyzeRecords(records);
    assert.equal(result.status, 'analyzed');
    assert.equal(result.model.name, 'IsolationForest');
    assert.equal(result.model.library, 'scikit-learn');
    assert.equal(result.model.n_estimators, 100);
    assert.equal(result.model.contamination, 0.07);
    assert.equal(result.model.random_state, 42);
    assert.equal(result.model.scaling, 'StandardScaler');
    assert.deepEqual(result.model.features, [...FEATURE_NAMES]);
    assert.ok(result.model.high_threshold <= result.model.medium_threshold);

    assert.equal(result.summary.days_analyzed, 30);
    assert.equal(result.summary.records_analyzed, 30);
    assert.ok(result.summary.anomalies_found >= 1);
    assert.equal(
      result.summary.anomalies_found,
      result.summary.by_severity.low + result.summary.by_severity.medium + result.summary.by_severity.high,
    );
    assert.equal(
      result.summary.anomaly_rate,
      Math.round((result.summary.anomalies_found / 30) * 10000) / 10000,
    );
    assert.equal(result.results.length, 30);

    const strong = result.results.find((row) => row.date === '2026-01-25');
    assert.ok(strong, 'Baris 2026-01-25 harus ada');
    assert.equal(strong.record_id, 'rec-24');
    assert.equal(strong.is_anomaly, true);
    assert.equal(strong.severity, 'high');
    assert.ok(strong.anomaly_score < 0);
    assert.ok(strong.reason.includes('biaya') || strong.reason.includes('Biaya'));
    assert.ok(strong.reason.endsWith('.'));
    assert.ok(strong.top_features.length > 0);
    assert.ok(strong.top_features.every((name) => (FEATURE_NAMES as readonly string[]).includes(name)));
    assert.ok(strong.recommendation.length > 0);
    assert.equal(strong.metrics.impressions, Math.trunc(strong.metrics.impressions));
    assert.equal(strong.metrics.clicks, Math.trunc(strong.metrics.clicks));
    assert.equal(strong.metrics.conversions, Math.trunc(strong.metrics.conversions));

    assert.equal(result.results.filter((row) => row.is_anomaly).length, result.summary.anomalies_found);
    for (const row of result.results) {
      assert.ok(['low', 'medium', 'high'].includes(row.severity));
      assert.ok(row.reason.length > 0);
      assert.ok(row.recommendation.length > 0);
      if (!row.is_anomaly) {
        assert.equal(row.severity, 'low');
        assert.equal(row.reason, 'Pola performa masih dalam rentang normal.');
        assert.match(row.recommendation, /pemantauan rutin/i);
        assert.deepEqual(row.top_features, []);
      }
    }
    // rounding 6 desimal
    for (const row of result.results) {
      assert.equal(row.anomaly_score, Math.round(row.anomaly_score * 1e6) / 1e6);
      assert.equal(row.decision_score, Math.round(row.decision_score * 1e6) / 1e6);
    }

    // Deterministik untuk input dan seed yang sama.
    const again = analyzeRecords(records);
    assert.deepEqual(again, result);

    // Config override tercermin di model dan mengubah hasil ambang.
    const custom = analyzeRecords(records, { n_estimators: 40, random_state: 7, contamination: 0.1 });
    assert.equal(custom.model.n_estimators, 40);
    assert.equal(custom.model.random_state, 7);
    assert.equal(custom.model.contamination, 0.1);
    assert.equal(custom.summary.records_analyzed, 30);
  });

  it('mengurutkan input tidak terurut berdasarkan tanggal tanpa menukar ID baris', () => {
    const ascending = makeRecords(15);
    const reversedInput = [...ascending].reverse();
    const result = analyzeRecords(reversedInput);
    assert.deepEqual(
      result.results.map((row) => row.date),
      [...result.results.map((row) => row.date)].sort(),
    );
    for (let index = 0; index < 15; index += 1) {
      const row = result.results[index];
      const original = ascending[index];
      assert.equal(row.date, original.date);
      assert.equal(row.record_id, original.record_id);
    }
    const ordered = analyzeRecords(ascending);
    assert.deepEqual(result.results, ordered.results);
  });
});

describe('Evaluasi prediksi dan laporan evaluasi model AI', () => {
  it('menghitung TP, FP, FN, TN, precision, recall, dan F1 dengan pembulatan 4 desimal', () => {
    const metrics = evaluatePredictions(
      ['2026-01-01', '2026-01-02', '2026-01-03'],
      [
        { date: '2026-01-01', is_anomaly: true },
        { date: '2026-01-02', is_anomaly: false },
        { date: '2026-01-03', is_anomaly: true },
        { date: '2026-01-04', is_anomaly: true },
        { date: '2026-01-05', is_anomaly: false },
      ],
    );
    assert.deepEqual(metrics, {
      tp: 2,
      fp: 1,
      fn: 1,
      tn: 1,
      precision: 0.6667,
      recall: 0.6667,
      f1: 0.6667,
      support: 3,
    });
    assert.deepEqual(evaluatePredictions([], []), {
      tp: 0,
      fp: 0,
      fn: 0,
      tn: 0,
      precision: 0,
      recall: 0,
      f1: 0,
      support: 0,
    });
  });

  it('buildModelEvaluation default sesuai dataset simulasi dan evaluasi dimensi penuh', () => {
    const evaluation = buildModelEvaluation();
    assert.deepEqual(evaluation.overall, {
      tp: 28,
      fp: 9,
      fn: 0,
      tn: 418,
      precision: 0.7568,
      recall: 1,
      f1: 0.8615,
      accuracy: 0.9802,
    });
    assert.deepEqual(evaluation.target, { recall_min: 0.8, passed: true });
    assert.equal(evaluation.model.min_days, 14);
    assert.equal(evaluation.model.features.length, 10);
    assert.equal(evaluation.per_anomaly_type.length, 4);
    assert.equal(evaluation.per_channel.length, 4);
    assert.equal(evaluation.per_campaign.length, 10);
    assert.equal(evaluation.false_negatives.length, 0);
    assert.equal(evaluation.false_positives.length, 9);
    assert.equal(evaluation.dataset.campaigns, 10);
    assert.equal(evaluation.dataset.records, 455);
    assert.equal(evaluation.dataset.injected_anomalies, 28);
    assert.equal(evaluation.dataset.anomaly_rate, 0.0615);
    assert.ok(!Number.isNaN(Date.parse(evaluation.generated_at)));
  });

  it('buildModelEvaluation dapat memakai dataset khusus dan menolak dataset kosong', () => {
    const custom = buildModelEvaluation(tinyEvaluationDataset());
    assert.equal(custom.dataset.campaigns, 1);
    assert.equal(custom.dataset.records, 15);
    assert.equal(custom.dataset.injected_anomalies, 1);
    assert.equal(custom.dataset.anomaly_rate, 0.0667);
    assert.equal(custom.per_campaign.length, 1);
    assert.equal(custom.per_campaign[0].name, 'Kampanye Uji');
    const campaign = custom.per_campaign[0];
    assert.equal(campaign.tp + campaign.fn, 1);
    assert.equal(campaign.tp, 1);
    assert.equal(campaign.injected_anomalies, 1);
    assert.equal(custom.overall.tp, 1);
    assert.equal(custom.overall.fn, 0);
    assert.equal(custom.target.passed, true);
    assert.equal(custom.per_channel[0].channel, 'Google Ads');
    assert.equal(custom.per_channel[0].injected, 1);
    assert.equal(custom.per_channel[0].detected, 1);
    assert.equal(custom.per_anomaly_type[0].anomaly_type, 'cost_spike_conv_drop');
    assert.equal(custom.per_anomaly_type[0].label, 'Biaya naik, konversi turun');

    assert.throws(
      () => buildModelEvaluation({ campaigns: [], performance: [], ground_truth: [] }),
      /Dataset evaluasi belum tersedia\./,
    );
  });

  it('bridge tanpa Worker mengeksekusi langsung dan hasilnya identik', async () => {
    const records = makeRecords(20, { anomalies: { 19: STRONG_ANOMALY } });
    const viaBridge = await analyzeInWorker(records);
    assert.deepEqual(viaBridge, analyzeRecords(records));

    const dataset = tinyEvaluationDataset();
    const viaBridgeEval = await evaluateInWorker(dataset);
    const direct = buildModelEvaluation(dataset);
    assert.deepEqual(
      { ...viaBridgeEval, generated_at: '' },
      { ...direct, generated_at: '' },
    );
  });
});
