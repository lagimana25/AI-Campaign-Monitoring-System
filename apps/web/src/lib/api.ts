import type {
  AnalysisPayload,
  AnalysisRunResponse,
  Campaign,
  CampaignDetail,
  CampaignPayload,
  CampaignReport,
  CsvCommitResponse,
  CsvPreviewResponse,
  DashboardResponse,
  Detection,
  DetectionListResponse,
  FollowUpStatus,
  LoginResponse,
  MetaOptions,
  ModelEvaluation,
  OverviewReport,
  PerformancePayload,
  RegisterPayload,
  User,
  UserCreatePayload,
  UserUpdatePayload,
} from './types';

const RAW_BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? '').trim();
const BASE_URL = RAW_BASE_URL.replace(/\/+$/, '');

function isValidHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

const API_CONFIG_ERROR =
  BASE_URL && !isValidHttpUrl(BASE_URL)
    ? 'Konfigurasi alamat API (VITE_API_BASE_URL) belum valid. Hubungi pengelola situs.'
    : null;

export const TOKEN_STORAGE_KEY = 'campaign-monitor-token';
const USER_STORAGE_KEY = 'campaign-monitor-user';
export const UNAUTHORIZED_EVENT = 'campaign-monitor:unauthorized';

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly fields: Record<string, string>;

  constructor(status: number, code: string, message: string, fields: Record<string, string> = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError;
}

export function errorMessage(error: unknown, fallback = 'Terjadi kesalahan. Silakan coba lagi.'): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}

/* ---------- Penyimpanan sesi ---------- */

export function getStoredToken(): string | null {
  try {
    return window.localStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function getStoredUser(): User | null {
  try {
    const raw = window.localStorage.getItem(USER_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as User;
    return parsed && parsed.id && parsed.role ? parsed : null;
  } catch {
    return null;
  }
}

export function storeAuth(token: string, user: User): void {
  try {
    window.localStorage.setItem(TOKEN_STORAGE_KEY, token);
    window.localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(user));
  } catch {
    // Penyimpanan lokal tidak tersedia; sesi tetap berjalan di memori.
  }
}

export function storeUser(user: User): void {
  try {
    window.localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(user));
  } catch {
    // abaikan
  }
}

export function clearStoredAuth(): void {
  try {
    window.localStorage.removeItem(TOKEN_STORAGE_KEY);
    window.localStorage.removeItem(USER_STORAGE_KEY);
  } catch {
    // abaikan
  }
}

/* ---------- Request inti ---------- */

interface RequestOptions {
  method?: string;
  body?: unknown;
  formData?: FormData;
  auth?: boolean;
  signal?: AbortSignal;
}

async function parseErrorResponse(response: Response): Promise<ApiError> {
  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }
  const detail = (payload as { detail?: unknown } | null)?.detail;
  if (detail && typeof detail === 'object') {
    const record = detail as { code?: unknown; message?: unknown; fields?: unknown };
    if (typeof record.message === 'string') {
      return new ApiError(
        response.status,
        typeof record.code === 'string' ? record.code : 'error',
        record.message,
        record.fields && typeof record.fields === 'object' ? (record.fields as Record<string, string>) : {},
      );
    }
  }
  if (typeof detail === 'string') {
    return new ApiError(response.status, 'error', detail);
  }
  if (response.status >= 500) {
    return new ApiError(response.status, 'server_error', 'Terjadi kesalahan pada server. Silakan coba lagi beberapa saat.');
  }
  return new ApiError(response.status, 'error', `Permintaan gagal (kode ${response.status}).`);
}

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  if (API_CONFIG_ERROR) {
    throw new ApiError(0, 'invalid_api_base_url', API_CONFIG_ERROR);
  }
  const { method = 'GET', body, formData, auth = true, signal } = options;
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (auth) {
    const token = getStoredToken();
    if (token) headers.Authorization = `Bearer ${token}`;
  }
  let payload: BodyInit | undefined;
  if (formData) {
    payload = formData;
  } else if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }

  let response: Response;
  try {
    response = await fetch(`${BASE_URL}${path}`, { method, headers, body: payload, signal });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    throw new ApiError(0, 'network_error', 'Tidak dapat terhubung ke server API. Pastikan layanan backend berjalan, lalu coba lagi.');
  }

  if (!response.ok) {
    const apiError = await parseErrorResponse(response);
    if (response.status === 401 && auth) {
      window.dispatchEvent(new Event(UNAUTHORIZED_EVENT));
    }
    throw apiError;
  }

  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

export function buildQuery(params: Record<string, string | number | boolean | null | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === null || value === undefined || value === '') continue;
    search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : '';
}

export async function downloadFile(path: string, fallbackName: string): Promise<string> {
  if (API_CONFIG_ERROR) {
    throw new ApiError(0, 'invalid_api_base_url', API_CONFIG_ERROR);
  }
  const headers: Record<string, string> = {};
  const token = getStoredToken();
  if (token) headers.Authorization = `Bearer ${token}`;

  let response: Response;
  try {
    response = await fetch(`${BASE_URL}${path}`, { headers });
  } catch {
    throw new ApiError(0, 'network_error', 'Tidak dapat terhubung ke server API untuk mengunduh berkas.');
  }
  if (!response.ok) {
    const apiError = await parseErrorResponse(response);
    if (response.status === 401) window.dispatchEvent(new Event(UNAUTHORIZED_EVENT));
    throw apiError;
  }

  const disposition = response.headers.get('Content-Disposition') ?? '';
  const match = /filename="?([^";]+)"?/i.exec(disposition);
  const filename = match && match[1] ? match[1] : fallbackName;
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
  return filename;
}

/* ---------- Kontrak endpoint ---------- */

export type ReportParams = {
  from?: string;
  to?: string;
  channel?: string;
  client?: string;
};

export const api = {
  login: (email: string, password: string) =>
    apiRequest<LoginResponse>('/api/auth/login', { method: 'POST', body: { email, password }, auth: false }),
  register: (payload: RegisterPayload) =>
    apiRequest<LoginResponse>('/api/auth/register', { method: 'POST', body: payload, auth: false }),
  me: () => apiRequest<{ user: User }>('/api/auth/me'),
  logout: () => apiRequest<{ message: string }>('/api/auth/logout', { method: 'POST' }),

  dashboard: (params: { from?: string; to?: string; channel?: string }) =>
    apiRequest<DashboardResponse>(`/api/dashboard${buildQuery(params)}`),
  detections: (params: {
    campaign_id?: string;
    severity?: string;
    follow_up_status?: string;
    date_from?: string;
    date_to?: string;
    only_anomalies?: boolean;
    limit?: number;
  }) => apiRequest<DetectionListResponse>(`/api/detections${buildQuery(params)}`),

  campaigns: (params: { search?: string; channel?: string; status?: string }) =>
    apiRequest<{ campaigns: Campaign[]; total: number }>(`/api/campaigns${buildQuery(params)}`),
  campaign: (id: string) => apiRequest<CampaignDetail>(`/api/campaigns/${encodeURIComponent(id)}`),
  createCampaign: (payload: CampaignPayload) =>
    apiRequest<{ message: string; campaign: Campaign }>('/api/campaigns', { method: 'POST', body: payload }),
  updateCampaign: (id: string, payload: Partial<CampaignPayload>) =>
    apiRequest<{ message: string; campaign: Campaign }>(`/api/campaigns/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: payload,
    }),
  deleteCampaign: (id: string) =>
    apiRequest<{ message: string; deleted_id: string }>(`/api/campaigns/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  metaOptions: () => apiRequest<MetaOptions>('/api/meta/options'),
  modelEvaluation: () => apiRequest<ModelEvaluation>('/api/meta/model-evaluation'),

  createPerformance: (payload: PerformancePayload) =>
    apiRequest<{ message: string; overwritten: boolean; record: Record<string, unknown> }>('/api/performance', {
      method: 'POST',
      body: payload,
    }),
  previewCsv: (file: File, overwrite: boolean) => {
    const formData = new FormData();
    formData.append('file', file);
    formData.append('overwrite', String(overwrite));
    return apiRequest<CsvPreviewResponse>('/api/performance/import/preview', { method: 'POST', formData });
  },
  commitCsv: (file: File, overwrite: boolean) => {
    const formData = new FormData();
    formData.append('file', file);
    formData.append('overwrite', String(overwrite));
    return apiRequest<CsvCommitResponse>('/api/performance/import/commit', { method: 'POST', formData });
  },

  runAnalysis: (payload: AnalysisPayload) =>
    apiRequest<AnalysisRunResponse>('/api/analysis/run', { method: 'POST', body: payload }),

  updateFollowUp: (detectionId: string, payload: { follow_up_status: FollowUpStatus; follow_up_note: string | null }) =>
    apiRequest<{ message: string; detection: Detection }>(`/api/detections/${encodeURIComponent(detectionId)}/follow-up`, {
      method: 'PATCH',
      body: payload,
    }),

  overviewReport: (params: ReportParams) => apiRequest<OverviewReport>(`/api/reports/overview${buildQuery(params)}`),
  campaignReport: (campaignId: string, params: { from?: string; to?: string }) =>
    apiRequest<CampaignReport>(`/api/reports/campaign/${encodeURIComponent(campaignId)}${buildQuery(params)}`),

  users: () => apiRequest<{ users: User[] }>('/api/users'),
  createUser: (payload: UserCreatePayload) =>
    apiRequest<{ message: string; user: User }>('/api/users', { method: 'POST', body: payload }),
  updateUser: (userId: string, payload: UserUpdatePayload) =>
    apiRequest<{ message: string; user: User }>(`/api/users/${encodeURIComponent(userId)}`, {
      method: 'PATCH',
      body: payload,
    }),

  downloadSampleCsv: (campaignId: string) =>
    downloadFile(`/api/performance/sample-csv${buildQuery({ campaign_id: campaignId })}`, 'contoh-performa.csv'),
  exportOverviewReport: (params: ReportParams) =>
    downloadFile(`/api/reports/overview/export${buildQuery(params)}`, 'laporan-keseluruhan.csv'),
  exportCampaignReport: (campaignId: string, params: { from?: string; to?: string }) =>
    downloadFile(`/api/reports/campaign/${encodeURIComponent(campaignId)}/export${buildQuery(params)}`, 'laporan-kampanye.csv'),
};
