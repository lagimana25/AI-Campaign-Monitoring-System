/** Database JSON berversi di localStorage untuk aplikasi mandiri. */
import seedJson from './seedData.json' with { type: 'json' };
import evaluationDatasetJson from './evaluationDataset.json' with { type: 'json' };
import type { CampaignStatus, FollowUpStatus, Role, Severity } from '../types';
import { ApiError } from './errors.ts';
import { readItem, writeItem } from './storage.ts';

export const DB_STORAGE_KEY = 'campaign-monitor-db-v1';
export const DB_SCHEMA_VERSION = 1 as const;
export const DEFAULT_MIN_ANALYSIS_DAYS = 14;

export interface StoredUser {
  id: string;
  full_name: string;
  email: string;
  password_hash: string;
  role: Role;
  created_at: string;
}

export interface StoredCampaign {
  id: string;
  name: string;
  client_name: string;
  channel: string;
  start_date: string;
  end_date: string;
  total_budget: number;
  status: CampaignStatus;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface StoredPerformance {
  id: string;
  campaign_id: string;
  record_date: string;
  cost: number;
  impressions: number;
  clicks: number;
  conversions: number;
  input_by: string;
  created_at: string;
  updated_at: string;
}

export interface StoredDetection {
  id: string;
  campaign_id: string;
  record_id: string;
  is_anomaly: 0 | 1;
  anomaly_score: number;
  severity: Severity;
  reason: string;
  recommendation: string;
  follow_up_status: FollowUpStatus;
  follow_up_note: string | null;
  analyzed_by: string;
  analyzed_at: string;
}

export interface LocalDatabase {
  schema_version: typeof DB_SCHEMA_VERSION;
  users: StoredUser[];
  campaigns: StoredCampaign[];
  performance_records: StoredPerformance[];
  detection_results: StoredDetection[];
}

export interface BackupEnvelope extends LocalDatabase {
  exported_at: string;
  app: 'ai-campaign-monitor';
}

const CHANNELS = ['Google Ads', 'Meta Ads', 'YouTube Ads', 'TikTok Ads', 'Lainnya'];
const ROLES = ['admin', 'marketing_staff'];
const CAMPAIGN_STATUSES = ['active', 'finished'];
const SEVERITIES = ['low', 'medium', 'high'];
const FOLLOW_UP_STATUSES = ['new', 'reviewing', 'done'];

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function createSeedDatabase(): LocalDatabase {
  return structuredClone(seedJson) as unknown as LocalDatabase;
}

export function createSeedEnvelope(): BackupEnvelope {
  return {
    app: 'ai-campaign-monitor',
    exported_at: new Date().toISOString(),
    ...createSeedDatabase(),
  };
}

export function loadDb(): LocalDatabase {
  const raw = readItem(DB_STORAGE_KEY);
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as LocalDatabase;
      if (isRecord(parsed) && parsed.schema_version === DB_SCHEMA_VERSION) {
        if (
          Array.isArray(parsed.users) &&
          Array.isArray(parsed.campaigns) &&
          Array.isArray(parsed.performance_records) &&
          Array.isArray(parsed.detection_results)
        ) {
          return parsed;
        }
      }
    } catch {
      // Data rusak: pulihkan ke seed demo di bawah.
    }
  }
  const seeded = createSeedDatabase();
  saveDb(seeded);
  return seeded;
}

export function saveDb(db: LocalDatabase): void {
  try {
    writeItem(DB_STORAGE_KEY, JSON.stringify(db));
  } catch (error) {
    if (error instanceof Error && error.message.includes('Web Crypto')) throw error;
    throw new ApiError(
      507,
      'storage_full',
      'Penyimpanan lokal browser penuh atau tidak tersedia. Ekspor cadangan lalu hapus data lama sebelum mencoba lagi.',
    );
  }
}

export function resetDbToSeed(): LocalDatabase {
  const seeded = createSeedDatabase();
  saveDb(seeded);
  return seeded;
}

/** Validasi struktur cadangan sebelum mengganti database aktif. */
export function validateDatabaseShape(value: unknown): LocalDatabase {
  const fail = (reason: string): never => {
    throw new ApiError(422, 'invalid_backup', `Berkas cadangan tidak valid: ${reason}`);
  };
  if (!isRecord(value)) fail('format utama harus berupa objek JSON.');
  const record = value as Record<string, unknown>;
  if (record.schema_version !== DB_SCHEMA_VERSION) {
    fail(`versi skema tidak didukung (diharapkan ${DB_SCHEMA_VERSION}).`);
  }
  const users = record.users;
  const campaigns = record.campaigns;
  const performance = record.performance_records;
  const detections = record.detection_results;
  if (!Array.isArray(users) || !Array.isArray(campaigns) || !Array.isArray(performance) || !Array.isArray(detections)) {
    fail('tabel users, campaigns, performance_records, dan detection_results wajib berupa array.');
  }

  const userIds = new Set<string>();
  const emails = new Set<string>();
  for (const raw of users as unknown[]) {
    if (!isRecord(raw)) fail('data pengguna rusak.');
    const user = raw as Record<string, unknown>;
    if (!isNonEmptyString(user.id) || !isNonEmptyString(user.full_name) || !isNonEmptyString(user.email)) {
      fail('identitas pengguna tidak lengkap.');
    }
    if (typeof user.password_hash !== 'string' || !user.password_hash.startsWith('pbkdf2_sha256$')) {
      fail('format hash kata sandi pengguna tidak dikenal.');
    }
    if (!ROLES.includes(String(user.role))) fail('role pengguna tidak dikenal.');
    if (typeof user.created_at !== 'string') fail('tanggal pembuatan pengguna tidak valid.');
    if (userIds.has(user.id as string)) fail('ID pengguna ganda.');
    const emailKey = (user.email as string).toLowerCase();
    if (emails.has(emailKey)) fail('email pengguna ganda.');
    userIds.add(user.id as string);
    emails.add(emailKey);
  }
  if (userIds.size === 0) fail('tidak ada akun pengguna.');

  const campaignIds = new Set<string>();
  const campaignKeys = new Set<string>();
  for (const raw of campaigns as unknown[]) {
    if (!isRecord(raw)) fail('data kampanye rusak.');
    const campaign = raw as Record<string, unknown>;
    if (
      !isNonEmptyString(campaign.id) ||
      !isNonEmptyString(campaign.name) ||
      !isNonEmptyString(campaign.client_name) ||
      !CHANNELS.includes(String(campaign.channel)) ||
      !CAMPAIGN_STATUSES.includes(String(campaign.status)) ||
      !isNonEmptyString(campaign.start_date) ||
      !isNonEmptyString(campaign.end_date) ||
      typeof campaign.total_budget !== 'number' ||
      !Number.isFinite(campaign.total_budget) ||
      campaign.total_budget <= 0 ||
      !userIds.has(String(campaign.created_by))
    ) {
      fail('isian kampanye tidak lengkap atau tidak valid.');
    }
    if ((campaign.end_date as string) < (campaign.start_date as string)) fail('rentang tanggal kampanye terbalik.');
    if (campaignIds.has(campaign.id as string)) fail('ID kampanye ganda.');
    const key = `${(campaign.name as string).toLowerCase()}\u0000${(campaign.client_name as string).toLowerCase()}`;
    if (campaignKeys.has(key)) fail('nama kampanye ganda untuk klien yang sama.');
    campaignIds.add(campaign.id as string);
    campaignKeys.add(key);
  }

  const performanceIds = new Set<string>();
  const performanceKeys = new Set<string>();
  for (const raw of performance as unknown[]) {
    if (!isRecord(raw)) fail('data performa rusak.');
    const row = raw as Record<string, unknown>;
    if (
      !isNonEmptyString(row.id) ||
      !campaignIds.has(String(row.campaign_id)) ||
      !isNonEmptyString(row.record_date) ||
      typeof row.cost !== 'number' ||
      !Number.isFinite(row.cost) ||
      row.cost < 0 ||
      !Number.isInteger(row.impressions) ||
      !Number.isInteger(row.clicks) ||
      !Number.isInteger(row.conversions) ||
      (row.impressions as number) < 0 ||
      (row.clicks as number) < 0 ||
      (row.conversions as number) < 0 ||
      (row.clicks as number) > (row.impressions as number) ||
      !userIds.has(String(row.input_by))
    ) {
      fail('baris performa tidak valid.');
    }
    if (performanceIds.has(row.id as string)) fail('ID performa ganda.');
    const key = `${row.campaign_id}\u0000${row.record_date}`;
    if (performanceKeys.has(key)) fail('data performa ganda untuk kampanye dan tanggal yang sama.');
    performanceIds.add(row.id as string);
    performanceKeys.add(key);
  }

  const recordCampaign = new Map<string, string>();
  for (const row of performance as StoredPerformance[]) recordCampaign.set(row.id, row.campaign_id);
  const detectionIds = new Set<string>();
  const detectionRecords = new Set<string>();
  for (const raw of detections as unknown[]) {
    if (!isRecord(raw)) fail('hasil deteksi rusak.');
    const row = raw as Record<string, unknown>;
    if (
      !isNonEmptyString(row.id) ||
      !campaignIds.has(String(row.campaign_id)) ||
      !recordCampaign.has(String(row.record_id)) ||
      recordCampaign.get(String(row.record_id)) !== row.campaign_id ||
      (row.is_anomaly !== 0 && row.is_anomaly !== 1) ||
      typeof row.anomaly_score !== 'number' ||
      !Number.isFinite(row.anomaly_score) ||
      !SEVERITIES.includes(String(row.severity)) ||
      typeof row.reason !== 'string' ||
      typeof row.recommendation !== 'string' ||
      !FOLLOW_UP_STATUSES.includes(String(row.follow_up_status)) ||
      (row.follow_up_note !== null && typeof row.follow_up_note !== 'string') ||
      !userIds.has(String(row.analyzed_by)) ||
      typeof row.analyzed_at !== 'string'
    ) {
      fail('hasil deteksi tidak valid.');
    }
    if (detectionIds.has(row.id as string)) fail('ID deteksi ganda.');
    if (detectionRecords.has(row.record_id as string)) fail('satu baris performa memiliki lebih dari satu hasil deteksi.');
    detectionIds.add(row.id as string);
    detectionRecords.add(row.record_id as string);
  }

  return {
    schema_version: DB_SCHEMA_VERSION,
    users: structuredClone(users as StoredUser[]),
    campaigns: structuredClone(campaigns as StoredCampaign[]),
    performance_records: structuredClone(performance as StoredPerformance[]),
    detection_results: structuredClone(detections as StoredDetection[]),
  };
}

export function loadEvaluationDatasetRaw(): unknown {
  return evaluationDatasetJson;
}
