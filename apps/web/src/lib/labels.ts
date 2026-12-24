import type { CampaignStatus, FollowUpStatus, MonitoringStatus, Severity } from './types';

export const FALLBACK_CHANNELS = ['Google Ads', 'Meta Ads', 'YouTube Ads', 'TikTok Ads', 'Lainnya'];

export const CHANNEL_COLORS: Record<string, string> = {
  'Google Ads': '#2563eb',
  'Meta Ads': '#7c3aed',
  'YouTube Ads': '#dc2626',
  'TikTok Ads': '#0f766e',
  Lainnya: '#64748b',
};

export const SEVERITY_LABELS: Record<Severity, string> = {
  high: 'Tinggi',
  medium: 'Sedang',
  low: 'Rendah',
};

export const SEVERITY_ORDER: Severity[] = ['high', 'medium', 'low'];

export const FOLLOW_UP_LABELS: Record<FollowUpStatus, string> = {
  new: 'Baru',
  reviewing: 'Sedang Ditinjau',
  done: 'Selesai',
};

export const FOLLOW_UP_OPTIONS: Array<{ value: FollowUpStatus; label: string; hint: string }> = [
  { value: 'new', label: 'Baru', hint: 'Belum ditindaklanjuti' },
  { value: 'reviewing', label: 'Sedang Ditinjau', hint: 'Sedang diperiksa tim' },
  { value: 'done', label: 'Selesai', hint: 'Sudah ditangani' },
];

export const MONITORING_LABELS: Record<MonitoringStatus, string> = {
  normal: 'Normal',
  anomaly: 'Anomali',
  insufficient_data: 'Data Belum Cukup',
  not_analyzed: 'Belum Dianalisis',
};

export const CAMPAIGN_STATUS_LABELS: Record<CampaignStatus, string> = {
  active: 'Aktif',
  finished: 'Selesai',
};

export const DATA_DUMMY_NOTE = 'Seluruh data pada sistem ini adalah data dummy hasil simulasi.';
