/** Logika domain bersama: label, metrik, status monitoring, periode, serialisasi. */
import type {
  Campaign,
  CampaignStatus,
  Detection,
  FollowUpStatus,
  MonitoringStatus,
  PerformanceRecord,
  Role,
  Severity,
  User,
} from '../types';
import type { LocalDatabase, StoredCampaign, StoredDetection, StoredPerformance, StoredUser } from './db.ts';
import { ApiError } from './errors.ts';

export const CHANNELS = ['Google Ads', 'Meta Ads', 'YouTube Ads', 'TikTok Ads', 'Lainnya'] as const;
export const ROLES: Role[] = ['admin', 'marketing_staff'];
export const FOLLOW_UP_STATUSES: FollowUpStatus[] = ['new', 'reviewing', 'done'];
export const SEVERITIES: Severity[] = ['low', 'medium', 'high'];
export const DEFAULT_MIN_DAYS = 14;

export const SEVERITY_LABELS: Record<string, string> = { low: 'Rendah', medium: 'Sedang', high: 'Tinggi' };
export const SEVERITY_RANK: Record<string, number> = { low: 1, medium: 2, high: 3 };
export const FOLLOW_UP_LABELS: Record<string, string> = { new: 'Baru', reviewing: 'Sedang Ditinjau', done: 'Selesai' };
export const MONITORING_LABELS: Record<string, string> = {
  normal: 'Normal',
  anomaly: 'Anomali',
  not_analyzed: 'Belum Dianalisis',
  insufficient_data: 'Data Belum Cukup',
};
export const CAMPAIGN_STATUS_LABELS: Record<string, string> = { active: 'Aktif', finished: 'Selesai' };
export const ROLE_LABELS: Record<string, string> = { admin: 'Admin', marketing_staff: 'Marketing Staff' };

export function utcNow(): string {
  return new Date().toISOString().replace(/\.\d{3}Z$/, '+00:00');
}

export function round(value: number, digits = 2): number {
  const factor = 10 ** digits;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

export function computeMetrics(cost: number, impressions: number, clicks: number, conversions: number) {
  const costValue = Number(cost) || 0;
  const impressionsValue = Number(impressions) || 0;
  const clicksValue = Number(clicks) || 0;
  const conversionsValue = Number(conversions) || 0;
  return {
    ctr: impressionsValue > 0 ? round(clicksValue / impressionsValue, 6) : 0,
    cpc: clicksValue > 0 ? round(costValue / clicksValue, 2) : 0,
    cpa: conversionsValue > 0 ? round(costValue / conversionsValue, 2) : 0,
    cvr: clicksValue > 0 ? round(conversionsValue / clicksValue, 6) : 0,
  };
}

export function monitoringStatus(
  dataDays: number,
  detectionCount: number,
  openAnomalyCount: number,
  minDays = DEFAULT_MIN_DAYS,
): MonitoringStatus {
  if (dataDays <= 0) return 'not_analyzed';
  if (dataDays < minDays) return 'insufficient_data';
  if (detectionCount <= 0) return 'not_analyzed';
  return openAnomalyCount > 0 ? 'anomaly' : 'normal';
}

export function serializeUser(user: StoredUser): User {
  return {
    id: user.id,
    full_name: user.full_name,
    email: user.email,
    role: user.role,
    role_label: ROLE_LABELS[user.role] ?? user.role,
    created_at: user.created_at,
  };
}

export function findUser(db: LocalDatabase, userId: string | null | undefined): StoredUser | undefined {
  return userId ? db.users.find((user) => user.id === userId) : undefined;
}

export function userName(db: LocalDatabase, userId: string | null | undefined): string | null {
  return findUser(db, userId)?.full_name ?? null;
}

export interface CampaignStats extends StoredCampaign {
  created_by_name: string | null;
  data_days: number;
  first_data_date: string | null;
  last_data_date: string | null;
  detection_count: number;
  anomaly_count: number;
  open_anomaly_count: number;
  last_analyzed_at: string | null;
}

export function getCampaignStats(db: LocalDatabase, campaignId: string): CampaignStats | undefined {
  const campaign = db.campaigns.find((item) => item.id === campaignId);
  if (!campaign) return undefined;
  return buildCampaignStats(db, campaign);
}

export function buildCampaignStats(db: LocalDatabase, campaign: StoredCampaign): CampaignStats {
  const records = db.performance_records.filter((row) => row.campaign_id === campaign.id);
  const detections = db.detection_results.filter((row) => row.campaign_id === campaign.id);
  let firstDate: string | null = null;
  let lastDate: string | null = null;
  for (const row of records) {
    if (!firstDate || row.record_date < firstDate) firstDate = row.record_date;
    if (!lastDate || row.record_date > lastDate) lastDate = row.record_date;
  }
  let lastAnalyzed: string | null = null;
  for (const row of detections) {
    if (!lastAnalyzed || row.analyzed_at > lastAnalyzed) lastAnalyzed = row.analyzed_at;
  }
  const anomalies = detections.filter((row) => row.is_anomaly === 1);
  return {
    ...campaign,
    created_by_name: userName(db, campaign.created_by),
    data_days: records.length,
    first_data_date: firstDate,
    last_data_date: lastDate,
    detection_count: detections.length,
    anomaly_count: anomalies.length,
    open_anomaly_count: anomalies.filter((row) => row.follow_up_status !== 'done').length,
    last_analyzed_at: lastAnalyzed,
  };
}

export function listCampaignStats(
  db: LocalDatabase,
  filters: { channel?: string | null; client?: string | null; status?: string | null } = {},
): CampaignStats[] {
  const channel = filters.channel && filters.channel !== 'all' ? filters.channel : null;
  const client = filters.client && filters.client !== 'all' ? filters.client : null;
  const status = filters.status && filters.status !== 'all' ? filters.status : null;
  return db.campaigns
    .filter(
      (campaign) =>
        (!channel || campaign.channel === channel) &&
        (!client || campaign.client_name === client) &&
        (!status || campaign.status === status),
    )
    .map((campaign) => buildCampaignStats(db, campaign))
    .sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
}

export function serializeCampaign(stats: CampaignStats, minDays = DEFAULT_MIN_DAYS): Campaign {
  const status = monitoringStatus(
    stats.data_days,
    stats.detection_count,
    stats.open_anomaly_count,
    minDays,
  );
  return {
    id: stats.id,
    name: stats.name,
    client_name: stats.client_name,
    channel: stats.channel,
    start_date: stats.start_date,
    end_date: stats.end_date,
    total_budget: round(stats.total_budget, 2),
    status: stats.status,
    status_label: CAMPAIGN_STATUS_LABELS[stats.status] ?? stats.status,
    created_by: stats.created_by,
    created_by_name: stats.created_by_name,
    created_at: stats.created_at,
    updated_at: stats.updated_at,
    data_days: stats.data_days,
    first_data_date: stats.first_data_date,
    last_data_date: stats.last_data_date,
    detection_count: stats.detection_count,
    anomaly_count: stats.anomaly_count,
    open_anomaly_count: stats.open_anomaly_count,
    last_analyzed_at: stats.last_analyzed_at,
    monitoring_status: status,
    monitoring_status_label: MONITORING_LABELS[status],
  };
}

export function serializePerformanceRow(db: LocalDatabase, row: StoredPerformance): PerformanceRecord {
  const metrics = computeMetrics(row.cost, row.impressions, row.clicks, row.conversions);
  return {
    id: row.id,
    campaign_id: row.campaign_id,
    date: row.record_date,
    cost: round(row.cost, 2),
    impressions: Math.trunc(row.impressions),
    clicks: Math.trunc(row.clicks),
    conversions: Math.trunc(row.conversions),
    ...metrics,
    input_by: row.input_by,
    input_by_name: userName(db, row.input_by),
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

export function serializeDetection(db: LocalDatabase, row: StoredDetection, includeDetails: 'list' | 'basic' = 'list'): Detection {
  const record = db.performance_records.find((item) => item.id === row.record_id);
  const campaign = db.campaigns.find((item) => item.id === row.campaign_id);
  const base: Detection = {
    id: row.id,
    campaign_id: row.campaign_id,
    record_id: row.record_id,
    date: record?.record_date ?? '',
    record_date: record?.record_date ?? '',
    is_anomaly: row.is_anomaly === 1,
    anomaly_score: round(row.anomaly_score, 6),
    severity: row.severity,
    severity_label: SEVERITY_LABELS[row.severity] ?? row.severity,
    reason: row.reason,
    recommendation: row.recommendation,
    follow_up_status: row.follow_up_status,
    follow_up_label: FOLLOW_UP_LABELS[row.follow_up_status] ?? row.follow_up_status,
    follow_up_note: row.follow_up_note,
    analyzed_by: row.analyzed_by,
    analyzed_by_name: userName(db, row.analyzed_by),
    analyzed_at: row.analyzed_at,
  };
  if (includeDetails === 'list' && campaign) {
    return {
      ...base,
      campaign_name: campaign.name,
      client_name: campaign.client_name,
      channel: campaign.channel,
    };
  }
  return base;
}

export function datasetPeriod(db: LocalDatabase): [string | null, string | null] {
  let minDate: string | null = null;
  let maxDate: string | null = null;
  for (const row of db.performance_records) {
    if (!minDate || row.record_date < minDate) minDate = row.record_date;
    if (!maxDate || row.record_date > maxDate) maxDate = row.record_date;
  }
  return [minDate, maxDate];
}

export function dateToUtcMs(iso: string): number {
  const [year, month, day] = iso.split('-').map((part) => Number(part));
  return Date.UTC(year, (month || 1) - 1, day || 1);
}

export function addDaysISO(iso: string, days: number): string {
  const date = new Date(dateToUtcMs(iso) + days * 86_400_000);
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function daysBetweenISO(start: string, end: string): number {
  return Math.round((dateToUtcMs(end) - dateToUtcMs(start)) / 86_400_000);
}

export function todayLocalISO(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

export function formatDateISO(date: Date): string {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`;
}

/** Mengubah string tanggal YYYY-MM-DD menjadi Date UTC; null bila tidak valid. */
export function parseISODateStrict(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [year, month, day] = value.split('-').map((part) => Number(part));
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return date;
}

export function resolvePeriod(
  db: LocalDatabase,
  dateFrom: string | null | undefined,
  dateTo: string | null | undefined,
  defaultDays = 30,
): [string, string] {
  const [, maxRaw] = datasetPeriod(db);
  const maxAvailable = maxRaw ?? null;
  if (dateFrom && dateTo && dateFrom > dateTo) {
    throw new ApiError(
      422,
      'invalid_date_range',
      'Tanggal awal tidak boleh setelah tanggal akhir.',
      { date_from: 'Tanggal awal melewati tanggal akhir.' },
    );
  }
  if (!dateFrom && !dateTo) {
    if (!maxAvailable) {
      const today = todayLocalISO();
      return [addDaysISO(today, -(defaultDays - 1)), today];
    }
    return [addDaysISO(maxAvailable, -(defaultDays - 1)), maxAvailable];
  }
  if (!dateFrom && dateTo) {
    return [addDaysISO(dateTo as string, -(defaultDays - 1)), dateTo as string];
  }
  if (dateFrom && !dateTo) {
    const end = maxAvailable && maxAvailable >= dateFrom ? maxAvailable : dateFrom;
    return [dateFrom, end];
  }
  return [dateFrom as string, dateTo as string];
}

export function clientOptions(db: LocalDatabase): string[] {
  return Array.from(new Set(db.campaigns.map((campaign) => campaign.client_name))).sort((a, b) =>
    a.toLowerCase().localeCompare(b.toLowerCase()),
  );
}

export function normalizeChannelFilter(channel: string | null | undefined): string | null {
  if (channel === null || channel === undefined) return null;
  const value = channel.trim();
  if (!value || value.toLowerCase() === 'all') return null;
  if (!(CHANNELS as readonly string[]).includes(value)) {
    throw new ApiError(422, 'invalid_channel', 'Kanal iklan tidak dikenal.', {
      channel: 'Pilihan kanal tidak valid.',
    });
  }
  return value;
}
