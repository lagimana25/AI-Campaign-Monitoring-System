/** Layanan analisis AI (Isolation Forest) untuk kampanye terpilih. */
import type {
  AnalysisCampaignResult,
  AnalysisRunResponse,
  Detection,
  Severity,
} from '../types';
import { analyzeInWorker } from './ai/bridge.ts';
import type { DetectorRecordInput } from './ai/detector.ts';
import { requireStaff, requireUser } from './auth.ts';
import { newUuid } from './crypto.ts';
import {
  loadDb,
  saveDb,
  type LocalDatabase,
  type StoredCampaign,
  type StoredPerformance,
} from './db.ts';
import {
  DEFAULT_MIN_DAYS,
  FOLLOW_UP_LABELS,
  SEVERITY_LABELS,
  utcNow,
} from './domain.ts';
import { ApiError } from './errors.ts';
import {
  checkBoolean,
  checkDate,
  isPlainObject,
  throwIfFields,
  validationFail,
} from './validate.ts';

const STATUS_LABELS = { analyzed: 'Selesai Dianalisis', insufficient_data: 'Data Belum Cukup' } as const;

interface CleanAnalysisPayload {
  campaign_ids: string[];
  all_campaigns: boolean;
  date_from?: string;
  date_to?: string;
}

function validateAnalysisPayload(payload: unknown): CleanAnalysisPayload {
  if (!isPlainObject(payload)) validationFail({ form: 'Data yang dikirim tidak valid.' });
  const fields: Record<string, string> = {};

  let rawIds: unknown = payload.campaign_ids;
  if (rawIds === undefined || rawIds === null) rawIds = [];
  let campaignIds: string[] = [];
  if (!Array.isArray(rawIds)) {
    fields.campaign_ids = 'Nilai tidak valid.';
  } else if (rawIds.length > 200) {
    fields.campaign_ids = 'Nilai tidak valid.';
  } else {
    const seen = new Set<string>();
    let itemInvalid = false;
    rawIds.forEach((value, index) => {
      if (typeof value !== 'string') {
        fields[`campaign_ids.${index}`] = 'Nilai tidak valid.';
        itemInvalid = true;
        return;
      }
      const cleaned = value.trim();
      if (cleaned && !seen.has(cleaned)) {
        seen.add(cleaned);
        campaignIds.push(cleaned);
      }
    });
    if (itemInvalid) campaignIds = [];
  }

  const allCampaigns = checkBoolean(fields, 'all_campaigns', payload.all_campaigns, false);
  let dateFrom: string | undefined;
  let dateTo: string | undefined;
  if (payload.date_from !== undefined && payload.date_from !== null) {
    const parsed = checkDate(fields, 'date_from', payload.date_from);
    if (parsed !== null) dateFrom = parsed;
  }
  if (payload.date_to !== undefined && payload.date_to !== null) {
    const parsed = checkDate(fields, 'date_to', payload.date_to);
    if (parsed !== null) dateTo = parsed;
  }
  throwIfFields(fields);

  if (!allCampaigns && campaignIds.length === 0) {
    validationFail({ form: 'Pilih minimal satu kampanye untuk dianalisis.' });
  }
  if (dateFrom && dateTo && dateTo < dateFrom) {
    validationFail({ form: 'Tanggal akhir rentang tidak boleh sebelum tanggal awal.' });
  }
  return {
    campaign_ids: campaignIds,
    all_campaigns: allCampaigns,
    date_from: dateFrom,
    date_to: dateTo,
  };
}

function resolveCampaigns(db: LocalDatabase, payload: CleanAnalysisPayload): StoredCampaign[] {
  if (payload.all_campaigns) {
    const rows = [...db.campaigns].sort((a, b) =>
      a.name.toLowerCase().localeCompare(b.name.toLowerCase()),
    );
    if (rows.length === 0) {
      throw new ApiError(422, 'no_campaigns', 'Belum ada kampanye yang dapat dianalisis.');
    }
    return rows;
  }
  const byId = new Map(db.campaigns.map((campaign) => [campaign.id, campaign]));
  const missing = payload.campaign_ids.some((campaignId) => !byId.has(campaignId));
  if (missing) {
    throw new ApiError(
      404,
      'campaign_not_found',
      'Salah satu kampanye yang dipilih tidak ditemukan. Muat ulang daftar kampanye.',
    );
  }
  return payload.campaign_ids.map((campaignId) => byId.get(campaignId) as StoredCampaign);
}

function loadRecords(
  db: LocalDatabase,
  campaignId: string,
  dateFrom: string | undefined,
  dateTo: string | undefined,
): StoredPerformance[] {
  return db.performance_records
    .filter(
      (row) =>
        row.campaign_id === campaignId &&
        (!dateFrom || row.record_date >= dateFrom) &&
        (!dateTo || row.record_date <= dateTo),
    )
    .sort((a, b) => (a.record_date < b.record_date ? -1 : a.record_date > b.record_date ? 1 : 0));
}

function insufficientResult(
  campaign: StoredCampaign,
  daysAvailable: number,
  minimumDays: number,
  dateFrom: string | undefined,
  dateTo: string | undefined,
  recordsCount: number,
  extra: { daysLabel?: number; messageOverride?: string } = {},
): AnalysisCampaignResult {
  const rangeNote = dateFrom || dateTo ? ' pada rentang yang dipilih' : '';
  return {
    campaign_id: campaign.id,
    campaign_name: campaign.name,
    client_name: campaign.client_name,
    channel: campaign.channel,
    status: 'insufficient_data',
    status_label: STATUS_LABELS.insufficient_data,
    days_analyzed: daysAvailable,
    records_analyzed: 0,
    records_in_range: recordsCount,
    minimum_days: minimumDays,
    anomalies_found: 0,
    by_severity: { low: 0, medium: 0, high: 0 },
    anomalies: [],
    message:
      extra.messageOverride ??
      `Data belum cukup${rangeNote}: tersedia ${daysAvailable} hari, minimal ${minimumDays} hari untuk analisis.`,
  };
}

function isDomainAiRejection(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  if (error.name === 'InsufficientDataError' || error.name === 'TooManyRecordsError') return true;
  return (
    error.message.startsWith('Kolom ') ||
    error.message.startsWith('Tanggal tidak valid') ||
    error.message.startsWith('Jumlah klik') ||
    error.message.startsWith('Jumlah baris')
  );
}

export async function runAnalysis(payload: unknown): Promise<AnalysisRunResponse> {
  const db = loadDb();
  const user = await requireUser(db);
  const staff = requireStaff(user);
  const cleaned = validateAnalysisPayload(payload);
  const minimumDays = DEFAULT_MIN_DAYS;
  const dateFrom = cleaned.date_from;
  const dateTo = cleaned.date_to;

  const campaigns = resolveCampaigns(db, cleaned);
  const selected = campaigns.map((campaign) => {
    const rows = loadRecords(db, campaign.id, dateFrom, dateTo);
    const days = new Set(rows.map((row) => row.record_date)).size;
    return { campaign, rows, days };
  });

  // Jalankan AI untuk semua kampanye yang memenuhi syarat sebelum menulis apa pun ke database.
  const aiResponses = new Map<string, Awaited<ReturnType<typeof analyzeInWorker>>>();
  for (const item of selected) {
    if (item.days < minimumDays) continue;
    const aiPayload: DetectorRecordInput[] = item.rows.map((row) => ({
      record_id: row.id,
      date: row.record_date,
      cost: Number(row.cost),
      impressions: Math.trunc(row.impressions),
      clicks: Math.trunc(row.clicks),
      conversions: Math.trunc(row.conversions),
    }));
    try {
      const response = await analyzeInWorker(aiPayload);
      aiResponses.set(item.campaign.id, response);
    } catch (error) {
      if (isDomainAiRejection(error)) {
        throw new ApiError(
          422,
          'ai_rejected',
          `Permintaan analisis ditolak mesin AI: ${(error as Error).message}`,
        );
      }
      throw new ApiError(
        503,
        'ai_unavailable',
        'Mesin AI lokal gagal dijalankan. Silakan coba lagi.',
        { ai_service: 'Mesin AI lokal tidak tersedia. Fitur lain tetap dapat digunakan.' },
      );
    }
  }

  const analyzedAt = utcNow();
  const totals = {
    campaigns_requested: selected.length,
    campaigns_analyzed: 0,
    campaigns_insufficient: 0,
    records_analyzed: 0,
    anomalies_found: 0,
  };
  const campaignResults: AnalysisCampaignResult[] = [];

  for (const item of selected) {
    const { campaign, rows, days } = item;
    if (days < minimumDays) {
      totals.campaigns_insufficient += 1;
      campaignResults.push(
        insufficientResult(campaign, days, minimumDays, dateFrom, dateTo, rows.length),
      );
      continue;
    }
    const ai = aiResponses.get(campaign.id);
    const rawResults = ai?.results;
    if (!Array.isArray(rawResults)) {
      throw new ApiError(502, 'ai_invalid_response', 'Respons mesin AI tidak lengkap.');
    }
    const resultByRecord = new Map<string, (typeof rawResults)[number]>();
    for (const entry of rawResults) {
      if (entry && typeof entry === 'object') resultByRecord.set(String(entry.record_id), entry);
    }
    const expectedIds = new Set(rows.map((row) => row.id));
    if (
      resultByRecord.size !== expectedIds.size ||
      [...resultByRecord.keys()].some((id) => !expectedIds.has(id))
    ) {
      throw new ApiError(
        502,
        'ai_invalid_response',
        'Jumlah atau ID hasil analisis dari mesin AI tidak sesuai dengan data yang dikirim.',
      );
    }

    // Hapus hasil deteksi sebelumnya untuk kampanye (dan rentang) ini.
    if (dateFrom === undefined && dateTo === undefined) {
      db.detection_results = db.detection_results.filter(
        (row) => row.campaign_id !== campaign.id,
      );
    } else {
      db.detection_results = db.detection_results.filter(
        (row) => !expectedIds.has(row.record_id),
      );
    }

    const detections: Detection[] = [];
    const anomalies: Detection[] = [];
    const bySeverity: Record<Severity, number> = { low: 0, medium: 0, high: 0 };
    let anomaliesFound = 0;

    for (const row of rows) {
      const entry = resultByRecord.get(row.id);
      if (!entry) continue;
      const severity = String(entry.severity ?? 'low') as Severity;
      if (!(severity in SEVERITY_LABELS)) {
        throw new ApiError(502, 'ai_invalid_response', 'Tingkat keparahan dari mesin AI tidak dikenal.');
      }
      const isAnomaly = Boolean(entry.is_anomaly);
      const detectionId = newUuid();
      const anomalyScore = Number(entry.anomaly_score ?? 0);
      const reason = String(entry.reason ?? '');
      const recommendation = String(entry.recommendation ?? '');
      db.detection_results.push({
        id: detectionId,
        campaign_id: campaign.id,
        record_id: row.id,
        is_anomaly: isAnomaly ? 1 : 0,
        anomaly_score: anomalyScore,
        severity,
        reason,
        recommendation,
        follow_up_status: 'new',
        follow_up_note: null,
        analyzed_by: staff.id,
        analyzed_at: analyzedAt,
      });
      const detection: Detection = {
        id: detectionId,
        campaign_id: campaign.id,
        campaign_name: campaign.name,
        client_name: campaign.client_name,
        channel: campaign.channel,
        record_id: row.id,
        date: row.record_date,
        record_date: row.record_date,
        is_anomaly: isAnomaly,
        anomaly_score: Math.round(anomalyScore * 1e6) / 1e6,
        severity,
        severity_label: SEVERITY_LABELS[severity],
        reason,
        recommendation,
        follow_up_status: 'new',
        follow_up_label: FOLLOW_UP_LABELS.new,
        follow_up_note: null,
        analyzed_by: staff.id,
        analyzed_by_name: staff.full_name,
        analyzed_at: analyzedAt,
      };
      detections.push(detection);
      if (isAnomaly) {
        anomaliesFound += 1;
        bySeverity[severity] += 1;
        anomalies.push(detection);
      }
    }

    anomalies.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
    const summaryFromAi = ai?.summary;
    totals.campaigns_analyzed += 1;
    totals.records_analyzed += rows.length;
    totals.anomalies_found += anomaliesFound;
    campaignResults.push({
      campaign_id: campaign.id,
      campaign_name: campaign.name,
      client_name: campaign.client_name,
      channel: campaign.channel,
      status: 'analyzed',
      status_label: STATUS_LABELS.analyzed,
      days_analyzed: Number(summaryFromAi?.days_analyzed ?? days),
      records_analyzed: rows.length,
      records_in_range: rows.length,
      minimum_days: minimumDays,
      anomalies_found: anomaliesFound,
      by_severity: bySeverity,
      model: (ai?.model ?? {}) as unknown as Record<string, unknown>,
      anomalies,
      results: detections,
    });
  }

  saveDb(db);

  return {
    message: `Analisis selesai: ${totals.records_analyzed} baris diproses, ${totals.anomalies_found} anomali ditemukan.`,
    analyzed_at: analyzedAt,
    analyzed_by: { id: staff.id, full_name: staff.full_name, role: staff.role },
    period: { date_from: dateFrom ?? null, date_to: dateTo ?? null },
    totals,
    campaigns: campaignResults,
  };
}
