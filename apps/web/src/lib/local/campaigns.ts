/** Layanan kampanye: daftar, detail, buat, ubah, hapus (cascade). */
import type {
  Campaign,
  CampaignDetail,
  CampaignPayload,
  CampaignStatus,
  Detection,
  SeriesPoint,
} from '../types';
import { requireAdmin, requireUser } from './auth.ts';
import { newUuid } from './crypto.ts';
import {
  loadDb,
  saveDb,
  type LocalDatabase,
  type StoredCampaign,
  type StoredDetection,
  type StoredPerformance,
} from './db.ts';
import {
  CAMPAIGN_STATUS_LABELS,
  CHANNELS,
  DEFAULT_MIN_DAYS,
  FOLLOW_UP_LABELS,
  SEVERITY_LABELS,
  buildCampaignStats,
  computeMetrics,
  getCampaignStats,
  listCampaignStats,
  normalizeChannelFilter,
  round,
  serializeCampaign,
  utcNow,
  type CampaignStats,
} from './domain.ts';
import { ApiError } from './errors.ts';
import {
  checkChoice,
  checkDate,
  checkNumber,
  checkString,
  isPlainObject,
  throwIfFields,
  validationFail,
} from './validate.ts';

const STATUS_ORDER: Record<string, number> = {
  anomaly: 0,
  insufficient_data: 1,
  not_analyzed: 2,
  normal: 3,
};
const CAMPAIGN_STATUSES: readonly CampaignStatus[] = ['active', 'finished'];

function campaignOr404(db: LocalDatabase, campaignId: string): CampaignStats {
  const stats = getCampaignStats(db, campaignId);
  if (!stats) throw new ApiError(404, 'campaign_not_found', 'Kampanye tidak ditemukan.');
  return stats;
}

function ensureUniqueName(
  db: LocalDatabase,
  name: string,
  clientName: string,
  excludeId?: string,
): void {
  const targetName = name.trim().toLowerCase();
  const targetClient = clientName.trim().toLowerCase();
  const existing = db.campaigns.find(
    (item) =>
      item.id !== excludeId &&
      item.name.trim().toLowerCase() === targetName &&
      item.client_name.trim().toLowerCase() === targetClient,
  );
  if (existing) {
    throw new ApiError(
      409,
      'campaign_exists',
      `Kampanye bernama '${name.trim()}' untuk klien '${clientName.trim()}' sudah ada.`,
      { name: 'Nama kampanye harus unik untuk setiap klien.' },
    );
  }
}

interface CleanCampaign {
  name: string;
  client_name: string;
  channel: string;
  start_date: string;
  end_date: string;
  total_budget: number;
  status: CampaignStatus;
}

function validateCampaignCreate(payload: unknown): CleanCampaign {
  if (!isPlainObject(payload)) validationFail({ form: 'Data yang dikirim tidak valid.' });
  const fields: Record<string, string> = {};
  const name = checkString(fields, 'name', payload.name, { min: 3, max: 120, strip: true });
  const clientName = checkString(fields, 'client_name', payload.client_name, {
    min: 2,
    max: 100,
    strip: true,
  });
  const channel = checkChoice(fields, 'channel', payload.channel, CHANNELS);
  const startDate = checkDate(fields, 'start_date', payload.start_date);
  const endDate = checkDate(fields, 'end_date', payload.end_date);
  const budget = checkNumber(fields, 'total_budget', payload.total_budget, {
    gt: 0,
    le: 1_000_000_000_000_000,
  });
  let status: CampaignStatus = 'active';
  if (payload.status !== undefined && payload.status !== null) {
    const parsed = checkChoice(fields, 'status', payload.status, CAMPAIGN_STATUSES);
    if (parsed) status = parsed;
  }
  throwIfFields(fields);
  if (startDate && endDate && endDate < startDate) {
    throw new ApiError(
      422,
      'validation_error',
      'Tanggal selesai tidak boleh sebelum tanggal mulai.',
      { form: 'Tanggal selesai tidak boleh sebelum tanggal mulai.', end_date: 'Tanggal selesai tidak boleh sebelum tanggal mulai.' },
    );
  }
  return {
    name: (name as string).trim(),
    client_name: (clientName as string).trim(),
    channel: channel as string,
    start_date: startDate as string,
    end_date: endDate as string,
    total_budget: budget as number,
    status,
  };
}

interface CleanCampaignUpdate {
  name?: string;
  client_name?: string;
  channel?: string;
  start_date?: string;
  end_date?: string;
  total_budget?: number;
  status?: CampaignStatus;
}

function validateCampaignUpdate(payload: unknown): CleanCampaignUpdate {
  if (!isPlainObject(payload)) validationFail({ form: 'Data yang dikirim tidak valid.' });
  const fields: Record<string, string> = {};
  const updates: CleanCampaignUpdate = {};
  const has = (key: string) => payload[key] !== undefined && payload[key] !== null;

  if (has('name')) {
    const value = checkString(fields, 'name', payload.name, { min: 3, max: 120, strip: true });
    if (value !== null) updates.name = value.trim();
  }
  if (has('client_name')) {
    const value = checkString(fields, 'client_name', payload.client_name, {
      min: 2,
      max: 100,
      strip: true,
    });
    if (value !== null) updates.client_name = value.trim();
  }
  if (has('channel')) {
    const value = checkChoice(fields, 'channel', payload.channel, CHANNELS);
    if (value !== null) updates.channel = value;
  }
  if (has('start_date')) {
    const value = checkDate(fields, 'start_date', payload.start_date);
    if (value !== null) updates.start_date = value;
  }
  if (has('end_date')) {
    const value = checkDate(fields, 'end_date', payload.end_date);
    if (value !== null) updates.end_date = value;
  }
  if (has('total_budget')) {
    const value = checkNumber(fields, 'total_budget', payload.total_budget, {
      gt: 0,
      le: 1_000_000_000_000_000,
    });
    if (value !== null) updates.total_budget = value;
  }
  if (has('status')) {
    const value = checkChoice(fields, 'status', payload.status, CAMPAIGN_STATUSES);
    if (value !== null) updates.status = value;
  }
  throwIfFields(fields);
  return updates;
}

export async function listCampaigns(params: {
  search?: string;
  channel?: string;
  status?: string;
} = {}): Promise<{ campaigns: Campaign[]; total: number }> {
  const db = loadDb();
  await requireUser(db);
  const channelFilter = normalizeChannelFilter(params.channel ?? null);
  let statusFilter: string | null = null;
  if (params.status && params.status.toLowerCase() !== 'all') {
    if (params.status !== 'active' && params.status !== 'finished') {
      throw new ApiError(422, 'invalid_status', 'Status kampanye tidak dikenal.', {
        status: 'Pilih Aktif atau Selesai.',
      });
    }
    statusFilter = params.status;
  }
  let campaigns = listCampaignStats(db, {
    channel: channelFilter,
    status: statusFilter,
  }).map((row) => serializeCampaign(row, DEFAULT_MIN_DAYS));
  if (params.search && params.search.trim()) {
    const keyword = params.search.trim().toLowerCase();
    campaigns = campaigns.filter(
      (item) =>
        item.name.toLowerCase().includes(keyword) ||
        item.client_name.toLowerCase().includes(keyword),
    );
  }
  campaigns.sort((a, b) => {
    const statusDiff =
      (STATUS_ORDER[a.monitoring_status] ?? 9) - (STATUS_ORDER[b.monitoring_status] ?? 9);
    if (statusDiff !== 0) return statusDiff;
    const activeDiff = (a.status === 'active' ? 0 : 1) - (b.status === 'active' ? 0 : 1);
    if (activeDiff !== 0) return activeDiff;
    return a.name.toLowerCase().localeCompare(b.name.toLowerCase());
  });
  return { campaigns, total: campaigns.length };
}

function serializeSeriesDetection(
  db: LocalDatabase,
  detection: StoredDetection,
  record: StoredPerformance,
): Detection {
  return {
    id: detection.id,
    campaign_id: detection.campaign_id,
    record_id: record.id,
    date: record.record_date,
    record_date: record.record_date,
    is_anomaly: detection.is_anomaly === 1,
    anomaly_score: Math.round(detection.anomaly_score * 1e6) / 1e6,
    severity: detection.severity,
    severity_label: SEVERITY_LABELS[detection.severity] ?? detection.severity,
    reason: detection.reason,
    recommendation: detection.recommendation,
    follow_up_status: detection.follow_up_status,
    follow_up_label: FOLLOW_UP_LABELS[detection.follow_up_status] ?? detection.follow_up_status,
    follow_up_note: detection.follow_up_note,
    analyzed_at: detection.analyzed_at,
  };
}

export function buildCampaignDetail(
  db: LocalDatabase,
  campaignId: string,
  minDays = DEFAULT_MIN_DAYS,
): CampaignDetail {
  const stats = campaignOr404(db, campaignId);
  const campaign = serializeCampaign(stats, minDays);
  const records = db.performance_records
    .filter((row) => row.campaign_id === campaignId)
    .sort((a, b) => (a.record_date < b.record_date ? -1 : a.record_date > b.record_date ? 1 : 0));
  let totalCost = 0;
  let impressions = 0;
  let clicks = 0;
  let conversions = 0;
  const severityCounts: Record<'low' | 'medium' | 'high', number> = {
    low: 0,
    medium: 0,
    high: 0,
  };
  for (const row of db.detection_results) {
    if (row.campaign_id === campaignId && row.is_anomaly === 1) {
      severityCounts[row.severity] += 1;
    }
  }
  const detectionByRecord = new Map<string, StoredDetection>();
  for (const row of db.detection_results) detectionByRecord.set(row.record_id, row);

  const series: SeriesPoint[] = [];
  const anomalies: Detection[] = [];
  for (const record of records) {
    totalCost += record.cost;
    impressions += record.impressions;
    clicks += record.clicks;
    conversions += record.conversions;
    const metrics = computeMetrics(record.cost, record.impressions, record.clicks, record.conversions);
    const storedDetection = detectionByRecord.get(record.id);
    const detection = storedDetection
      ? serializeSeriesDetection(db, storedDetection, record)
      : null;
    series.push({
      record_id: record.id,
      date: record.record_date,
      cost: record.cost,
      impressions: record.impressions,
      clicks: record.clicks,
      conversions: record.conversions,
      ...metrics,
      detection,
    });
    if (detection && detection.is_anomaly) anomalies.push(detection);
  }
  anomalies.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  const metricsTotals = computeMetrics(totalCost, impressions, clicks, conversions);
  const budget = campaign.total_budget;
  return {
    campaign,
    summary: {
      cost: round(totalCost, 2),
      impressions,
      clicks,
      conversions,
      records_count: records.length,
      ...metricsTotals,
      budget_remaining: round(budget - totalCost, 2),
      budget_used_pct: round(budget > 0 ? (totalCost / budget) * 100 : 0, 1),
      anomalies_by_severity: severityCounts,
    },
    series,
    anomalies,
  };
}

export async function getCampaign(campaignId: string): Promise<CampaignDetail> {
  const db = loadDb();
  await requireUser(db);
  return buildCampaignDetail(db, campaignId, DEFAULT_MIN_DAYS);
}

export async function createCampaign(
  payload: CampaignPayload,
): Promise<{ message: string; campaign: Campaign }> {
  const db = loadDb();
  const user = await requireUser(db);
  requireAdmin(user);
  const cleaned = validateCampaignCreate(payload);
  ensureUniqueName(db, cleaned.name, cleaned.client_name);
  const now = utcNow();
  const record: StoredCampaign = {
    id: newUuid(),
    name: cleaned.name,
    client_name: cleaned.client_name,
    channel: cleaned.channel,
    start_date: cleaned.start_date,
    end_date: cleaned.end_date,
    total_budget: cleaned.total_budget,
    status: cleaned.status,
    created_by: user.id,
    created_at: now,
    updated_at: now,
  };
  db.campaigns.push(record);
  saveDb(db);
  const stats = buildCampaignStats(db, record);
  return {
    message: 'Kampanye berhasil ditambahkan.',
    campaign: serializeCampaign(stats, DEFAULT_MIN_DAYS),
  };
}

export async function updateCampaign(
  campaignId: string,
  payload: Partial<CampaignPayload>,
): Promise<{ message: string; campaign: Campaign }> {
  const db = loadDb();
  const user = await requireUser(db);
  requireAdmin(user);
  const updates = validateCampaignUpdate(payload);
  const current = campaignOr404(db, campaignId);
  if (Object.keys(updates).length === 0) {
    throw new ApiError(422, 'empty_update', 'Tidak ada perubahan yang dikirim.');
  }
  const merged = {
    name: updates.name ?? current.name,
    client_name: updates.client_name ?? current.client_name,
    channel: updates.channel ?? current.channel,
    start_date: updates.start_date ?? current.start_date,
    end_date: updates.end_date ?? current.end_date,
    total_budget: updates.total_budget ?? current.total_budget,
    status: updates.status ?? current.status,
  };
  if (merged.end_date < merged.start_date) {
    throw new ApiError(
      422,
      'validation_error',
      'Tanggal selesai tidak boleh sebelum tanggal mulai.',
      { end_date: 'Tanggal selesai tidak boleh sebelum tanggal mulai.' },
    );
  }
  ensureUniqueName(db, merged.name, merged.client_name, campaignId);
  const stored = db.campaigns.find((item) => item.id === campaignId) as StoredCampaign;
  stored.name = merged.name.trim();
  stored.client_name = merged.client_name.trim();
  stored.channel = merged.channel;
  stored.start_date = merged.start_date;
  stored.end_date = merged.end_date;
  stored.total_budget = merged.total_budget;
  stored.status = merged.status;
  stored.updated_at = utcNow();
  saveDb(db);
  return {
    message: 'Kampanye berhasil diperbarui.',
    campaign: serializeCampaign(buildCampaignStats(db, stored), DEFAULT_MIN_DAYS),
  };
}

export async function deleteCampaign(campaignId: string): Promise<{
  message: string;
  deleted_id: string;
  deleted_performance_rows: number;
  deleted_detection_rows: number;
}> {
  const db = loadDb();
  const user = await requireUser(db);
  requireAdmin(user);
  const stats = campaignOr404(db, campaignId);
  const dataRows = stats.data_days;
  const detectionRows = stats.detection_count;
  db.campaigns = db.campaigns.filter((item) => item.id !== campaignId);
  db.performance_records = db.performance_records.filter((row) => row.campaign_id !== campaignId);
  db.detection_results = db.detection_results.filter((row) => row.campaign_id !== campaignId);
  saveDb(db);
  return {
    message: `Kampanye '${stats.name}' beserta ${dataRows} data performa dan ${detectionRows} hasil deteksi berhasil dihapus.`,
    deleted_id: campaignId,
    deleted_performance_rows: dataRows,
    deleted_detection_rows: detectionRows,
  };
}
