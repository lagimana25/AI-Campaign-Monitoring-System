/** Layanan laporan keseluruhan, laporan per kampanye, dan ekspor CSV. */
import type {
  CampaignReport,
  FollowUpStatus,
  OverviewReport,
  Severity,
} from '../types';
import { requireAdmin, requireUser } from './auth.ts';
import { loadDb, type LocalDatabase } from './db.ts';
import {
  CHANNELS,
  DEFAULT_MIN_DAYS,
  FOLLOW_UP_LABELS,
  SEVERITY_LABELS,
  clientOptions,
  computeMetrics,
  getCampaignStats,
  listCampaignStats,
  normalizeChannelFilter,
  resolvePeriod,
  round,
  serializeCampaign,
} from './domain.ts';
import { ApiError } from './errors.ts';
import { isValidISODate, throwIfFields } from './validate.ts';

const STATUS_KEYS = ['normal', 'anomaly', 'not_analyzed', 'insufficient_data'] as const;
const STATUS_SORT: Record<string, number> = {
  anomaly: 0,
  insufficient_data: 1,
  not_analyzed: 2,
  normal: 3,
};

export interface ReportParams {
  from?: string;
  to?: string;
  channel?: string;
  client?: string;
}

function validateQueryDates(fromRaw: string | undefined, toRaw: string | undefined): {
  from?: string;
  to?: string;
} {
  const fields: Record<string, string> = {};
  const from = fromRaw?.trim() || undefined;
  const to = toRaw?.trim() || undefined;
  if (from && !isValidISODate(from)) {
    fields.from = 'Input harus berupa tanggal yang valid, format YYYY-MM-DD.';
  }
  if (to && !isValidISODate(to)) {
    fields.to = 'Input harus berupa tanggal yang valid, format YYYY-MM-DD.';
  }
  throwIfFields(fields);
  return { from, to };
}

function csvField(value: unknown): string {
  const text = String(value ?? '');
  if (/[",\r\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

function csvContent(rows: unknown[][]): string {
  return `\ufeff${rows.map((row) => row.map(csvField).join(',')).join('\n')}\n`;
}

function fixed(value: number, digits: number): string {
  return value.toFixed(digits);
}

/* ---------- Laporan keseluruhan ---------- */

function buildOverview(db: LocalDatabase, params: ReportParams): OverviewReport {
  const { from: dateFrom, to: dateTo } = validateQueryDates(params.from, params.to);
  const channelFilter = normalizeChannelFilter(params.channel ?? null);
  const rawClient = (params.client ?? '').trim();
  const clientFilter = rawClient && rawClient.toLowerCase() !== 'all' ? rawClient : null;
  const [periodStart, periodEnd] = resolvePeriod(db, dateFrom, dateTo, 30);
  const campaignRows = listCampaignStats(db, { channel: channelFilter, client: clientFilter });
  const campaignsBase = campaignRows.map((row) => serializeCampaign(row, DEFAULT_MIN_DAYS));
  const campaignById = new Map(db.campaigns.map((campaign) => [campaign.id, campaign]));
  const passesFilters = (campaignId: string): boolean => {
    const campaign = campaignById.get(campaignId);
    if (!campaign) return false;
    if (channelFilter && campaign.channel !== channelFilter) return false;
    if (clientFilter && campaign.client_name !== clientFilter) return false;
    return true;
  };

  const perfByCampaign = new Map<
    string,
    { cost: number; conversions: number; clicks: number; impressions: number; records: number }
  >();
  const anomalyByCampaign = new Map<string, { anomalies: number; openAnomalies: number }>();
  const dailyPerf = new Map<
    string,
    { cost: number; conversions: number; clicks: number; impressions: number }
  >();
  const dailyAnomalies = new Map<string, number>();

  const recordById = new Map<string, { record_date: string; campaign_id: string }>();
  for (const record of db.performance_records) {
    recordById.set(record.id, { record_date: record.record_date, campaign_id: record.campaign_id });
    if (record.record_date < periodStart || record.record_date > periodEnd) continue;
    if (!passesFilters(record.campaign_id)) continue;
    const perf = perfByCampaign.get(record.campaign_id) ?? {
      cost: 0,
      conversions: 0,
      clicks: 0,
      impressions: 0,
      records: 0,
    };
    perf.cost += record.cost;
    perf.conversions += record.conversions;
    perf.clicks += record.clicks;
    perf.impressions += record.impressions;
    perf.records += 1;
    perfByCampaign.set(record.campaign_id, perf);
    const daily = dailyPerf.get(record.record_date) ?? {
      cost: 0,
      conversions: 0,
      clicks: 0,
      impressions: 0,
    };
    daily.cost += record.cost;
    daily.conversions += record.conversions;
    daily.clicks += record.clicks;
    daily.impressions += record.impressions;
    dailyPerf.set(record.record_date, daily);
  }
  for (const detection of db.detection_results) {
    if (detection.is_anomaly !== 1) continue;
    const record = recordById.get(detection.record_id);
    if (!record) continue;
    if (record.record_date < periodStart || record.record_date > periodEnd) continue;
    if (!passesFilters(detection.campaign_id)) continue;
    const bucket = anomalyByCampaign.get(detection.campaign_id) ?? {
      anomalies: 0,
      openAnomalies: 0,
    };
    bucket.anomalies += 1;
    if (detection.follow_up_status !== 'done') bucket.openAnomalies += 1;
    anomalyByCampaign.set(detection.campaign_id, bucket);
    dailyAnomalies.set(record.record_date, (dailyAnomalies.get(record.record_date) ?? 0) + 1);
  }

  const campaigns: OverviewReport['campaigns'] = campaignsBase.map((campaign) => {
    const perf = perfByCampaign.get(campaign.id);
    const anomaly = anomalyByCampaign.get(campaign.id);
    return {
      id: campaign.id,
      name: campaign.name,
      client_name: campaign.client_name,
      channel: campaign.channel,
      status: campaign.status,
      status_label: campaign.status_label,
      monitoring_status: campaign.monitoring_status,
      monitoring_status_label: campaign.monitoring_status_label,
      data_days: campaign.data_days,
      period_cost: perf ? round(perf.cost, 2) : 0,
      period_conversions: perf ? perf.conversions : 0,
      period_clicks: perf ? perf.clicks : 0,
      period_impressions: perf ? perf.impressions : 0,
      period_records: perf ? perf.records : 0,
      period_anomalies: anomaly ? anomaly.anomalies : 0,
      open_anomalies: anomaly ? anomaly.openAnomalies : 0,
      analysis_last_analyzed_at: campaign.last_analyzed_at,
    };
  });

  const statusCounts: Record<(typeof STATUS_KEYS)[number], number> = {
    normal: 0,
    anomaly: 0,
    not_analyzed: 0,
    insufficient_data: 0,
  };
  for (const item of campaigns) statusCounts[item.monitoring_status] += 1;

  const totalCost = campaigns.reduce((sum, item) => sum + item.period_cost, 0);
  const totalConversions = campaigns.reduce((sum, item) => sum + item.period_conversions, 0);
  const totalAnomalies = campaigns.reduce((sum, item) => sum + item.period_anomalies, 0);
  const totalOpen = campaigns.reduce((sum, item) => sum + item.open_anomalies, 0);

  const channelOrder = new Map<string, number>(CHANNELS.map((name, index) => [name, index]));
  const byChannelMap = new Map<string, OverviewReport['by_channel'][number]>();
  for (const item of campaigns) {
    let bucket = byChannelMap.get(item.channel);
    if (!bucket) {
      bucket = {
        channel: item.channel,
        total_campaigns: 0,
        normal: 0,
        anomaly: 0,
        not_analyzed: 0,
        insufficient_data: 0,
        period_cost: 0,
        period_conversions: 0,
        period_anomalies: 0,
        open_anomalies: 0,
      };
      byChannelMap.set(item.channel, bucket);
    }
    bucket.total_campaigns += 1;
    bucket[item.monitoring_status] += 1;
    bucket.period_cost = round(bucket.period_cost + item.period_cost, 2);
    bucket.period_conversions += item.period_conversions;
    bucket.period_anomalies += item.period_anomalies;
    bucket.open_anomalies += item.open_anomalies;
  }
  const byChannel = [...byChannelMap.values()].sort(
    (a, b) => (channelOrder.get(a.channel) ?? 99) - (channelOrder.get(b.channel) ?? 99),
  );

  const periodSeries = [...dailyPerf.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([date, row]) => ({
      date,
      cost: round(row.cost, 2),
      conversions: row.conversions,
      clicks: row.clicks,
      impressions: row.impressions,
      anomalies: dailyAnomalies.get(date) ?? 0,
    }));

  campaigns.sort((a, b) => {
    const statusDiff =
      (STATUS_SORT[a.monitoring_status] ?? 9) - (STATUS_SORT[b.monitoring_status] ?? 9);
    if (statusDiff !== 0) return statusDiff;
    if (a.channel !== b.channel) return a.channel < b.channel ? -1 : 1;
    return a.name.toLowerCase().localeCompare(b.name.toLowerCase());
  });

  return {
    period: { from: periodStart, to: periodEnd },
    filters: {
      channel: channelFilter ?? 'all',
      client: clientFilter ?? 'all',
      channels: [...CHANNELS],
      clients: clientOptions(db),
    },
    summary: {
      total_campaigns: campaigns.length,
      normal_campaigns: statusCounts.normal,
      anomaly_campaigns: statusCounts.anomaly,
      not_analyzed_campaigns: statusCounts.not_analyzed,
      insufficient_campaigns: statusCounts.insufficient_data,
      total_cost: round(totalCost, 2),
      total_conversions: totalConversions,
      total_anomalies: totalAnomalies,
      open_anomalies: totalOpen,
    },
    by_channel: byChannel,
    period_series: periodSeries,
    campaigns,
  };
}

export async function overviewReport(params: ReportParams): Promise<OverviewReport> {
  const db = loadDb();
  const user = await requireUser(db);
  requireAdmin(user);
  return buildOverview(db, params);
}

export async function exportOverviewReport(
  params: ReportParams,
): Promise<{ filename: string; content: string; mediaType: string }> {
  const db = loadDb();
  const user = await requireUser(db);
  requireAdmin(user);
  const data = buildOverview(db, params);
  const rows: unknown[][] = [
    [
      'nama_kampanye',
      'klien',
      'kanal',
      'status_kampanye',
      'status_monitoring',
      'hari_data',
      'biaya_periode_rp',
      'konversi_periode',
      'klik_periode',
      'impresi_periode',
      'anomali_periode',
      'anomali_terbuka',
      'terakhir_dianalisis',
    ],
  ];
  for (const item of data.campaigns) {
    rows.push([
      item.name,
      item.client_name,
      item.channel,
      item.status_label,
      item.monitoring_status_label,
      item.data_days,
      fixed(item.period_cost, 0),
      item.period_conversions,
      item.period_clicks,
      item.period_impressions,
      item.period_anomalies,
      item.open_anomalies,
      item.analysis_last_analyzed_at || '',
    ]);
  }
  return {
    filename: `laporan-keseluruhan-${data.period.from}-${data.period.to}.csv`,
    content: csvContent(rows),
    mediaType: 'text/csv; charset=utf-8',
  };
}

/* ---------- Laporan per kampanye ---------- */

function buildCampaignReport(
  db: LocalDatabase,
  campaignId: string,
  fromRaw: string | undefined,
  toRaw: string | undefined,
): CampaignReport {
  const { from: inputFrom, to: inputTo } = validateQueryDates(fromRaw, toRaw);
  const stats = getCampaignStats(db, campaignId);
  if (!stats) throw new ApiError(404, 'campaign_not_found', 'Kampanye tidak ditemukan.');
  const campaign = serializeCampaign(stats, DEFAULT_MIN_DAYS);

  let dateFrom = inputFrom;
  let dateTo = inputTo;
  const recordsForCampaign = db.performance_records.filter(
    (row) => row.campaign_id === campaignId,
  );
  if (dateFrom === undefined || dateTo === undefined) {
    let minDate: string | null = null;
    let maxDate: string | null = null;
    for (const row of recordsForCampaign) {
      if (!minDate || row.record_date < minDate) minDate = row.record_date;
      if (!maxDate || row.record_date > maxDate) maxDate = row.record_date;
    }
    if (dateFrom === undefined && minDate !== null) dateFrom = minDate;
    if (dateTo === undefined && maxDate !== null) dateTo = maxDate;
  }
  if (dateFrom && dateTo && dateFrom > dateTo) {
    throw new ApiError(
      422,
      'invalid_date_range',
      'Tanggal awal tidak boleh setelah tanggal akhir.',
      { date_from: 'Tanggal awal melewati tanggal akhir.' },
    );
  }

  const rows = recordsForCampaign
    .filter(
      (row) => (!dateFrom || row.record_date >= dateFrom) && (!dateTo || row.record_date <= dateTo),
    )
    .sort((a, b) => (a.record_date < b.record_date ? -1 : a.record_date > b.record_date ? 1 : 0));
  const detectionByRecord = new Map(
    db.detection_results.map((detection) => [detection.record_id, detection]),
  );
  const userNameById = new Map(db.users.map((user) => [user.id, user.full_name]));

  const series: CampaignReport['series'] = [];
  const anomalies: CampaignReport['anomalies'] = [];
  const totals = { cost: 0, impressions: 0, clicks: 0, conversions: 0 };
  let analyzedCount = 0;
  let normalCount = 0;
  const bySeverity: Record<Severity, number> = { low: 0, medium: 0, high: 0 };
  const followUpCounts: Record<FollowUpStatus, number> = { new: 0, reviewing: 0, done: 0 };
  let openAnomalies = 0;
  let lastAnalysis: { analyzed_at: string; analyzed_by_name: string | null } | null = null;

  for (const row of rows) {
    const metrics = computeMetrics(row.cost, row.impressions, row.clicks, row.conversions);
    const storedDetection = detectionByRecord.get(row.id);
    const detection = storedDetection
      ? {
          id: storedDetection.id,
          record_id: row.id,
          date: row.record_date,
          record_date: row.record_date,
          is_anomaly: storedDetection.is_anomaly === 1,
          anomaly_score: round(storedDetection.anomaly_score, 6),
          severity: storedDetection.severity,
          severity_label: SEVERITY_LABELS[storedDetection.severity] ?? storedDetection.severity,
          reason: storedDetection.reason,
          recommendation: storedDetection.recommendation,
          follow_up_status: storedDetection.follow_up_status,
          follow_up_label:
            FOLLOW_UP_LABELS[storedDetection.follow_up_status] ?? storedDetection.follow_up_status,
          follow_up_note: storedDetection.follow_up_note,
          analyzed_by_name: userNameById.get(storedDetection.analyzed_by) ?? null,
          analyzed_at: storedDetection.analyzed_at,
        }
      : null;
    series.push({
      record_id: row.id,
      date: row.record_date,
      cost: round(row.cost, 2),
      impressions: row.impressions,
      clicks: row.clicks,
      conversions: row.conversions,
      ...metrics,
      detection: detection as unknown as CampaignReport['series'][number]['detection'],
    });
    totals.cost += row.cost;
    totals.impressions += row.impressions;
    totals.clicks += row.clicks;
    totals.conversions += row.conversions;
    if (detection !== null) {
      analyzedCount += 1;
      if (detection.is_anomaly) {
        bySeverity[detection.severity] += 1;
        followUpCounts[detection.follow_up_status] += 1;
        if (detection.follow_up_status !== 'done') openAnomalies += 1;
        anomalies.push({
          ...(detection as unknown as CampaignReport['anomalies'][number]),
          campaign_id: campaignId,
          campaign_name: campaign.name,
        });
      } else {
        normalCount += 1;
      }
      if (
        lastAnalysis === null ||
        (detection.analyzed_at || '') > (lastAnalysis.analyzed_at || '')
      ) {
        lastAnalysis = {
          analyzed_at: detection.analyzed_at,
          analyzed_by_name: detection.analyzed_by_name,
        };
      }
    }
  }
  anomalies.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  const metricsTotal = computeMetrics(
    totals.cost,
    totals.impressions,
    totals.clicks,
    totals.conversions,
  );
  const recordsCount = rows.length;
  return {
    campaign,
    period: { from: dateFrom ?? null, to: dateTo ?? null },
    summary: {
      cost: round(totals.cost, 2),
      impressions: totals.impressions,
      clicks: totals.clicks,
      conversions: totals.conversions,
      ...metricsTotal,
      records_count: recordsCount,
      analyzed_count: analyzedCount,
      unanalyzed_count: recordsCount - analyzedCount,
      normal_count: normalCount,
      anomalies_count: anomalies.length,
      open_anomalies: openAnomalies,
      by_severity: bySeverity,
      follow_up_counts: followUpCounts,
    },
    series,
    anomalies,
    analysis: {
      model: 'IsolationForest',
      last_analyzed_at: lastAnalysis ? lastAnalysis.analyzed_at : null,
      last_analyzed_by_name: lastAnalysis ? lastAnalysis.analyzed_by_name : null,
    },
  };
}

export async function campaignReport(
  campaignId: string,
  params: { from?: string; to?: string } = {},
): Promise<CampaignReport> {
  const db = loadDb();
  await requireUser(db);
  return buildCampaignReport(db, campaignId, params.from, params.to);
}

export async function exportCampaignReport(
  campaignId: string,
  params: { from?: string; to?: string } = {},
): Promise<{ filename: string; content: string; mediaType: string }> {
  const db = loadDb();
  await requireUser(db);
  const report = buildCampaignReport(db, campaignId, params.from, params.to);
  const rows: unknown[][] = [
    [
      'tanggal',
      'biaya_rp',
      'impresi',
      'klik',
      'konversi',
      'ctr_persen',
      'cpc_rp',
      'cpa_rp',
      'conversion_rate_persen',
      'status_anomali',
      'skor_anomali',
      'tingkat_keparahan',
      'alasan',
      'saran_evaluasi',
      'status_tindak_lanjut',
      'catatan_tindak_lanjut',
      'dianalisis_pada',
    ],
  ];
  for (const item of report.series) {
    const detection = item.detection;
    let statusLabel: string;
    let severityLabel = '';
    let reason = '';
    let recommendation = '';
    let score = '';
    let followUpLabel = '';
    let note = '';
    let analyzedAt = '';
    if (detection === null) {
      statusLabel = 'Belum dianalisis';
    } else if (detection.is_anomaly) {
      statusLabel = 'Ya';
      severityLabel = detection.severity_label;
      reason = detection.reason;
      recommendation = detection.recommendation;
      score = fixed(detection.anomaly_score, 6);
      followUpLabel = detection.follow_up_label;
      note = detection.follow_up_note || '';
      analyzedAt = detection.analyzed_at || '';
    } else {
      statusLabel = 'Tidak';
      score = fixed(detection.anomaly_score, 6);
      analyzedAt = detection.analyzed_at || '';
    }
    rows.push([
      item.date,
      fixed(item.cost, 0),
      item.impressions,
      item.clicks,
      item.conversions,
      fixed(item.ctr * 100, 2),
      fixed(item.cpc, 2),
      fixed(item.cpa, 2),
      fixed(item.cvr * 100, 2),
      statusLabel,
      score,
      severityLabel,
      reason,
      recommendation,
      followUpLabel,
      note,
      analyzedAt,
    ]);
  }
  const period = report.period;
  const suffix = `${period.from ?? 'awal'}-${period.to ?? 'akhir'}`;
  return {
    filename: `laporan-kampanye-${campaignId.slice(0, 8)}-${suffix}.csv`,
    content: csvContent(rows),
    mediaType: 'text/csv; charset=utf-8',
  };
}
