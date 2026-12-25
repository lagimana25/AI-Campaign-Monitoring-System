/** Helper validasi lokal dengan format galat per field seperti validasi Pydantic API lama. */
import { ApiError } from './errors.ts';

export const VALIDATION_MESSAGE = 'Data yang dikirim tidak valid. Periksa kembali isian Anda.';

export function validationFail(fields: Record<string, string>): never {
  throw new ApiError(422, 'validation_error', VALIDATION_MESSAGE, fields);
}

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export const messages = {
  missing: 'Kolom ini wajib diisi.',
  notNumber: 'Nilai harus berupa angka.',
  greaterThanEqual: (limit: number) => `Nilai tidak boleh kurang dari ${limit}.`,
  greaterThan: (limit: number) => `Nilai harus lebih dari ${limit}.`,
  lessThanEqual: (limit: number) => `Nilai tidak boleh lebih dari ${limit}.`,
  tooShort: (limit: number) => `Teks minimal ${limit} karakter.`,
  tooLong: (limit: number) => `Teks maksimal ${limit} karakter.`,
  tooFewItems: (limit: number) => `Minimal pilih ${limit} item.`,
  invalidChoice: 'Pilihan tidak valid.',
  invalidValue: 'Nilai tidak valid.',
};

/** Memeriksa string dengan batas panjang ala Pydantic. Nilai non-string dianggap tidak valid. */
export function checkString(
  fields: Record<string, string>,
  key: string,
  value: unknown,
  options: { min?: number; max?: number; strip?: boolean } = {},
): string | null {
  if (value === undefined || value === null) {
    fields[key] = messages.missing;
    return null;
  }
  if (typeof value !== 'string') {
    fields[key] = messages.invalidValue;
    return null;
  }
  const normalized = options.strip ? value.trim() : value;
  if (options.min !== undefined && normalized.length < options.min) {
    fields[key] = messages.tooShort(options.min);
    return null;
  }
  if (options.max !== undefined && normalized.length > options.max) {
    fields[key] = messages.tooLong(options.max);
    return null;
  }
  return normalized;
}

/** Memeriksa angka dengan batas ala Pydantic. String numerik dikonversi seperti koersi Pydantic. */
export function checkNumber(
  fields: Record<string, string>,
  key: string,
  value: unknown,
  options: { gt?: number; ge?: number; le?: number } = {},
): number | null {
  if (value === undefined || value === null) {
    fields[key] = messages.missing;
    return null;
  }
  if (typeof value === 'boolean') {
    fields[key] = messages.notNumber;
    return null;
  }
  let parsed: number;
  if (typeof value === 'number') {
    parsed = value;
  } else if (typeof value === 'string') {
    const text = value.trim();
    if (text === '' || text.includes(',') && text.includes('.')) {
      fields[key] = messages.notNumber;
      return null;
    }
    parsed = Number(text);
  } else {
    fields[key] = messages.notNumber;
    return null;
  }
  if (!Number.isFinite(parsed)) {
    fields[key] = messages.notNumber;
    return null;
  }
  if (options.gt !== undefined && !(parsed > options.gt)) {
    fields[key] = messages.greaterThan(options.gt);
    return null;
  }
  if (options.ge !== undefined && parsed < options.ge) {
    fields[key] = messages.greaterThanEqual(options.ge);
    return null;
  }
  if (options.le !== undefined && parsed > options.le) {
    fields[key] = messages.lessThanEqual(options.le);
    return null;
  }
  return parsed;
}

/** Bilangan bulat dengan koersi string numerik dan penolakan pecahan. */
export function checkInteger(
  fields: Record<string, string>,
  key: string,
  value: unknown,
  options: { ge?: number; le?: number } = {},
): number | null {
  if (value === undefined || value === null) {
    fields[key] = messages.missing;
    return null;
  }
  if (typeof value === 'boolean') {
    fields[key] = messages.notNumber;
    return null;
  }
  let parsed: number;
  if (typeof value === 'number') {
    parsed = value;
  } else if (typeof value === 'string') {
    const text = value.trim();
    if (text === '') {
      fields[key] = messages.notNumber;
      return null;
    }
    parsed = Number(text);
  } else {
    fields[key] = messages.notNumber;
    return null;
  }
  if (!Number.isFinite(parsed) || !Number.isInteger(parsed)) {
    fields[key] = messages.notNumber;
    return null;
  }
  if (options.ge !== undefined && parsed < options.ge) {
    fields[key] = messages.greaterThanEqual(options.ge);
    return null;
  }
  if (options.le !== undefined && parsed > options.le) {
    fields[key] = messages.lessThanEqual(options.le);
    return null;
  }
  return parsed;
}

export function checkBoolean(
  fields: Record<string, string>,
  key: string,
  value: unknown,
  fallback: boolean,
): boolean {
  if (value === undefined || value === null) return fallback;
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') {
    const lowered = value.trim().toLowerCase();
    if (lowered === 'true' || lowered === '1' || lowered === 'on' || lowered === 'yes') return true;
    if (lowered === 'false' || lowered === '0' || lowered === 'off' || lowered === 'no' || lowered === '') return false;
  }
  fields[key] = messages.invalidValue;
  return fallback;
}

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/** Validasi tanggal ISO 'YYYY-MM-DD' dan tanggal kalender yang benar-benar ada. */
export function isValidISODate(value: unknown): value is string {
  if (typeof value !== 'string' || !DATE_ONLY.test(value)) return false;
  const [year, month, day] = value.split('-').map((part) => Number(part));
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

/** Memeriksa tanggal wajib; nilai null/undefined menjadi "Kolom ini wajib diisi." */
export function checkDate(
  fields: Record<string, string>,
  key: string,
  value: unknown,
  options: { min?: string; max?: string } = {},
): string | null {
  if (value === undefined || value === null) {
    fields[key] = messages.missing;
    return null;
  }
  if (typeof value !== 'string') {
    fields[key] = 'Input harus berupa tanggal yang valid, format YYYY-MM-DD.';
    return null;
  }
  const text = value.trim();
  const match = /^(\d{4}-\d{2}-\d{2})(?:[T ].*)?$/.exec(text);
  const normalized = match ? match[1] : text;
  if (!isValidISODate(normalized)) {
    fields[key] = 'Input harus berupa tanggal yang valid, format YYYY-MM-DD.';
    return null;
  }
  if (options.min !== undefined && normalized < options.min) {
    fields[key] = `Tanggal tidak boleh sebelum ${options.min}.`;
    return null;
  }
  if (options.max !== undefined && normalized > options.max) {
    fields[key] = `Tanggal tidak boleh setelah ${options.max}.`;
    return null;
  }
  return normalized;
}

/** Pilihan enum ala Literal Pydantic. */
export function checkChoice<T extends string>(
  fields: Record<string, string>,
  key: string,
  value: unknown,
  choices: readonly T[],
): T | null {
  if (value === undefined || value === null) {
    fields[key] = messages.missing;
    return null;
  }
  if (typeof value !== 'string' || !(choices as readonly string[]).includes(value)) {
    fields[key] = messages.invalidChoice;
    return null;
  }
  return value as T;
}

export function throwIfFields(fields: Record<string, string>): void {
  if (Object.keys(fields).length > 0) validationFail(fields);
}
