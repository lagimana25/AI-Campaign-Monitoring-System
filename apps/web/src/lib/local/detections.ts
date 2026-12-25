/** Layanan daftar hasil deteksi dan pembaruan tindak lanjut anomali. */
import type { Detection, DetectionListResponse, FollowUpStatus } from '../types';
import { requireStaff, requireUser } from './auth.ts';
import { loadDb, saveDb } from './db.ts';
import {
  FOLLOW_UP_LABELS,
  FOLLOW_UP_STATUSES,
  SEVERITIES,
  SEVERITY_LABELS,
  SEVERITY_RANK,
  serializeDetection,
} from './domain.ts';
import { ApiError } from './errors.ts';
import {
  checkChoice,
  checkString,
  isPlainObject,
  isValidISODate,
  throwIfFields,
  validationFail,
} from './validate.ts';

export interface DetectionListParams {
  campaign_id?: string;
  severity?: string;
  follow_up_status?: string;
  date_from?: string;
  date_to?: string;
  only_anomalies?: boolean;
  limit?: number;
}

export async function listDetections(
  params: DetectionListParams = {},
): Promise<DetectionListResponse> {
  const db = loadDb();
  await requireUser(db);
  const from = params.date_from?.trim() || undefined;
  const to = params.date_to?.trim() || undefined;
  const fields: Record<string, string> = {};
  if (from !== undefined && !isValidISODate(from)) fields.date_from = 'Input harus berupa tanggal yang valid.';
  if (to !== undefined && !isValidISODate(to)) fields.date_to = 'Input harus berupa tanggal yang valid.';
  let limit = 200;
  if (params.limit !== undefined && params.limit !== null) {
    const raw = params.limit as unknown;
    if (typeof raw !== 'number' || !Number.isInteger(raw)) {
      fields.limit = 'Nilai harus berupa angka.';
    } else if (raw < 1) {
      fields.limit = 'Nilai tidak boleh kurang dari 1.';
    } else if (raw > 1000) {
      fields.limit = 'Nilai tidak boleh melebihi 1000.';
    } else {
      limit = raw;
    }
  }
  throwIfFields(fields);
  if (from && to && from > to) {
    throw new ApiError(422, 'invalid_date_range', 'Tanggal awal tidak boleh setelah tanggal akhir.');
  }
  const onlyAnomalies = params.only_anomalies !== false;
  if (params.severity) {
    if (!SEVERITIES.includes(params.severity as never)) {
      throw new ApiError(422, 'invalid_severity', 'Tingkat keparahan tidak dikenal.');
    }
  }
  if (params.follow_up_status) {
    if (!FOLLOW_UP_STATUSES.includes(params.follow_up_status as FollowUpStatus)) {
      throw new ApiError(422, 'invalid_follow_up_status', 'Status tindak lanjut tidak dikenal.');
    }
  }

  const recordById = new Map(db.performance_records.map((row) => [row.id, row]));
  const rows = db.detection_results
    .filter((row) => {
      if (params.campaign_id && row.campaign_id !== params.campaign_id) return false;
      if (onlyAnomalies && row.is_anomaly !== 1) return false;
      if (params.severity && row.severity !== params.severity) return false;
      if (params.follow_up_status && row.follow_up_status !== params.follow_up_status) return false;
      const record = recordById.get(row.record_id);
      if (!record) return false;
      if (from && record.record_date < from) return false;
      if (to && record.record_date > to) return false;
      return true;
    })
    .sort((a, b) => {
      const recordA = recordById.get(a.record_id);
      const recordB = recordById.get(b.record_id);
      const dateA = recordA?.record_date ?? '';
      const dateB = recordB?.record_date ?? '';
      if (dateA !== dateB) return dateA < dateB ? 1 : -1;
      const rankDiff = (SEVERITY_RANK[b.severity] ?? 0) - (SEVERITY_RANK[a.severity] ?? 0);
      if (rankDiff !== 0) return rankDiff;
      if (a.analyzed_at !== b.analyzed_at) return a.analyzed_at < b.analyzed_at ? 1 : -1;
      return 0;
    })
    .slice(0, limit);

  return {
    detections: rows.map((row) => serializeDetection(db, row, 'list')),
    count: rows.length,
  };
}

interface CleanFollowUp {
  follow_up_status: FollowUpStatus;
  follow_up_note: string | null;
}

function validateFollowUp(payload: unknown): CleanFollowUp {
  if (!isPlainObject(payload)) validationFail({ form: 'Data yang dikirim tidak valid.' });
  const fields: Record<string, string> = {};
  const status = checkChoice(
    fields,
    'follow_up_status',
    payload.follow_up_status,
    FOLLOW_UP_STATUSES,
  );
  let note: string | null = null;
  if (payload.follow_up_note !== undefined && payload.follow_up_note !== null) {
    const raw = checkString(fields, 'follow_up_note', payload.follow_up_note, { max: 1000 });
    if (raw !== null) note = raw.trim() || null;
  }
  throwIfFields(fields);
  return { follow_up_status: status as FollowUpStatus, follow_up_note: note };
}

export async function updateFollowUp(
  detectionId: string,
  payload: { follow_up_status: FollowUpStatus; follow_up_note: string | null },
): Promise<{ message: string; detection: Detection }> {
  const db = loadDb();
  const user = await requireUser(db);
  requireStaff(user);
  const cleaned = validateFollowUp(payload);
  const existing = db.detection_results.find((row) => row.id === detectionId);
  if (!existing) {
    throw new ApiError(404, 'detection_not_found', 'Hasil deteksi tidak ditemukan.');
  }
  if (existing.is_anomaly !== 1) {
    throw new ApiError(
      400,
      'not_anomaly',
      'Status tindak lanjut hanya dapat diubah untuk baris anomali.',
    );
  }
  existing.follow_up_status = cleaned.follow_up_status;
  existing.follow_up_note = cleaned.follow_up_note;
  saveDb(db);
  return {
    message: 'Status tindak lanjut berhasil diperbarui.',
    detection: serializeDetection(db, existing, 'list'),
  };
}

// Diekspor untuk memudahkan pengujian label tanpa memanggil API.
export { FOLLOW_UP_LABELS, SEVERITY_LABELS };
