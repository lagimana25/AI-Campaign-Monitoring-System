/** Utilitas pengujian lokal (Node test runner): penyimpanan palsu, login, dan asersi error. */
import assert from 'node:assert/strict';
import { api, clearStoredAuth, isApiError, storeAuth, type ApiError } from '../src/lib/api.ts';
import type { LoginResponse, User } from '../src/lib/types.ts';

export class MemoryStorage implements Storage {
  private readonly data = new Map<string, string>();

  get length(): number {
    return this.data.size;
  }

  clear(): void {
    this.data.clear();
  }

  getItem(key: string): string | null {
    return this.data.has(key) ? (this.data.get(key) as string) : null;
  }

  key(index: number): string | null {
    return [...this.data.keys()][index] ?? null;
  }

  removeItem(key: string): void {
    this.data.delete(key);
  }

  setItem(key: string, value: string): void {
    this.data.set(key, String(value));
  }
}

export interface TestStorage extends MemoryStorage {
  failWrites: boolean;
}

export const ACCOUNTS = {
  admin: { email: 'admin@monitor.local', password: 'Admin123!' },
  admin2: { email: 'bagas@monitor.local', password: 'Admin123!' },
  staff: { email: 'staff@monitor.local', password: 'Staff123!' },
  staff2: { email: 'dimas@monitor.local', password: 'Staff123!' },
} as const;

export function installStorage(): TestStorage {
  const storage = new MemoryStorage() as TestStorage;
  storage.failWrites = false;
  const originalSetItem = storage.setItem.bind(storage);
  storage.setItem = (key: string, value: string) => {
    if (storage.failWrites) {
      const error = new Error('QuotaExceededError: storage penuh');
      error.name = 'QuotaExceededError';
      throw error;
    }
    originalSetItem(key, value);
  };
  Object.defineProperty(globalThis, 'localStorage', {
    value: storage,
    configurable: true,
    writable: true,
  });
  return storage;
}

export function resetTestState(): TestStorage {
  clearStoredAuth();
  return installStorage();
}

export async function loginSession(
  account: keyof typeof ACCOUNTS = 'admin',
): Promise<LoginResponse> {
  const credentials = ACCOUNTS[account];
  const session = await api.login(credentials.email, credentials.password);
  storeAuth(session.access_token, session.user);
  return session;
}

export async function loginAs(account: keyof typeof ACCOUNTS = 'admin'): Promise<User> {
  const session = await loginSession(account);
  return session.user;
}

export async function expectApiError(
  promise: Promise<unknown>,
  status: number,
  code: string,
): Promise<ApiError> {
  try {
    await promise;
  } catch (error) {
    assert.ok(isApiError(error), `Diharapkan ApiError, didapat: ${String(error)}`);
    assert.equal(error.status, status, `Status tidak sesuai: ${error.message}`);
    assert.equal(error.code, code, `Kode error tidak sesuai: ${error.message}`);
    return error;
  }
  assert.fail(`Diharapkan error ${status} ${code}, tetapi promise berhasil.`);
  throw new Error('unreachable');
}

export function makeFile(content: string | Uint8Array, name = 'data.csv', type = 'text/csv'): File {
  return new File([content], name, { type });
}

export function csvHeader(): string {
  return 'campaign_id,date,cost,impressions,clicks,conversions';
}

/** Tambah hari pada tanggal ISO YYYY-MM-DD (UTC). */
export function shiftDate(iso: string, days: number): string {
  const [year, month, day] = iso.split('-').map((part) => Number(part));
  const date = new Date(Date.UTC(year, month - 1, day + days));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`;
}

export interface SeriesOverrides {
  cost?: number;
  impressions?: number;
  clicks?: number;
  conversions?: number;
}

export function seriesValues(index: number): Required<SeriesOverrides> {
  const wave = 1 + ((index % 4) * 0.04 - 0.06);
  return {
    cost: Math.round(5_000_000 * wave * 100) / 100,
    impressions: Math.floor(40_000 * wave),
    clicks: Math.floor(900 * wave),
    conversions: Math.max(1, Math.round(30 * wave)),
  };
}

export const STRONG_ANOMALY: SeriesOverrides = { cost: 34_000_000, conversions: 2 };

export interface AddedSeriesRecord {
  id: string;
  date: string;
  cost: number;
  impressions: number;
  clicks: number;
  conversions: number;
}

/** Membuat deret data performa harian untuk pengujian analisis/laporan. */
export async function addSeries(
  campaignId: string,
  options: {
    days?: number;
    start?: string;
    anomalies?: Record<number, SeriesOverrides>;
  } = {},
): Promise<AddedSeriesRecord[]> {
  const { days = 30, start = '2026-01-01', anomalies = {} } = options;
  const records: AddedSeriesRecord[] = [];
  for (let index = 0; index < days; index += 1) {
    const values = { ...seriesValues(index), ...(anomalies[index] ?? {}) };
    const response = await api.createPerformance({
      campaign_id: campaignId,
      date: shiftDate(start, index),
      cost: values.cost,
      impressions: values.impressions,
      clicks: values.clicks,
      conversions: values.conversions,
      overwrite: false,
    });
    const record = response.record as unknown as AddedSeriesRecord;
    records.push(record);
  }
  return records;
}

export interface CapturedDownload {
  filename: string;
  mediaType: string;
  blob: Blob;
  content?: string;
}

/** Memasang DOM tiruan agar unduhan sisi browser dapat diuji di Node. */
export function installDownloadStub(): CapturedDownload[] {
  const downloads: CapturedDownload[] = [];
  const blobs = new Map<string, CapturedDownload>();
  let counter = 0;
  const doc = {
    createElement(tag: string) {
      assert.equal(tag, 'a');
      return {
        href: '',
        download: '',
        style: {} as Record<string, string>,
        click() {
          const entry = blobs.get(this.href);
          if (entry) downloads.push({ ...entry, filename: this.download });
        },
        remove() {
          // abaikan
        },
      };
    },
    body: {
      appendChild() {
        // abaikan
      },
    },
  };
  Object.defineProperty(globalThis, 'document', { value: doc, configurable: true, writable: true });
  const urlApi = URL as unknown as {
    createObjectURL?: (blob: Blob) => string;
    revokeObjectURL?: (url: string) => void;
  };
  urlApi.createObjectURL = (blob: Blob) => {
    counter += 1;
    const href = `blob:test-${counter}`;
    blobs.set(href, { filename: '', mediaType: blob.type, blob });
    return href;
  };
  urlApi.revokeObjectURL = () => {};
  return downloads;
}

export function lastDownload(downloads: CapturedDownload[]): CapturedDownload {
  assert.ok(downloads.length > 0, 'Tidak ada unduhan yang tertangkap.');
  return downloads[downloads.length - 1];
}

export async function createTestCampaign(overrides: Record<string, unknown> = {}) {
  const payload = {
    name: `Kampanye Uji ${Math.random().toString(36).slice(2, 10)}`,
    client_name: 'Klien Uji',
    channel: 'Google Ads',
    start_date: '2026-01-01',
    end_date: '2026-03-31',
    total_budget: 500_000_000,
    status: 'active',
    ...overrides,
  };
  const response = await api.createCampaign(payload as never);
  return response.campaign;
}

