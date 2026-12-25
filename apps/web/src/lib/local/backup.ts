/** Layanan cadangan (backup), pemulihan (restore), dan reset data demo lokal (khusus Admin). */
import { requireAdmin, requireUser } from './auth.ts';
import { clearStoredAuth } from './session.ts';
import {
  DB_SCHEMA_VERSION,
  loadDb,
  resetDbToSeed,
  saveDb,
  validateDatabaseShape,
  type LocalDatabase,
} from './db.ts';
import { ApiError } from './errors.ts';

export interface BackupFile {
  filename: string;
  content: string;
  mediaType: string;
}

export interface BackupCounts {
  users: number;
  campaigns: number;
  performance_records: number;
  detection_results: number;
}

export interface RestoreResult {
  message: string;
  requires_relogin: boolean;
  counts: BackupCounts;
}

function countsOf(db: LocalDatabase): BackupCounts {
  return {
    users: db.users.length,
    campaigns: db.campaigns.length,
    performance_records: db.performance_records.length,
    detection_results: db.detection_results.length,
  };
}

function backupStamp(): string {
  const now = new Date();
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`;
}

export async function exportBackup(): Promise<BackupFile> {
  const db = loadDb();
  const user = await requireUser(db);
  requireAdmin(user);
  const envelope = {
    app: 'ai-campaign-monitor',
    exported_at: new Date().toISOString(),
    schema_version: DB_SCHEMA_VERSION,
    users: db.users,
    campaigns: db.campaigns,
    performance_records: db.performance_records,
    detection_results: db.detection_results,
  };
  return {
    filename: `cadangan-campaign-monitor-${backupStamp()}.json`,
    content: JSON.stringify(envelope, null, 2),
    mediaType: 'application/json; charset=utf-8',
  };
}

export async function importBackup(payload: unknown): Promise<RestoreResult> {
  const db = loadDb();
  const current = await requireUser(db);
  requireAdmin(current);

  let parsed: unknown = payload;
  if (typeof payload === 'string') {
    try {
      parsed = JSON.parse(payload.replace(/^\uFEFF/, ''));
    } catch {
      throw new ApiError(422, 'invalid_backup', 'Berkas cadangan bukan JSON yang valid.');
    }
  }
  const restored = validateDatabaseShape(parsed);
  saveDb(restored);

  const stillAdmin = restored.users.some(
    (item) => item.id === current.id && item.role === 'admin',
  );
  if (!stillAdmin) clearStoredAuth();
  const counts = countsOf(restored);
  return {
    message: stillAdmin
      ? `Cadangan berhasil dipulihkan (${counts.campaigns} kampanye, ${counts.performance_records} data performa, ${counts.detection_results} hasil deteksi).`
      : `Cadangan berhasil dipulihkan, tetapi akun Admin Anda tidak ada di data cadangan. Silakan masuk kembali.`,
    requires_relogin: !stillAdmin,
    counts,
  };
}

export async function resetDemoData(): Promise<RestoreResult> {
  const db = loadDb();
  const current = await requireUser(db);
  requireAdmin(current);
  const seeded = resetDbToSeed();
  const stillAdmin = seeded.users.some(
    (item) => item.id === current.id && item.role === 'admin',
  );
  if (!stillAdmin) clearStoredAuth();
  const counts = countsOf(seeded);
  return {
    message: stillAdmin
      ? `Data demo berhasil dikembalikan ke kondisi awal (${counts.campaigns} kampanye, ${counts.performance_records} data performa, ${counts.detection_results} hasil deteksi).`
      : `Data demo berhasil dikembalikan ke kondisi awal, tetapi akun Admin Anda tidak ada di data demo. Silakan masuk kembali.`,
    requires_relogin: !stillAdmin,
    counts,
  };
}
