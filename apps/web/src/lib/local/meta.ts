/** Layanan metadata: opsi filter/form dan laporan evaluasi model AI. */
import type { MetaCampaign, MetaOptions, ModelEvaluation } from '../types';
import { evaluateInWorker } from './ai/bridge.ts';
import { requireUser } from './auth.ts';
import { loadDb } from './db.ts';
import {
  CAMPAIGN_STATUS_LABELS,
  CHANNELS,
  DEFAULT_MIN_DAYS,
  MONITORING_LABELS,
  buildCampaignStats,
  clientOptions,
  datasetPeriod,
  monitoringStatus,
} from './domain.ts';

export async function getOptions(): Promise<MetaOptions> {
  const db = loadDb();
  await requireUser(db);
  const campaigns: MetaCampaign[] = db.campaigns
    .map((campaign) => {
      const stats = buildCampaignStats(db, campaign);
      const status = monitoringStatus(
        stats.data_days,
        stats.detection_count,
        stats.open_anomaly_count,
        DEFAULT_MIN_DAYS,
      );
      return {
        id: campaign.id,
        name: campaign.name,
        client_name: campaign.client_name,
        channel: campaign.channel,
        start_date: campaign.start_date,
        end_date: campaign.end_date,
        status: campaign.status,
        status_label: CAMPAIGN_STATUS_LABELS[campaign.status] ?? campaign.status,
        data_days: stats.data_days,
        monitoring_status: status,
        monitoring_status_label: MONITORING_LABELS[status],
      };
    })
    .sort((a, b) => {
      const orderA = a.status === 'active' ? 0 : 1;
      const orderB = b.status === 'active' ? 0 : 1;
      if (orderA !== orderB) return orderA - orderB;
      return a.name.toLowerCase().localeCompare(b.name.toLowerCase());
    });
  const [minDate, maxDate] = datasetPeriod(db);
  return {
    channels: [...CHANNELS],
    clients: clientOptions(db),
    campaigns,
    data_period: { min_date: minDate, max_date: maxDate },
    limits: { min_analysis_days: DEFAULT_MIN_DAYS },
  };
}

export async function modelEvaluation(): Promise<ModelEvaluation> {
  const db = loadDb();
  await requireUser(db);
  return evaluateInWorker();
}
