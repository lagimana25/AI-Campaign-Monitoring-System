/**
 * Kontrak API aplikasi — kini 100% berjalan lokal di browser (LocalStorage + Web Worker).
 *
 * Seluruh 26 method pada kontrak lama dipertahankan namanya, parameter, dan bentuk
 * responsnya. Tidak ada permintaan jaringan ke backend; logika domain, validasi,
 * laporan, CSV, dan Isolation Forest dijalankan di modul `./local/*`.
 */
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

import * as authService from './local/auth.ts';
import * as usersService from './local/users.ts';
import * as campaignsService from './local/campaigns.ts';
import * as performanceService from './local/performance.ts';
import * as detectionsService from './local/detections.ts';
import * as dashboardService from './local/dashboard.ts';
import * as reportsService from './local/reports.ts';
import * as metaService from './local/meta.ts';
import * as analysisService from './local/analysis.ts';
import * as backupService from './local/backup.ts';
import { triggerDownload } from './local/files.ts';
import { ApiError, errorMessage, isApiError } from './local/errors.ts';
import {
  TOKEN_STORAGE_KEY,
  UNAUTHORIZED_EVENT,
  clearStoredAuth,
  getStoredToken,
  getStoredUser,
  storeAuth,
  storeUser,
} from './local/session.ts';

export {
  ApiError,
  errorMessage,
  isApiError,
  TOKEN_STORAGE_KEY,
  UNAUTHORIZED_EVENT,
  clearStoredAuth,
  getStoredToken,
  getStoredUser,
  storeAuth,
  storeUser,
};
export type { BackupCounts, RestoreResult } from './local/backup.ts';

export type ReportParams = {
  from?: string;
  to?: string;
  channel?: string;
  client?: string;
};

function notifyUnauthorized(): void {
  try {
    if (typeof window !== 'undefined' && typeof Event !== 'undefined') {
      window.dispatchEvent(new Event(UNAUTHORIZED_EVENT));
    }
  } catch {
    // abaikan kegagalan event pada lingkungan non-browser
  }
}

/** Semua pemanggilan terautentikasi: error 401 memicu event sesi kedaluwarsa. */
async function guarded<T>(promise: Promise<T>): Promise<T> {
  try {
    return await promise;
  } catch (error) {
    if (isApiError(error) && error.status === 401) notifyUnauthorized();
    throw error;
  }
}

async function downloadContent(
  contentPromise: Promise<{ filename: string; content: string; mediaType: string }>,
): Promise<string> {
  let file: { filename: string; content: string; mediaType: string };
  try {
    file = await contentPromise;
  } catch (error) {
    if (isApiError(error) && error.status === 401) notifyUnauthorized();
    throw error;
  }
  return triggerDownload(file.filename, file.content, file.mediaType);
}

export const api = {
  login: (email: string, password: string): Promise<LoginResponse> =>
    authService.login(email, password),
  register: (payload: RegisterPayload): Promise<LoginResponse> =>
    authService.register(payload),
  me: () => guarded(authService.me()),
  logout: () => guarded(authService.logout()),

  dashboard: (params: { from?: string; to?: string; channel?: string }) =>
    guarded(dashboardService.getDashboard(params)),
  detections: (params: {
    campaign_id?: string;
    severity?: string;
    follow_up_status?: string;
    date_from?: string;
    date_to?: string;
    only_anomalies?: boolean;
    limit?: number;
  }): Promise<DetectionListResponse> => guarded(detectionsService.listDetections(params)),

  campaigns: (params: { search?: string; channel?: string; status?: string }) =>
    guarded(campaignsService.listCampaigns(params)),
  campaign: (id: string): Promise<CampaignDetail> =>
    guarded(campaignsService.getCampaign(id)),
  createCampaign: (payload: CampaignPayload): Promise<{ message: string; campaign: Campaign }> =>
    guarded(campaignsService.createCampaign(payload)),
  updateCampaign: (
    id: string,
    payload: Partial<CampaignPayload>,
  ): Promise<{ message: string; campaign: Campaign }> =>
    guarded(campaignsService.updateCampaign(id, payload)),
  deleteCampaign: (
    id: string,
  ): Promise<{
    message: string;
    deleted_id: string;
    deleted_performance_rows: number;
    deleted_detection_rows: number;
  }> => guarded(campaignsService.deleteCampaign(id)),

  metaOptions: (): Promise<MetaOptions> => guarded(metaService.getOptions()),
  modelEvaluation: (): Promise<ModelEvaluation> => guarded(metaService.modelEvaluation()),

  createPerformance: (
    payload: PerformancePayload,
  ): Promise<{ message: string; overwritten: boolean; record: Record<string, unknown> }> =>
    guarded(
      performanceService.createPerformance(payload) as unknown as Promise<{
        message: string;
        overwritten: boolean;
        record: Record<string, unknown>;
      }>,
    ),
  previewCsv: (file: File, overwrite: boolean): Promise<CsvPreviewResponse> =>
    guarded(performanceService.previewCsv(file, overwrite)),
  commitCsv: (file: File, overwrite: boolean): Promise<CsvCommitResponse> =>
    guarded(performanceService.commitCsv(file, overwrite)),

  runAnalysis: (payload: AnalysisPayload): Promise<AnalysisRunResponse> =>
    guarded(analysisService.runAnalysis(payload)),

  updateFollowUp: (
    detectionId: string,
    payload: { follow_up_status: FollowUpStatus; follow_up_note: string | null },
  ): Promise<{ message: string; detection: Detection }> =>
    guarded(detectionsService.updateFollowUp(detectionId, payload)),

  overviewReport: (params: ReportParams): Promise<OverviewReport> =>
    guarded(reportsService.overviewReport(params)),
  campaignReport: (
    campaignId: string,
    params: { from?: string; to?: string },
  ): Promise<CampaignReport> => guarded(reportsService.campaignReport(campaignId, params)),

  users: (): Promise<{ users: User[] }> => guarded(usersService.listUsers()),
  createUser: (payload: UserCreatePayload): Promise<{ message: string; user: User }> =>
    guarded(usersService.createUser(payload)),
  updateUser: (
    userId: string,
    payload: UserUpdatePayload,
  ): Promise<{ message: string; user: User }> => guarded(usersService.updateUser(userId, payload)),

  downloadSampleCsv: (campaignId: string): Promise<string> =>
    downloadContent(guarded(performanceService.buildSampleCsv(campaignId))),
  exportOverviewReport: (params: ReportParams): Promise<string> =>
    downloadContent(guarded(reportsService.exportOverviewReport(params))),
  exportCampaignReport: (
    campaignId: string,
    params: { from?: string; to?: string },
  ): Promise<string> =>
    downloadContent(guarded(reportsService.exportCampaignReport(campaignId, params))),

  /* ---------- Cadangan lokal (khusus Admin) ---------- */
  downloadBackup: (): Promise<string> => downloadContent(guarded(backupService.exportBackup())),
  importBackup: (payload: unknown): Promise<import('./local/backup.ts').RestoreResult> =>
    guarded(backupService.importBackup(payload)),
  resetDemoData: (): Promise<import('./local/backup.ts').RestoreResult> =>
    guarded(backupService.resetDemoData()),
};
