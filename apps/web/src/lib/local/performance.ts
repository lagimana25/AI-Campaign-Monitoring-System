/** Layanan input performa manual, impor CSV, dan contoh CSV. */
import type {
  CsvCommitResponse,
  CsvPreviewResponse,
  CsvPreviewRow,
  CsvSummary,
  PerformancePayload,
  PerformanceRecord,
} from '../types';
import { requireStaff, requireUser } from './auth.ts';
import { newUuid } from './crypto.ts';
import {
  loadDb,
  saveDb,
  type LocalDatabase,
  type StoredPerformance,
} from './db.ts';
import { addDaysISO, serializePerformanceRow, utcNow } from './domain.ts';
import { ApiError } from './errors.ts';
import {
  checkBoolean,
  checkDate,
  checkInteger,
  checkNumber,
  checkString,
  isPlainObject,
  isValidISODate,
  throwIfFields,
  validationFail,
} from './validate.ts';

export const REQUIRED_COLUMNS = [
  'campaign_id',
  'date',
  'cost',
  'impressions',
  'clicks',
  'conversions',
] as const;

export const MAX_CSV_BYTES = 2 * 1024 * 1024;
export const MAX_CSV_ROWS = 5000;

export const CHANNEL_SAMPLE_BASE: Record<
  string,
  { cost: number; impressions: number; clicks: number; conversions: number }
> = {
  'Google Ads': { cost: 6_400_000, impressions: 30_000, clicks: 1_800, conversions: 84 },
  'Meta Ads': { cost: 5_400_000, impressions: 88_000, clicks: 1_760, conversions: 67 },
  'YouTube Ads': { cost: 4_300_000, impressions: 205_000, clicks: 1_520, conversions: 38 },
  'TikTok Ads': { cost: 4_800_000, impressions: 142_000, clicks: 1_820, conversions: 56 },
  Lainnya: { cost: 3_500_000, impressions: 45_000, clicks: 900, conversions: 27 },
};

function campaignOr404(db: LocalDatabase, campaignId: string) {
  const campaign = db.campaigns.find((item) => item.id === campaignId);
  if (!campaign) throw new ApiError(404, 'campaign_not_found', 'Kampanye tidak ditemukan.');
  return campaign;
}

export function serializePerformance(
  db: LocalDatabase,
  record: StoredPerformance,
  campaignName?: string,
): PerformanceRecord {
  const base = serializePerformanceRow(db, record);
  return campaignName !== undefined ? { ...base, campaign_name: campaignName } : base;
}

export async function listCampaignPerformance(
  campaignId: string,
  params: { date_from?: string; date_to?: string; limit?: number } = {},
): Promise<{
  campaign: { id: string; name: string; channel: string };
  total: number;
  records: PerformanceRecord[];
}> {
  const db = loadDb();
  await requireUser(db);
  const campaign = campaignOr404(db, campaignId);
  const from = params.date_from?.trim() || undefined;
  const to = params.date_to?.trim() || undefined;
  if (from && !isValidISODate(from)) {
    throw new ApiError(422, 'validation_error', 'Data yang dikirim tidak valid. Periksa kembali isian Anda.', {
      date_from: 'Tanggal tidak valid.',
    });
  }
  if (to && !isValidISODate(to)) {
    throw new ApiError(422, 'validation_error', 'Data yang dikirim tidak valid. Periksa kembali isian Anda.', {
      date_to: 'Tanggal tidak valid.',
    });
  }
  if (from && to && from > to) {
    throw new ApiError(422, 'invalid_date_range', 'Tanggal awal tidak boleh setelah tanggal akhir.');
  }
  let rows = db.performance_records
    .filter((row) => row.campaign_id === campaignId)
    .filter((row) => (!from || row.record_date >= from) && (!to || row.record_date <= to))
    .sort((a, b) => (a.record_date < b.record_date ? -1 : a.record_date > b.record_date ? 1 : 0));
  const total = rows.length;
  if (params.limit && params.limit > 0 && rows.length > params.limit) rows = rows.slice(-params.limit);
  return {
    campaign: { id: campaign.id, name: campaign.name, channel: campaign.channel },
    total,
    records: rows.map((row) => serializePerformance(db, row)),
  };
}

interface CleanPerformance {
  campaign_id: string;
  date: string;
  cost: number;
  impressions: number;
  clicks: number;
  conversions: number;
  overwrite: boolean;
}

function validatePerformanceCreate(payload: unknown): CleanPerformance {
  if (!isPlainObject(payload)) validationFail({ form: 'Data yang dikirim tidak valid.' });
  const fields: Record<string, string> = {};
  const campaignId = checkString(fields, 'campaign_id', payload.campaign_id, { min: 1, max: 64 });
  const date = checkDate(fields, 'date', payload.date);
  const cost = checkNumber(fields, 'cost', payload.cost, { ge: 0, le: 1_000_000_000_000_000 });
  const impressions = checkInteger(fields, 'impressions', payload.impressions, {
    ge: 0,
    le: 1_000_000_000_000,
  });
  const clicks = checkInteger(fields, 'clicks', payload.clicks, { ge: 0, le: 1_000_000_000_000 });
  const conversions = checkInteger(fields, 'conversions', payload.conversions, {
    ge: 0,
    le: 1_000_000_000_000,
  });
  const overwrite = checkBoolean(fields, 'overwrite', payload.overwrite, false);
  throwIfFields(fields);
  if ((clicks as number) > (impressions as number)) {
    throw new ApiError(422, 'validation_error', 'Jumlah klik tidak boleh melebihi impresi.', {
      clicks: 'Jumlah klik tidak boleh melebihi impresi.',
    });
  }
  return {
    campaign_id: campaignId as string,
    date: date as string,
    cost: cost as number,
    impressions: impressions as number,
    clicks: clicks as number,
    conversions: conversions as number,
    overwrite,
  };
}

export async function createPerformance(payload: PerformancePayload): Promise<{
  message: string;
  overwritten: boolean;
  record: PerformanceRecord;
}> {
  const db = loadDb();
  const user = await requireUser(db);
  const staff = requireStaff(user);
  const cleaned = validatePerformanceCreate(payload);
  const campaign = campaignOr404(db, cleaned.campaign_id);
  const existing = db.performance_records.find(
    (row) => row.campaign_id === campaign.id && row.record_date === cleaned.date,
  );
  if (existing && !cleaned.overwrite) {
    throw new ApiError(
      409,
      'duplicate_record',
      `Data performa ${campaign.name} untuk tanggal ${cleaned.date} sudah ada. Konfirmasi untuk menimpa data lama.`,
      { date: 'Data pada tanggal ini sudah ada.' },
    );
  }
  const now = utcNow();
  const overwritten = Boolean(existing);
  let recordId: string;
  if (existing) {
    existing.cost = cleaned.cost;
    existing.impressions = cleaned.impressions;
    existing.clicks = cleaned.clicks;
    existing.conversions = cleaned.conversions;
    existing.input_by = staff.id;
    existing.updated_at = now;
    recordId = existing.id;
    // Data berubah, maka hasil deteksi lama untuk record ini tidak lagi berlaku.
    db.detection_results = db.detection_results.filter((row) => row.record_id !== recordId);
  } else {
    recordId = newUuid();
    db.performance_records.push({
      id: recordId,
      campaign_id: campaign.id,
      record_date: cleaned.date,
      cost: cleaned.cost,
      impressions: cleaned.impressions,
      clicks: cleaned.clicks,
      conversions: cleaned.conversions,
      input_by: staff.id,
      created_at: now,
      updated_at: now,
    });
  }
  saveDb(db);
  const stored = db.performance_records.find((row) => row.id === recordId) as StoredPerformance;
  const record = serializePerformance(db, stored, campaign.name);
  return {
    message: overwritten
      ? `Data performa tanggal ${cleaned.date} berhasil ditimpa.`
      : `Data performa tanggal ${cleaned.date} berhasil disimpan.`,
    overwritten,
    record,
  };
}

/* ---------- CSV impor ---------- */

/** Parser CSV ringan yang mendukung kutip ganda, koma di dalam kutip, dan baris baru. */
export function parseCsvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  let index = 0;
  while (index < text.length) {
    const char = text[index];
    if (inQuotes) {
      if (char === '"') {
        if (text[index + 1] === '"') {
          field += '"';
          index += 2;
          continue;
        }
        inQuotes = false;
        index += 1;
        continue;
      }
      field += char;
      index += 1;
      continue;
    }
    if (char === '"' && field === '') {
      inQuotes = true;
      index += 1;
      continue;
    }
    if (char === ',') {
      row.push(field);
      field = '';
      index += 1;
      continue;
    }
    if (char === '\r' || char === '\n') {
      if (char === '\r' && text[index + 1] === '\n') index += 1;
      row.push(field);
      field = '';
      rows.push(row);
      row = [];
      index += 1;
      continue;
    }
    field += char;
    index += 1;
  }
  if (field !== '' || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

export function decodeCsvBytes(content: Uint8Array): string {
  if (!content || content.length === 0) {
    throw new ApiError(422, 'empty_csv', 'File CSV kosong. Unggah file yang berisi data performa.');
  }
  if (content.length > MAX_CSV_BYTES) {
    throw new ApiError(413, 'file_too_large', 'Ukuran file melebihi batas 2 MB.');
  }
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(content);
    return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  } catch {
    throw new ApiError(
      422,
      'invalid_encoding',
      'File harus berupa CSV teks dengan encoding UTF-8.',
    );
  }
}

export interface RawCsvRow {
  rowNumber: number;
  values: Record<(typeof REQUIRED_COLUMNS)[number], string>;
}

export function parseCsvTable(text: string): RawCsvRow[] {
  const allRows = parseCsvRows(text);
  if (allRows.length === 0) {
    throw new ApiError(422, 'empty_csv', 'File CSV kosong. Unggah file yang berisi data performa.');
  }
  const header = allRows[0].map((cell) => cell.trim().toLowerCase());
  if (new Set(header).size !== header.length) {
    throw new ApiError(422, 'invalid_csv_header', 'Header CSV mengandung nama kolom ganda.');
  }
  const missing = REQUIRED_COLUMNS.filter((column) => !header.includes(column));
  if (missing.length > 0) {
    throw new ApiError(
      422,
      'invalid_csv_header',
      'Kolom CSV tidak lengkap. Kolom wajib: campaign_id, date, cost, impressions, clicks, conversions.',
      Object.fromEntries(missing.map((column) => [`csv.${column}`, 'Kolom wajib tidak ditemukan.'])),
    );
  }
  const indexOf = Object.fromEntries(
    REQUIRED_COLUMNS.map((column) => [column, header.indexOf(column)]),
  ) as Record<(typeof REQUIRED_COLUMNS)[number], number>;
  const dataRows: RawCsvRow[] = [];
  for (let rowIndex = 1; rowIndex < allRows.length; rowIndex += 1) {
    const raw = allRows[rowIndex];
    if (!raw || raw.every((cell) => cell.trim() === '')) continue;
    const values = Object.fromEntries(
      REQUIRED_COLUMNS.map((column) => {
        const position = indexOf[column];
        return [column, position < raw.length ? raw[position].trim() : ''];
      }),
    ) as RawCsvRow['values'];
    dataRows.push({ rowNumber: rowIndex + 1, values });
  }
  if (dataRows.length === 0) {
    throw new ApiError(422, 'empty_csv', 'File CSV tidak memiliki baris data.');
  }
  if (dataRows.length > MAX_CSV_ROWS) {
    throw new ApiError(
      413,
      'too_many_rows',
      `Jumlah baris data melebihi batas ${MAX_CSV_ROWS} baris per unggahan.`,
    );
  }
  return dataRows;
}

function parseCsvNumeric(
  text: string,
  label: string,
  integer = false,
): { value: number | null; error: string | null } {
  if (text === '') return { value: null, error: `${label} wajib diisi.` };
  if (text.includes(',') && text.includes('.')) {
    return { value: null, error: `${label} harus berupa angka tanpa pemisah ribuan.` };
  }
  const parsed = Number(text);
  if (Number.isNaN(parsed)) {
    return { value: null, error: `${label} harus berupa angka.` };
  }
  if (!Number.isFinite(parsed)) {
    return { value: null, error: `${label} harus berupa angka yang valid.` };
  }
  let value = parsed;
  if (integer) {
    if (value !== Math.trunc(value)) {
      return { value: null, error: `${label} harus berupa bilangan bulat.` };
    }
    value = Math.trunc(value);
  }
  if (value < 0) return { value: null, error: `${label} tidak boleh negatif.` };
  return { value, error: null };
}

function validateCsvRows(
  db: LocalDatabase,
  rawRows: RawCsvRow[],
  overwrite: boolean,
): { summary: CsvSummary; rows: CsvPreviewRow[] } {
  const campaignMap = new Map(db.campaigns.map((item) => [item.id, item.name]));
  const parsedRows: CsvPreviewRow[] = [];
  const seenInFile = new Map<string, number>();

  for (const { rowNumber, values } of rawRows) {
    const errors: string[] = [];
    const campaignId = values.campaign_id;
    const campaignName = campaignMap.get(campaignId) ?? null;
    if (!campaignId) {
      errors.push('campaign_id wajib diisi.');
    } else if (campaignName === null) {
      errors.push('Kampanye dengan campaign_id tersebut tidak ditemukan.');
    }

    const dateText = values.date;
    let parsedDate: string | null = null;
    if (!dateText) {
      errors.push('Tanggal wajib diisi.');
    } else if (!/^\d{4}-\d{2}-\d{2}$/.test(dateText)) {
      errors.push('Tanggal harus menggunakan format YYYY-MM-DD.');
    } else if (!isValidISODate(dateText)) {
      errors.push('Tanggal tidak valid (periksa bulan dan hari).');
    } else {
      parsedDate = dateText;
    }

    const costResult = parseCsvNumeric(values.cost, 'Biaya');
    if (costResult.error) errors.push(costResult.error);
    const impressionsResult = parseCsvNumeric(values.impressions, 'Impressi', true);
    if (impressionsResult.error) errors.push(impressionsResult.error);
    const clicksResult = parseCsvNumeric(values.clicks, 'Klik', true);
    if (clicksResult.error) errors.push(clicksResult.error);
    const conversionsResult = parseCsvNumeric(values.conversions, 'Konversi', true);
    if (conversionsResult.error) errors.push(conversionsResult.error);

    if (
      clicksResult.value !== null &&
      impressionsResult.value !== null &&
      clicksResult.value > impressionsResult.value
    ) {
      errors.push('Jumlah klik tidak boleh melebihi impresi.');
    }

    const duplicateKey = `${campaignId}\u0000${dateText}`;
    if (campaignId && parsedDate !== null) {
      if (seenInFile.has(duplicateKey)) {
        errors.push(
          `Duplikat di dalam file (sudah muncul pada baris ${seenInFile.get(duplicateKey)}).`,
        );
      } else {
        seenInFile.set(duplicateKey, rowNumber);
      }
    }

    let existingId: string | null = null;
    if (campaignName !== null && parsedDate !== null) {
      const existing = db.performance_records.find(
        (row) => row.campaign_id === campaignId && row.record_date === parsedDate,
      );
      if (existing) {
        existingId = existing.id;
        if (!overwrite) {
          errors.push(
            `Data untuk kampanye ini pada tanggal ${parsedDate} sudah ada. Aktifkan opsi timpa untuk mengganti.`,
          );
        }
      }
    }

    const valid = errors.length === 0;
    parsedRows.push({
      row_number: rowNumber,
      campaign_id: campaignId || null,
      campaign_name: campaignName,
      date: parsedDate ?? (dateText || null),
      cost: costResult.value,
      impressions: impressionsResult.value,
      clicks: clicksResult.value,
      conversions: conversionsResult.value,
      valid,
      errors,
      will_overwrite: Boolean(existingId !== null && overwrite && valid),
    });
  }

  const validRows = parsedRows.filter((row) => row.valid).length;
  const summary: CsvSummary = {
    total_rows: parsedRows.length,
    valid_rows: validRows,
    invalid_rows: parsedRows.length - validRows,
    will_overwrite: parsedRows.filter((row) => row.will_overwrite).length,
    overwrite_enabled: overwrite,
  };
  return { summary, rows: parsedRows };
}

async function processUpload(
  db: LocalDatabase,
  file: Blob,
  overwrite: boolean,
): Promise<{ summary: CsvSummary; rows: CsvPreviewRow[] }> {
  const buffer = await file.arrayBuffer();
  const text = decodeCsvBytes(new Uint8Array(buffer));
  const rawRows = parseCsvTable(text);
  return validateCsvRows(db, rawRows, overwrite);
}

export async function previewCsv(file: Blob, overwrite: boolean): Promise<CsvPreviewResponse> {
  const db = loadDb();
  const user = await requireUser(db);
  requireStaff(user);
  const { summary, rows } = await processUpload(db, file, overwrite);
  return {
    message: `${summary.valid_rows} baris valid dan ${summary.invalid_rows} baris tidak valid ditemukan.`,
    summary,
    rows,
  };
}

export async function commitCsv(file: Blob, overwrite: boolean): Promise<CsvCommitResponse> {
  const db = loadDb();
  const user = await requireUser(db);
  const staff = requireStaff(user);
  const { summary, rows } = await processUpload(db, file, overwrite);
  if (summary.valid_rows === 0) {
    throw new ApiError(
      422,
      'no_valid_rows',
      'Tidak ada baris valid yang dapat disimpan. Perbaiki CSV atau aktifkan opsi timpa lalu unggah ulang.',
    );
  }
  let inserted = 0;
  let overwritten = 0;
  const now = utcNow();
  for (const row of rows) {
    if (!row.valid) continue;
    const campaignId = row.campaign_id as string;
    const date = row.date as string;
    const existing = db.performance_records.find(
      (item) => item.campaign_id === campaignId && item.record_date === date,
    );
    if (existing) {
      if (!overwrite) continue;
      existing.cost = row.cost as number;
      existing.impressions = row.impressions as number;
      existing.clicks = row.clicks as number;
      existing.conversions = row.conversions as number;
      existing.input_by = staff.id;
      existing.updated_at = now;
      db.detection_results = db.detection_results.filter(
        (item) => item.record_id !== existing.id,
      );
      overwritten += 1;
    } else {
      db.performance_records.push({
        id: newUuid(),
        campaign_id: campaignId,
        record_date: date,
        cost: row.cost as number,
        impressions: row.impressions as number,
        clicks: row.clicks as number,
        conversions: row.conversions as number,
        input_by: staff.id,
        created_at: now,
        updated_at: now,
      });
      inserted += 1;
    }
  }
  saveDb(db);
  const invalidRows = rows
    .filter((row) => !row.valid)
    .map((row) => ({
      row_number: row.row_number,
      campaign_id: row.campaign_id,
      campaign_name: row.campaign_name,
      date: row.date,
      errors: row.errors,
    }));
  return {
    message: `${inserted + overwritten} baris valid berhasil disimpan (${inserted} baru, ${overwritten} ditimpa); ${invalidRows.length} baris tidak valid dilewati.`,
    summary: {
      ...summary,
      inserted,
      overwritten,
      saved: inserted + overwritten,
      skipped_invalid: invalidRows.length,
    },
    invalid_rows: invalidRows,
  };
}

/* ---------- Contoh CSV ---------- */

function csvEscape(value: unknown): string {
  const text = String(value ?? '');
  if (/[",\r\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

function toCsvLine(cells: unknown[]): string {
  return cells.map(csvEscape).join(',');
}

export async function buildSampleCsv(campaignId: string): Promise<{
  filename: string;
  content: string;
  mediaType: string;
}> {
  const db = loadDb();
  const user = await requireUser(db);
  requireStaff(user);
  if (!campaignId) {
    throw new ApiError(422, 'validation_error', 'Data yang dikirim tidak valid. Periksa kembali isian Anda.', {
      campaign_id: 'Kolom ini wajib diisi.',
    });
  }
  const campaign = campaignOr404(db, campaignId);
  const existingDates = new Set(
    db.performance_records
      .filter((row) => row.campaign_id === campaignId)
      .map((row) => row.record_date),
  );
  const sorted = db.performance_records
    .filter((row) => row.campaign_id === campaignId)
    .sort((a, b) => (a.record_date < b.record_date ? -1 : a.record_date > b.record_date ? 1 : 0));
  const last = sorted.at(-1);
  let base: { cost: number; impressions: number; clicks: number; conversions: number };
  let anchor: string;
  if (last) {
    base = {
      cost: last.cost,
      impressions: last.impressions,
      clicks: last.clicks,
      conversions: last.conversions,
    };
    anchor = last.record_date;
  } else {
    base = { ...(CHANNEL_SAMPLE_BASE[campaign.channel] ?? CHANNEL_SAMPLE_BASE.Lainnya) };
    anchor = campaign.end_date;
  }

  let cursor = addDaysISO(anchor, 1);
  const validDates: string[] = [];
  let guard = 0;
  while (validDates.length < 4 && guard < 120) {
    if (!existingDates.has(cursor)) validDates.push(cursor);
    cursor = addDaysISO(cursor, 1);
    guard += 1;
  }
  const multipliers = [1.0, 1.02, 0.99, 1.01];
  const outputRows: unknown[][] = [];
  validDates.forEach((day, index) => {
    const mult = multipliers[index];
    const cost = Math.round((base.cost * mult) / 1000) * 1000;
    const impressions = Math.max(1, Math.round(base.impressions * mult));
    const clicks = Math.min(impressions, Math.max(1, Math.round(base.clicks * mult)));
    const conversions = Math.max(0, Math.round(base.conversions * mult));
    outputRows.push([campaignId, day, cost, impressions, clicks, conversions]);
  });
  const invalidDay1 = cursor;
  cursor = addDaysISO(cursor, 1);
  const invalidDay2 = cursor;
  outputRows.push([
    campaignId,
    invalidDay1,
    Math.trunc(base.cost),
    Math.trunc(base.impressions),
    Math.trunc(base.impressions) + 1500,
    Math.trunc(base.conversions),
  ]);
  outputRows.push([
    campaignId,
    invalidDay2,
    -250000,
    Math.trunc(base.impressions),
    Math.trunc(base.clicks),
    Math.trunc(base.conversions),
  ]);

  const lines = [toCsvLine([...REQUIRED_COLUMNS]), ...outputRows.map(toCsvLine)];
  return {
    filename: `contoh-performa-${campaignId.slice(0, 8)}.csv`,
    content: `\ufeff${lines.join('\n')}\n`,
    mediaType: 'text/csv; charset=utf-8',
  };
}
