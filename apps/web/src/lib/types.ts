export type Role = 'admin' | 'marketing_staff';

export type MonitoringStatus = 'normal' | 'anomaly' | 'not_analyzed' | 'insufficient_data';
export type Severity = 'low' | 'medium' | 'high';
export type FollowUpStatus = 'new' | 'reviewing' | 'done';
export type CampaignStatus = 'active' | 'finished';

export interface User {
  id: string;
  full_name: string;
  email: string;
  role: Role;
  role_label: string;
  created_at: string;
}

export interface LoginResponse {
  access_token: string;
  token_type: string;
  expires_in: number;
  user: User;
}

export interface Campaign {
  id: string;
  name: string;
  client_name: string;
  channel: string;
  start_date: string;
  end_date: string;
  total_budget: number;
  status: CampaignStatus;
  status_label: string;
  created_by: string | null;
  created_by_name: string | null;
  created_at: string;
  updated_at: string;
  data_days: number;
  first_data_date: string | null;
  last_data_date: string | null;
  detection_count: number;
  anomaly_count: number;
  open_anomaly_count: number;
  last_analyzed_at: string | null;
  monitoring_status: MonitoringStatus;
  monitoring_status_label: string;
}

export interface DashboardCampaign extends Campaign {
  period_cost: number;
  period_conversions: number;
  period_clicks: number;
  period_impressions: number;
}

export interface Detection {
  id: string;
  campaign_id: string;
  campaign_name?: string;
  client_name?: string;
  channel?: string;
  record_id: string;
  date: string;
  record_date: string;
  is_anomaly: boolean;
  anomaly_score: number;
  severity: Severity;
  severity_label: string;
  reason: string;
  recommendation: string;
  follow_up_status: FollowUpStatus;
  follow_up_label: string;
  follow_up_note: string | null;
  analyzed_by?: string;
  analyzed_by_name?: string | null;
  analyzed_at: string;
}

export interface DetectionListResponse {
  detections: Detection[];
  count: number;
}

export interface SeriesPoint {
  record_id: string;
  date: string;
  cost: number;
  impressions: number;
  clicks: number;
  conversions: number;
  ctr: number;
  cpc: number;
  cpa: number;
  cvr: number;
  detection: Detection | null;
}

export interface Period {
  from: string;
  to: string;
}

export interface TrendPoint {
  date: string;
  cost: number;
  conversions: number;
  clicks: number;
  impressions: number;
}

export interface DashboardResponse {
  period: Period & { days: number };
  available_period: { from: string | null; to: string | null };
  filters: { channel: string; channels: string[] };
  summary: {
    active_campaigns: number;
    total_cost: number;
    total_conversions: number;
    active_anomalies: number;
    total_clicks: number;
    total_impressions: number;
    data_rows: number;
    cost_change_pct: number | null;
    conversions_change_pct: number | null;
    previous_period: Period & { total_cost: number; total_conversions: number };
  };
  trend: TrendPoint[];
  campaigns: DashboardCampaign[];
  alerts: {
    total: number;
    limit: number;
    items: Detection[];
    severity_labels: Record<string, string>;
    monitoring_labels: Record<string, string>;
  };
}

export interface CampaignDetail {
  campaign: Campaign;
  summary: {
    cost: number;
    impressions: number;
    clicks: number;
    conversions: number;
    records_count: number;
    ctr: number;
    cpc: number;
    cpa: number;
    cvr: number;
    budget_remaining: number;
    budget_used_pct: number;
    anomalies_by_severity: Record<Severity, number>;
  };
  series: SeriesPoint[];
  anomalies: Detection[];
}

export interface CampaignPayload {
  name: string;
  client_name: string;
  channel: string;
  start_date: string;
  end_date: string;
  total_budget: number;
  status: CampaignStatus;
}

export interface PerformancePayload {
  campaign_id: string;
  date: string;
  cost: number;
  impressions: number;
  clicks: number;
  conversions: number;
  overwrite: boolean;
}

export interface PerformanceRecord {
  id: string;
  campaign_id: string;
  campaign_name?: string;
  date: string;
  cost: number;
  impressions: number;
  clicks: number;
  conversions: number;
  ctr: number;
  cpc: number;
  cpa: number;
  cvr: number;
  input_by: string | null;
  input_by_name: string | null;
  created_at: string;
  updated_at: string;
}

export interface CsvPreviewRow {
  row_number: number;
  campaign_id: string | null;
  campaign_name: string | null;
  date: string | null;
  cost: number | null;
  impressions: number | null;
  clicks: number | null;
  conversions: number | null;
  valid: boolean;
  errors: string[];
  will_overwrite: boolean;
}

export interface CsvSummary {
  total_rows: number;
  valid_rows: number;
  invalid_rows: number;
  will_overwrite: number;
  overwrite_enabled: boolean;
}

export interface CsvPreviewResponse {
  message: string;
  summary: CsvSummary;
  rows: CsvPreviewRow[];
}

export interface CsvCommitResponse {
  message: string;
  summary: CsvSummary & {
    inserted: number;
    overwritten: number;
    saved: number;
    skipped_invalid: number;
  };
  invalid_rows: Array<{
    row_number: number;
    campaign_id: string | null;
    campaign_name: string | null;
    date: string | null;
    errors: string[];
  }>;
}

export interface MetaCampaign {
  id: string;
  name: string;
  client_name: string;
  channel: string;
  start_date: string;
  end_date: string;
  status: CampaignStatus;
  status_label: string;
  data_days: number;
  monitoring_status: MonitoringStatus;
  monitoring_status_label: string;
}

export interface MetaOptions {
  channels: string[];
  clients: string[];
  campaigns: MetaCampaign[];
  data_period: { min_date: string | null; max_date: string | null };
  limits: { min_analysis_days: number };
}

export interface AnalysisPayload {
  campaign_ids: string[];
  all_campaigns: boolean;
  date_from?: string;
  date_to?: string;
}

export interface AnalysisCampaignResult {
  campaign_id: string;
  campaign_name: string;
  client_name: string;
  channel: string;
  status: 'analyzed' | 'insufficient_data';
  status_label: string;
  days_analyzed: number;
  records_analyzed: number;
  records_in_range: number;
  minimum_days: number;
  anomalies_found: number;
  by_severity: Record<Severity, number>;
  model?: Record<string, unknown>;
  anomalies: Detection[];
  results?: Detection[];
  message?: string;
}

export interface AnalysisRunResponse {
  message: string;
  analyzed_at: string;
  analyzed_by: { id: string; full_name: string; role: Role };
  period: { date_from: string | null; date_to: string | null };
  totals: {
    campaigns_requested: number;
    campaigns_analyzed: number;
    campaigns_insufficient: number;
    records_analyzed: number;
    anomalies_found: number;
  };
  campaigns: AnalysisCampaignResult[];
}

export interface OverviewReport {
  period: Period;
  filters: { channel: string; client: string; channels: string[]; clients: string[] };
  summary: {
    total_campaigns: number;
    normal_campaigns: number;
    anomaly_campaigns: number;
    not_analyzed_campaigns: number;
    insufficient_campaigns: number;
    total_cost: number;
    total_conversions: number;
    total_anomalies: number;
    open_anomalies: number;
  };
  by_channel: Array<{
    channel: string;
    total_campaigns: number;
    normal: number;
    anomaly: number;
    not_analyzed: number;
    insufficient_data: number;
    period_cost: number;
    period_conversions: number;
    period_anomalies: number;
    open_anomalies: number;
  }>;
  period_series: Array<{
    date: string;
    cost: number;
    conversions: number;
    clicks: number;
    impressions: number;
    anomalies: number;
  }>;
  campaigns: Array<{
    id: string;
    name: string;
    client_name: string;
    channel: string;
    status: CampaignStatus;
    status_label: string;
    monitoring_status: MonitoringStatus;
    monitoring_status_label: string;
    data_days: number;
    period_cost: number;
    period_conversions: number;
    period_clicks: number;
    period_impressions: number;
    period_records: number;
    period_anomalies: number;
    open_anomalies: number;
    analysis_last_analyzed_at: string | null;
  }>;
}

export interface CampaignReport {
  campaign: Campaign;
  period: { from: string | null; to: string | null };
  summary: {
    cost: number;
    impressions: number;
    clicks: number;
    conversions: number;
    ctr: number;
    cpc: number;
    cpa: number;
    cvr: number;
    records_count: number;
    analyzed_count: number;
    unanalyzed_count: number;
    normal_count: number;
    anomalies_count: number;
    open_anomalies: number;
    by_severity: Record<Severity, number>;
    follow_up_counts: Record<FollowUpStatus, number>;
  };
  series: SeriesPoint[];
  anomalies: Detection[];
  analysis: {
    model: string;
    last_analyzed_at: string | null;
    last_analyzed_by_name: string | null;
  };
}

export interface ModelEvaluation {
  generated_at: string;
  dataset: {
    campaigns: number;
    records: number;
    injected_anomalies: number;
    anomaly_rate: number;
    source: string;
  };
  model: {
    name: string;
    library: string;
    n_estimators: number;
    contamination: number;
    random_state: number;
    min_days: number;
    features: string[];
    scaling: string;
  };
  target: { recall_min: number; passed: boolean };
  overall: {
    tp: number;
    fp: number;
    fn: number;
    tn: number;
    precision: number;
    recall: number;
    f1: number;
    accuracy: number;
  };
  per_anomaly_type: Array<{
    anomaly_type: string;
    label: string;
    injected: number;
    detected: number;
    recall: number;
  }>;
  false_negatives: Array<Record<string, unknown>>;
  false_positives: Array<Record<string, unknown>>;
}

export interface RegisterPayload {
  full_name: string;
  email: string;
  password: string;
}

export interface UserCreatePayload {
  full_name: string;
  email: string;
  password: string;
  role: Role;
}

export interface UserUpdatePayload {
  full_name?: string;
  role?: Role;
  password?: string;
}
