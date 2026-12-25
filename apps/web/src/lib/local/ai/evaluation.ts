/**
 * Evaluasi model Isolation Forest pada dataset simulasi berlabel.
 *
 * Port TypeScript dari `scripts/evaluate_model.py`: menjalankan jalur inferensi
 * yang sama dengan analisis (`analyzeRecords`), lalu menghitung precision,
 * recall, F1, accuracy, dan recall per jenis anomali / kanal.
 */
import type { ModelEvaluation } from '../../types';
import { loadEvaluationDatasetRaw } from '../db.ts';
import {
  analyzeRecords,
  createModelConfig,
  evaluatePredictions,
  roundTo,
  type DetectorResultRow,
  type DetectorRecordInput,
  type ModelConfig,
} from './detector.ts';

interface RawDataset {
  campaigns: Array<Record<string, string>>;
  performance: Array<Record<string, string>>;
  ground_truth: Array<Record<string, string>>;
}

export interface ModelEvaluationReport extends ModelEvaluation {
  per_campaign: Array<{
    campaign_id: string;
    name: string;
    channel: string;
    records: number;
    injected_anomalies: number;
    days_analyzed: number;
    anomalies_detected: number;
    tp: number;
    fp: number;
    fn: number;
    tn: number;
    precision: number;
    recall: number;
    f1: number;
    support: number;
  }>;
  per_channel: Array<{
    channel: string;
    injected: number;
    detected: number;
    recall: number;
  }>;
}

function toRecord(row: Record<string, string>): DetectorRecordInput {
  return {
    record_id: `${row.campaign_id}:${row.date}`,
    date: row.date,
    cost: Number(row.cost),
    impressions: Number.parseInt(row.impressions, 10),
    clicks: Number.parseInt(row.clicks, 10),
    conversions: Number.parseInt(row.conversions, 10),
  };
}

function combineMetrics(tp: number, fp: number, fn: number, tn: number) {
  const precision = tp + fp ? tp / (tp + fp) : 0;
  const recall = tp + fn ? tp / (tp + fn) : 0;
  const f1 = precision + recall ? (2 * precision * recall) / (precision + recall) : 0;
  const total = tp + fp + fn + tn;
  const accuracy = total ? (tp + tn) / total : 0;
  return {
    tp,
    fp,
    fn,
    tn,
    precision: roundTo(precision, 4),
    recall: roundTo(recall, 4),
    f1: roundTo(f1, 4),
    accuracy: roundTo(accuracy, 4),
  };
}

export function buildModelEvaluation(
  rawDataset: unknown = loadEvaluationDatasetRaw(),
  configOverrides: Partial<ModelConfig> = {},
): ModelEvaluationReport {
  const dataset = rawDataset as RawDataset;
  const campaignRows = dataset.campaigns ?? [];
  const performanceRows = dataset.performance ?? [];
  const truthRows = dataset.ground_truth ?? [];
  if (performanceRows.length === 0 || truthRows.length === 0) {
    throw new Error('Dataset evaluasi belum tersedia.');
  }
  const config = createModelConfig({
    contamination: Number(import.meta.env?.VITE_AI_CONTAMINATION ?? 0.07) || 0.07,
    min_days: Number(import.meta.env?.VITE_AI_MIN_DAYS ?? 14) || 14,
    ...configOverrides,
  });

  const recordsByCampaign = new Map<string, DetectorRecordInput[]>();
  for (const row of performanceRows) {
    const list = recordsByCampaign.get(row.campaign_id) ?? [];
    list.push(toRecord(row));
    recordsByCampaign.set(row.campaign_id, list);
  }
  const truthByCampaign = new Map<string, Array<Record<string, string>>>();
  for (const row of truthRows) {
    const list = truthByCampaign.get(row.campaign_id) ?? [];
    list.push(row);
    truthByCampaign.set(row.campaign_id, list);
  }
  const campaignsById = new Map(campaignRows.map((row) => [row.id, row]));

  const perCampaign: ModelEvaluationReport['per_campaign'] = [];
  const predictionsByCampaign = new Map<string, DetectorResultRow[]>();
  const totals = { tp: 0, fp: 0, fn: 0, tn: 0 };
  const falseNegatives: Array<Record<string, unknown>> = [];
  const falsePositives: Array<Record<string, unknown>> = [];
  let firstModelFeatures: string[] = [];

  for (const [cid, records] of recordsByCampaign.entries()) {
    const result = analyzeRecords(records, config);
    firstModelFeatures = result.model.features;
    const predictions = result.results;
    predictionsByCampaign.set(cid, predictions);
    const truth = truthByCampaign.get(cid) ?? [];
    const truthDates = truth.map((item) => item.date);
    const metrics = evaluatePredictions(truthDates, predictions);
    totals.tp += metrics.tp;
    totals.fp += metrics.fp;
    totals.fn += metrics.fn;
    totals.tn += metrics.tn;
    const campaign = campaignsById.get(cid);
    if (!campaign) continue;
    perCampaign.push({
      campaign_id: cid,
      name: campaign.name,
      channel: campaign.channel,
      records: records.length,
      injected_anomalies: truthDates.length,
      days_analyzed: result.summary.days_analyzed,
      anomalies_detected: result.summary.anomalies_found,
      ...metrics,
    });

    const truthMap = new Map(truth.map((item) => [item.date, item]));
    const predMap = new Map(predictions.map((item) => [item.date, item]));
    for (const [dateValue, label] of truthMap.entries()) {
      const pred = predMap.get(dateValue);
      if (!pred) continue;
      if (!pred.is_anomaly) {
        falseNegatives.push({
          campaign: campaign.name,
          date: dateValue,
          anomaly_type: label.anomaly_type,
          anomaly_score: pred.anomaly_score,
          reason: pred.reason,
        });
      }
    }
    for (const pred of predictions) {
      if (pred.is_anomaly && !truthMap.has(pred.date)) {
        falsePositives.push({
          campaign: campaign.name,
          date: pred.date,
          anomaly_score: pred.anomaly_score,
          severity: pred.severity,
          reason: pred.reason,
        });
      }
    }
  }

  const overall = combineMetrics(totals.tp, totals.fp, totals.fn, totals.tn);

  const typeStats = new Map<string, { injected: number; detected: number }>();
  const typeLabels = new Map<string, string>();
  for (const truth of truthRows) {
    const key = truth.anomaly_type;
    if (!typeLabels.has(key)) typeLabels.set(key, truth.anomaly_label);
    const stats = typeStats.get(key) ?? { injected: 0, detected: 0 };
    stats.injected += 1;
    const predMap = new Map((predictionsByCampaign.get(truth.campaign_id) ?? []).map((p) => [p.date, p]));
    if (predMap.get(truth.date)?.is_anomaly) stats.detected += 1;
    typeStats.set(key, stats);
  }
  const perType = [...typeStats.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([key, stats]) => ({
      anomaly_type: key,
      label: typeLabels.get(key) ?? key,
      injected: stats.injected,
      detected: stats.detected,
      recall: stats.injected ? roundTo(stats.detected / stats.injected, 4) : 0,
    }));

  const channelStats = new Map<string, { injected: number; detected: number }>();
  for (const truth of truthRows) {
    const channel = campaignsById.get(truth.campaign_id)?.channel ?? 'Lainnya';
    const stats = channelStats.get(channel) ?? { injected: 0, detected: 0 };
    stats.injected += 1;
    const predMap = new Map((predictionsByCampaign.get(truth.campaign_id) ?? []).map((p) => [p.date, p]));
    if (predMap.get(truth.date)?.is_anomaly) stats.detected += 1;
    channelStats.set(channel, stats);
  }
  const perChannel = [...channelStats.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([channel, stats]) => ({
      channel,
      injected: stats.injected,
      detected: stats.detected,
      recall: stats.injected ? roundTo(stats.detected / stats.injected, 4) : 0,
    }));

  return {
    generated_at: new Date().toISOString(),
    dataset: {
      campaigns: campaignRows.length,
      records: performanceRows.length,
      injected_anomalies: truthRows.length,
      anomaly_rate: roundTo(truthRows.length / performanceRows.length, 4),
      source: 'data/simulated (data dummy deterministik)',
    },
    model: {
      name: 'IsolationForest',
      library: 'TypeScript (port IsolationForest scikit-learn)',
      n_estimators: config.n_estimators,
      contamination: config.contamination,
      random_state: config.random_state,
      min_days: config.min_days,
      features: firstModelFeatures,
      scaling: 'StandardScaler',
    },
    target: { recall_min: 0.8, passed: overall.recall >= 0.8 },
    overall,
    per_anomaly_type: perType,
    false_negatives: falseNegatives,
    false_positives: falsePositives,
    per_campaign: perCampaign,
    per_channel: perChannel,
  };
}
