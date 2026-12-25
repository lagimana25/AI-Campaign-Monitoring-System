import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { api, clearStoredAuth } from '../src/lib/api.ts';
import {
  addSeries,
  createTestCampaign,
  expectApiError,
  installDownloadStub,
  lastDownload,
  loginAs,
  resetTestState,
} from './helpers.ts';

const ALWAYS_ON_ID = '257cd1ea-963c-5867-9ec5-220445a1eea9';
const GEN_Z_ID = '534a0ff1-6f6c-53e0-b34b-5605a3ee515b';

async function textOf(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  assert.deepEqual([...bytes.slice(0, 3)], [0xef, 0xbb, 0xbf]);
  return new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes).replace(/^\uFEFF/, '');
}

describe('Laporan keseluruhan, laporan kampanye, ekspor CSV, dan metadata', () => {
  beforeEach(() => {
    resetTestState();
  });

  it('laporan keseluruhan seed hanya untuk Admin dan berisi ringkasan sesuai seed', async () => {
    await loginAs('staff');
    await expectApiError(api.overviewReport({}), 403, 'forbidden');
    await expectApiError(api.exportOverviewReport({}), 403, 'forbidden');

    clearStoredAuth();
    await expectApiError(api.overviewReport({}), 401, 'not_authenticated');

    await loginAs('admin');
    const report = await api.overviewReport({});
    assert.deepEqual(report.period, { from: '2026-11-21', to: '2026-12-20' });
    assert.equal(report.filters.channel, 'all');
    assert.equal(report.filters.client, 'all');
    assert.deepEqual(report.filters.clients, [
      'Aksara Living',
      'Nusantara Retail',
      'Rasa Lokal',
      'Sinar Kopi Nusantara',
    ]);
    assert.deepEqual(report.summary, {
      total_campaigns: 10,
      normal_campaigns: 3,
      anomaly_campaigns: 7,
      not_analyzed_campaigns: 0,
      insufficient_campaigns: 0,
      total_cost: 1_406_579_000,
      total_conversions: 15_968,
      total_anomalies: 25,
      open_anomalies: 13,
    });
    assert.equal(report.period_series.length, 30);
    assert.equal(report.period_series[0].date, '2026-11-21');
    assert.equal(report.period_series.at(-1)?.date, '2026-12-20');
    assert.equal(
      report.period_series.reduce((sum, point) => sum + point.anomalies, 0),
      report.summary.total_anomalies,
    );
    assert.deepEqual(
      report.by_channel.map((item) => [
        item.channel,
        item.total_campaigns,
        item.normal,
        item.anomaly,
        item.period_cost,
        item.period_anomalies,
        item.open_anomalies,
      ]),
      [
        ['Google Ads', 3, 0, 3, 624_521_000, 8, 6],
        ['Meta Ads', 3, 1, 2, 280_935_000, 7, 3],
        ['YouTube Ads', 2, 1, 1, 246_989_000, 6, 2],
        ['TikTok Ads', 2, 1, 1, 254_134_000, 4, 2],
      ],
    );

    const genZ = report.campaigns.find((item) => item.id === GEN_Z_ID);
    assert.ok(genZ);
    assert.equal(genZ.name, 'Gen Z Discovery Push');
    assert.equal(genZ.monitoring_status, 'anomaly');
    assert.equal(genZ.monitoring_status_label, 'Anomali');
    assert.equal(genZ.period_cost, 185_674_000);
    assert.equal(genZ.period_anomalies, 2);
    assert.equal(genZ.open_anomalies, 2);
    assert.equal(genZ.analysis_last_analyzed_at, '2026-12-20T21:00:00+00:00');

    // Urutan: anomali lebih dulu, lalu normal.
    const firstNormal = report.campaigns.findIndex((item) => item.monitoring_status === 'normal');
    assert.equal(firstNormal, 7);
    assert.ok(report.campaigns.slice(7).every((item) => item.monitoring_status === 'normal'));
  });

  it('laporan keseluruhan mendukung filter kanal, klien, rentang tanggal, dan menolak input tidak valid', async () => {
    await loginAs('admin');
    const meta = await api.overviewReport({ channel: 'Meta Ads' });
    assert.equal(meta.filters.channel, 'Meta Ads');
    assert.equal(meta.summary.total_campaigns, 3);
    assert.equal(meta.summary.anomaly_campaigns, 2);
    assert.equal(meta.summary.normal_campaigns, 1);
    assert.ok(meta.campaigns.every((item) => item.channel === 'Meta Ads'));

    const filtered = await api.overviewReport({ channel: 'Meta Ads', client: 'Aksara Living' });
    assert.equal(filtered.filters.channel, 'Meta Ads');
    assert.equal(filtered.filters.client, 'Aksara Living');
    assert.deepEqual(
      filtered.campaigns.map((item) => item.name),
      ['Mid-Season Promo'],
    );
    assert.equal(filtered.summary.total_cost, 27_799_000);
    assert.equal(filtered.summary.total_anomalies, 1);
    assert.equal(filtered.summary.open_anomalies, 1);

    const oneDay = await api.overviewReport({ from: '2026-12-15', to: '2026-12-15' });
    assert.deepEqual(oneDay.period, { from: '2026-12-15', to: '2026-12-15' });
    assert.equal(oneDay.period_series.length, 1);
    assert.equal(oneDay.period_series[0].date, '2026-12-15');
    assert.ok(oneDay.period_series[0].anomalies >= 1);

    const badChannel = await expectApiError(
      api.overviewReport({ channel: 'Radio' }),
      422,
      'invalid_channel',
    );
    assert.ok(badChannel.fields.channel);
    const badDate = await expectApiError(
      api.overviewReport({ from: '15-12-2026' }),
      422,
      'validation_error',
    );
    assert.ok(badDate.fields.from);
    const badRange = await expectApiError(
      api.overviewReport({ from: '2026-12-20', to: '2026-12-01' }),
      422,
      'invalid_date_range',
    );
    assert.ok(badRange.fields.date_from);
  });

  it('ekspor laporan keseluruhan berupa CSV UTF-8 dengan BOM dan baris header', async () => {
    await loginAs('admin');
    const downloads = installDownloadStub();
    await api.exportOverviewReport({});
    const download = lastDownload(downloads);
    assert.equal(download.filename, 'laporan-keseluruhan-2026-11-21-2026-12-20.csv');
    assert.match(download.mediaType, /^text\/csv/);
    const text = await textOf(download.blob);
    const lines = text.trim().split('\n');
    assert.equal(
      lines[0],
      'nama_kampanye,klien,kanal,status_kampanye,status_monitoring,hari_data,biaya_periode_rp,konversi_periode,klik_periode,impresi_periode,anomali_periode,anomali_terbuka,terakhir_dianalisis',
    );
    assert.equal(lines.length, 11);
    const genZLine = lines.find((line) => line.startsWith('Gen Z Discovery Push,'));
    assert.equal(
      genZLine,
      'Gen Z Discovery Push,Rasa Lokal,TikTok Ads,Aktif,Anomali,40,185674000,2069,65550,4484877,2,2,2026-12-20T21:00:00+00:00',
    );

    const filteredDownloads = installDownloadStub();
    await api.exportOverviewReport({ channel: 'Meta Ads', client: 'Aksara Living' });
    const filtered = await textOf(lastDownload(filteredDownloads).blob);
    assert.equal(filtered.trim().split('\n').length, 2);
    assert.match(filtered, /Mid-Season Promo,Aksara Living,Meta Ads,Selesai,Anomali/);
  });

  it('laporan per kampanye Gen Z memuat ringkasan, deret harian, anomali, dan status analisis', async () => {
    await loginAs('staff');
    const report = await api.campaignReport(GEN_Z_ID, {});
    assert.deepEqual(report.period, { from: '2026-11-11', to: '2026-12-20' });
    assert.equal(report.campaign.name, 'Gen Z Discovery Push');
    assert.equal(report.summary.cost, 249_270_000);
    assert.equal(report.summary.impressions, 6_028_081);
    assert.equal(report.summary.clicks, 87_607);
    assert.equal(report.summary.conversions, 2_782);
    assert.equal(report.summary.ctr, 0.014533);
    assert.equal(report.summary.cpc, 2845.32);
    assert.equal(report.summary.cpa, 89601.01);
    assert.equal(report.summary.cvr, 0.031755);
    assert.equal(report.summary.records_count, 40);
    assert.equal(report.summary.analyzed_count, 40);
    assert.equal(report.summary.unanalyzed_count, 0);
    assert.equal(report.summary.normal_count, 37);
    assert.equal(report.summary.anomalies_count, 3);
    assert.equal(report.summary.open_anomalies, 2);
    assert.deepEqual(report.summary.by_severity, { low: 1, medium: 1, high: 1 });
    assert.deepEqual(report.summary.follow_up_counts, { new: 1, reviewing: 1, done: 1 });
    assert.equal(report.series.length, 40);
    assert.equal(report.series[0].date, '2026-11-11');
    assert.equal(report.series.at(-1)?.date, '2026-12-20');
    assert.ok(report.series.every((row) => row.detection !== null));
    assert.deepEqual(
      report.anomalies.map((item) => [item.date, item.severity, item.follow_up_status]),
      [
        ['2026-12-12', 'high', 'new'],
        ['2026-11-29', 'medium', 'reviewing'],
        ['2026-11-19', 'low', 'done'],
      ],
    );
    assert.ok(report.anomalies.every((item) => item.campaign_name === 'Gen Z Discovery Push'));
    assert.deepEqual(report.analysis, {
      model: 'IsolationForest',
      last_analyzed_at: '2026-12-20T21:00:00+00:00',
      last_analyzed_by_name: 'Alya Putri',
    });
  });

  it('laporan per kampanye mendukung filter tanggal, validasi, dan data belum dianalisis', async () => {
    await loginAs('staff');
    const sliced = await api.campaignReport(ALWAYS_ON_ID, {
      from: '2026-12-01',
      to: '2026-12-10',
    });
    assert.deepEqual(sliced.period, { from: '2026-12-01', to: '2026-12-10' });
    assert.equal(sliced.series.length, 10);
    assert.ok(sliced.series.every((row) => row.date >= '2026-12-01' && row.date <= '2026-12-10'));
    assert.equal(sliced.summary.records_count, 10);
    assert.equal(sliced.summary.anomalies_count, 1);
    assert.equal(sliced.anomalies[0].date, '2026-12-02');

    const onlyFrom = await api.campaignReport(ALWAYS_ON_ID, { from: '2026-12-15' });
    assert.equal(onlyFrom.period.from, '2026-12-15');
    assert.equal(onlyFrom.period.to, '2026-12-20');
    assert.equal(onlyFrom.series.length, 6);

    await expectApiError(api.campaignReport('tidak-ada', {}), 404, 'campaign_not_found');
    const badDate = await expectApiError(
      api.campaignReport(ALWAYS_ON_ID, { from: '2026-13-01' }),
      422,
      'validation_error',
    );
    assert.ok(badDate.fields.from);
    const reversed = await expectApiError(
      api.campaignReport(ALWAYS_ON_ID, { from: '2026-12-20', to: '2026-12-01' }),
      422,
      'invalid_date_range',
    );
    assert.ok(reversed.fields.date_from);

    // Kampanye baru tanpa hasil analisis menampilkan status belum dianalisis.
    await loginAs('admin');
    const campaign = await createTestCampaign();
    await loginAs('staff');
    await addSeries(campaign.id, { days: 3 });
    const fresh = await api.campaignReport(campaign.id, {});
    assert.equal(fresh.summary.records_count, 3);
    assert.equal(fresh.summary.analyzed_count, 0);
    assert.equal(fresh.summary.unanalyzed_count, 3);
    assert.equal(fresh.summary.anomalies_count, 0);
    assert.ok(fresh.series.every((row) => row.detection === null));
    assert.deepEqual(fresh.analysis, {
      model: 'IsolationForest',
      last_analyzed_at: null,
      last_analyzed_by_name: null,
    });

    const downloads = installDownloadStub();
    await api.exportCampaignReport(campaign.id, {});
    const download = lastDownload(downloads);
    assert.match(download.filename, /^laporan-kampanye-/);
    const text = await textOf(download.blob);
    const lines = text.trim().split('\n');
    assert.match(lines[0], /^tanggal,biaya_rp,impresi,klik,konversi,/);
    assert.equal(lines.length, 4);
    assert.ok(lines.slice(1).every((line) => line.includes('Belum dianalisis')));
  });

  it('ekspor laporan kampanye seed memuat anomali, saran, tindak lanjut, dan catatan', async () => {
    await loginAs('staff');
    const downloads = installDownloadStub();
    await api.exportCampaignReport(GEN_Z_ID, {});
    const download = lastDownload(downloads);
    assert.equal(download.filename, 'laporan-kampanye-534a0ff1-2026-11-11-2026-12-20.csv');
    const text = await textOf(download.blob);
    const lines = text.trim().split('\n');
    assert.equal(lines.length, 41);
    assert.match(lines[0], /status_anomali,skor_anomali,tingkat_keparahan,alasan,saran_evaluasi,status_tindak_lanjut,catatan_tindak_lanjut,dianalisis_pada$/);
    const anomalyLines = lines.filter((line) => line.includes(',Ya,'));
    assert.equal(anomalyLines.length, 3);
    assert.ok(anomalyLines.some((line) => line.includes('Selesai') && line.includes('2026-12-20T21:00:00+00:00')));
    assert.ok(lines.some((line) => line.includes(',Tidak,')));

    await expectApiError(api.exportCampaignReport('tidak-ada', {}), 404, 'campaign_not_found');
  });

  it('metadata opsi form dan periode data seed akurat', async () => {
    await loginAs('staff');
    const meta = await api.metaOptions();
    assert.deepEqual(meta.channels, ['Google Ads', 'Meta Ads', 'YouTube Ads', 'TikTok Ads', 'Lainnya']);
    assert.deepEqual(meta.clients, [
      'Aksara Living',
      'Nusantara Retail',
      'Rasa Lokal',
      'Sinar Kopi Nusantara',
    ]);
    assert.deepEqual(meta.limits, { min_analysis_days: 14 });
    assert.deepEqual(meta.data_period, { min_date: '2026-10-22', max_date: '2026-12-20' });
    assert.equal(meta.campaigns.length, 10);
    assert.deepEqual(
      meta.campaigns.slice(0, 8).map((item) => item.name),
      [
        'Always-On Performance Q4',
        'Brand Video Boost',
        'Gen Z Discovery Push',
        'High-Intent Search',
        'Retargeting Cart Recovery',
        'Search Demand Capture',
        'Short Video Awareness',
        'Year-End Sale Conversion',
      ],
    );
    assert.ok(meta.campaigns.slice(0, 8).every((item) => item.status === 'active'));
    assert.deepEqual(
      meta.campaigns.slice(8).map((item) => item.name),
      ['Festival Campaign', 'Mid-Season Promo'],
    );
    assert.ok(meta.campaigns.slice(8).every((item) => item.status === 'finished'));
    const alwaysOn = meta.campaigns.find((item) => item.id === ALWAYS_ON_ID);
    assert.equal(alwaysOn?.data_days, 60);
    assert.equal(alwaysOn?.monitoring_status, 'anomaly');
    const genZ = meta.campaigns.find((item) => item.id === GEN_Z_ID);
    assert.equal(genZ?.data_days, 40);
    const festival = meta.campaigns.find((item) => item.name === 'Festival Campaign');
    assert.equal(festival?.data_days, 35);
    const midSeason = meta.campaigns.find((item) => item.name === 'Mid-Season Promo');
    assert.equal(midSeason?.data_days, 32);
    assert.equal(midSeason?.status_label, 'Selesai');

    clearStoredAuth();
    await expectApiError(api.metaOptions(), 401, 'not_authenticated');
  });

  it('evaluasi model AI sesuai dataset simulasi dan target recall', async () => {
    await loginAs('staff');
    const evaluation = await api.modelEvaluation();
    assert.equal(evaluation.model.name, 'IsolationForest');
    assert.equal(evaluation.model.library, 'TypeScript (port IsolationForest scikit-learn)');
    assert.equal(evaluation.model.n_estimators, 100);
    assert.equal(evaluation.model.contamination, 0.07);
    assert.equal(evaluation.model.random_state, 42);
    assert.equal(evaluation.model.min_days, 14);
    assert.equal(evaluation.model.scaling, 'StandardScaler');
    assert.equal(evaluation.model.features.length, 10);
    assert.deepEqual(evaluation.overall, {
      tp: 28,
      fp: 9,
      fn: 0,
      tn: 418,
      precision: 0.7568,
      recall: 1,
      f1: 0.8615,
      accuracy: 0.9802,
    });
    assert.deepEqual(evaluation.target, { recall_min: 0.8, passed: true });
    assert.equal(evaluation.dataset.campaigns, 10);
    assert.equal(evaluation.dataset.records, 455);
    assert.equal(evaluation.dataset.injected_anomalies, 28);
    assert.equal(evaluation.dataset.anomaly_rate, 0.0615);
    assert.equal(evaluation.per_anomaly_type.length, 4);
    for (const row of evaluation.per_anomaly_type) {
      assert.equal(row.injected, 7);
      assert.equal(row.detected, 7);
      assert.equal(row.recall, 1);
    }
    assert.deepEqual(
      evaluation.per_channel.map((row) => [row.channel, row.injected, row.detected, row.recall]),
      [
        ['Google Ads', 11, 11, 1],
        ['Meta Ads', 8, 8, 1],
        ['TikTok Ads', 4, 4, 1],
        ['YouTube Ads', 5, 5, 1],
      ],
    );
    assert.equal(evaluation.false_positives.length, 9);
    assert.equal(evaluation.false_negatives.length, 0);
    assert.equal(evaluation.per_campaign.length, 10);

    // Pemanggilan berulang deterministik (kecuali cap waktu pembuatan).
    const again = await api.modelEvaluation();
    assert.deepEqual({ ...again, generated_at: '' }, { ...evaluation, generated_at: '' });
    assert.ok(!Number.isNaN(Date.parse(evaluation.generated_at)));
  });
});
