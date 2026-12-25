/** Layanan ringkasan dashboard. */
import type { DashboardCampaign, DashboardResponse, Detection } from '../types';
import { requireUser } from './auth.ts';
import { loadDb } from './db.ts';
import {
  CHANNELS,
  DEFAULT_MIN_DAYS,
  MONITORING_LABELS,
  SEVERITY_LABELS,
  SEVERITY_RANK,
  addDaysISO,
  daysBetweenISO,
  datasetPeriod,
  listCampaignStats,
  normalizeChannelFilter,
  resolvePeriod,
  round,
  serializeCampaign,
  serializeDetection,
} from './domain.ts';
import { ApiError } from './errors.ts';
import { isValidISODate, throwIfFields } from './validate.ts';

const STATUS_SORT: Record<string, number> = {
  anomaly: 0,
  insufficient_data: 1,
  not_analyzed: 2,
  normal: 3,
};

function deltaPct(current: number, previous: number): number | null {
  if (previous === 0) return null;
  return round(((current - previous) / previous) * 100, 1);
}

export async function getDashboard(params: {
  from?: string;
  to?: string;
  channel?: string;
} = {}): Promise<DashboardResponse> {
  const db = loadDb();
  await requireUser(db);
  const dateFrom = params.from?.trim() || undefined;
  const dateTo = params.to?.trim() || undefined;
  const fields: Record<string, string> = {};
  if (dateFrom && !isValidISODate(dateFrom)) fields.from = 'Input harus berupa tanggal yang valid.';
  if (dateTo && !isValidISODate(dateTo)) fields.to = 'Input harus berupa tanggal yang valid.';
  throwIfFields(fields);
  if (dateFrom && dateTo && dateFrom > dateTo) {
    throw new ApiError(422, 'invalid_date_range', 'Tanggal awal tidak boleh setelah tanggal akhir.', {
      date_from: 'Tanggal awal melewati tanggal akhir.',
    });
  }
  const channelFilter = normalizeChannelFilter(params.channel ?? null);
  const [periodStart, periodEnd] = resolvePeriod(db, dateFrom, dateTo, 30);
  const [availableMin, availableMax] = datasetPeriod(db);
  const campaignById = new Map(db.campaigns.map((campaign) => [campaign.id, campaign]));
  const recordById = new Map(db.performance_records.map((row) => [row.id, row]));

  const activeCampaigns = db.campaigns.filter(
    (campaign) =>
      campaign.status === 'active' && (!channelFilter || campaign.channel === channelFilter),
  ).length;

  let currentCost = 0;
  let currentConversions = 0;
  let currentClicks = 0;
  let currentImpressions = 0;
  let dataRows = 0;
  let previousCost = 0;
  let previousConversions = 0;

  const periodDays = daysBetweenISO(periodStart, periodEnd) + 1;
  const previousEnd = addDaysISO(periodStart, -1);
  const previousStart = addDaysISO(previousEnd, -(periodDays - 1));

  const trendMap = new Map<
    string,
    { cost: number; conversions: number; clicks: number; impressions: number }
  >();
  const periodByCampaign = new Map<
    string,
    { cost: number; conversions: number; clicks: number; impressions: number }
  >();

  for (const record of db.performance_records) {
    const campaign = campaignById.get(record.campaign_id);
    if (!campaign) continue;
    if (channelFilter && campaign.channel !== channelFilter) continue;
    if (record.record_date >= previousStart && record.record_date <= previousEnd) {
      previousCost += record.cost;
      previousConversions += record.conversions;
    }
    if (record.record_date >= periodStart && record.record_date <= periodEnd) {
      currentCost += record.cost;
      currentConversions += record.conversions;
      currentClicks += record.clicks;
      currentImpressions += record.impressions;
      dataRows += 1;
      const trend = trendMap.get(record.record_date) ?? {
        cost: 0,
        conversions: 0,
        clicks: 0,
        impressions: 0,
      };
      trend.cost += record.cost;
      trend.conversions += record.conversions;
      trend.clicks += record.clicks;
      trend.impressions += record.impressions;
      trendMap.set(record.record_date, trend);
      const bucket = periodByCampaign.get(record.campaign_id) ?? {
        cost: 0,
        conversions: 0,
        clicks: 0,
        impressions: 0,
      };
      bucket.cost += record.cost;
      bucket.conversions += record.conversions;
      bucket.clicks += record.clicks;
      bucket.impressions += record.impressions;
      periodByCampaign.set(record.campaign_id, bucket);
    }
  }

  const trend = [...trendMap.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([date, row]) => ({
      date,
      cost: round(row.cost, 2),
      conversions: row.conversions,
      clicks: row.clicks,
      impressions: row.impressions,
    }));

  const campaigns: DashboardCampaign[] = listCampaignStats(db, { channel: channelFilter }).map(
    (stats) => {
      const item = serializeCampaign(stats, DEFAULT_MIN_DAYS);
      const period = periodByCampaign.get(item.id);
      return {
        ...item,
        period_cost: period ? round(period.cost, 2) : 0,
        period_conversions: period ? period.conversions : 0,
        period_clicks: period ? period.clicks : 0,
        period_impressions: period ? period.impressions : 0,
      };
    },
  );
  campaigns.sort((a, b) => {
    const statusDiff =
      (STATUS_SORT[a.monitoring_status] ?? 9) - (STATUS_SORT[b.monitoring_status] ?? 9);
    if (statusDiff !== 0) return statusDiff;
    const activeDiff = (a.status === 'active' ? 0 : 1) - (b.status === 'active' ? 0 : 1);
    if (activeDiff !== 0) return activeDiff;
    return a.name.toLowerCase().localeCompare(b.name.toLowerCase());
  });

  const openAnomalies: Array<{ detection: (typeof db.detection_results)[number]; date: string }> = [];
  for (const detection of db.detection_results) {
    if (detection.is_anomaly !== 1 || detection.follow_up_status === 'done') continue;
    const record = recordById.get(detection.record_id);
    if (!record) continue;
    if (record.record_date < periodStart || record.record_date > periodEnd) continue;
    const campaign = campaignById.get(detection.campaign_id);
    if (!campaign) continue;
    if (channelFilter && campaign.channel !== channelFilter) continue;
    openAnomalies.push({ detection, date: record.record_date });
  }
  openAnomalies.sort((a, b) => {
    const severityDiff =
      (SEVERITY_RANK[b.detection.severity] ?? 0) - (SEVERITY_RANK[a.detection.severity] ?? 0);
    if (severityDiff !== 0) return severityDiff;
    if (a.date !== b.date) return a.date < b.date ? 1 : -1;
    if (a.detection.analyzed_at !== b.detection.analyzed_at) {
      return a.detection.analyzed_at < b.detection.analyzed_at ? 1 : -1;
    }
    return 0;
  });
  const alertItems: Detection[] = openAnomalies
    .slice(0, 6)
    .map(({ detection }) => serializeDetection(db, detection, 'list'));

  const activeAnomalies = openAnomalies.length;

  return {
    period: {
      from: periodStart,
      to: periodEnd,
      days: periodDays,
    },
    available_period: { from: availableMin, to: availableMax },
    filters: {
      channel: channelFilter ?? 'all',
      channels: [...CHANNELS],
    },
    summary: {
      active_campaigns: activeCampaigns,
      total_cost: round(currentCost, 2),
      total_conversions: currentConversions,
      active_anomalies: activeAnomalies,
      total_clicks: currentClicks,
      total_impressions: currentImpressions,
      data_rows: dataRows,
      cost_change_pct: deltaPct(currentCost, previousCost),
      conversions_change_pct: deltaPct(currentConversions, previousConversions),
      previous_period: {
        from: previousStart,
        to: previousEnd,
        total_cost: round(previousCost, 2),
        total_conversions: previousConversions,
      },
    },
    trend,
    campaigns,
    alerts: {
      total: activeAnomalies,
      limit: 6,
      items: alertItems,
      severity_labels: SEVERITY_LABELS,
      monitoring_labels: MONITORING_LABELS,
    },
  };
}

