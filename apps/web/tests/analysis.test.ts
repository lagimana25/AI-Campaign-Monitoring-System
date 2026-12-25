import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { api, clearStoredAuth } from '../src/lib/api.ts';
import { loadDb, saveDb } from '../src/lib/local/db.ts';
import {
  addSeries,
  createTestCampaign,
  expectApiError,
  loginAs,
  resetTestState,
  STRONG_ANOMALY,
} from './helpers.ts';

const NORMAL_REASON = 'Pola performa masih dalam rentang normal.';

async function campaignWithSeries(days: number, anomalies: Record<number, typeof STRONG_ANOMALY> = {}) {
  await loginAs('admin');
  const campaign = await createTestCampaign();
  await loginAs('staff');
  await addSeries(campaign.id, { days, anomalies });
  return campaign;
}

describe('Analisis AI Isolation Forest, validasi, dan penulisan hasil deteksi', () => {
  beforeEach(() => {
    resetTestState();
  });

  it('kampanye dengan kurang dari 14 hari dilaporkan data belum cukup tanpa menulis deteksi', async () => {
    const campaign = await campaignWithSeries(10);
    const response = await api.runAnalysis({ campaign_ids: [campaign.id] });
    assert.deepEqual(response.period, { date_from: null, date_to: null });
    assert.deepEqual(response.analyzed_by, {
      id: response.analyzed_by.id,
      full_name: 'Alya Putri',
      role: 'marketing_staff',
    });
    assert.deepEqual(response.totals, {
      campaigns_requested: 1,
      campaigns_analyzed: 0,
      campaigns_insufficient: 1,
      records_analyzed: 0,
      anomalies_found: 0,
    });
    assert.match(response.message, /0 baris diproses, 0 anomali ditemukan/);
    const result = response.campaigns[0];
    assert.equal(result.status, 'insufficient_data');
    assert.equal(result.status_label, 'Data Belum Cukup');
    assert.equal(result.days_analyzed, 10);
    assert.equal(result.minimum_days, 14);
    assert.equal(result.records_analyzed, 0);
    assert.equal(result.records_in_range, 10);
    assert.equal(result.anomalies_found, 0);
    assert.deepEqual(result.by_severity, { low: 0, medium: 0, high: 0 });
    assert.deepEqual(result.anomalies, []);
    assert.equal(
      result.message,
      'Data belum cukup: tersedia 10 hari, minimal 14 hari untuk analisis.',
    );
    assert.equal(result.model, undefined);

    const detail = await api.campaign(campaign.id);
    assert.equal(detail.campaign.monitoring_status, 'insufficient_data');
    assert.equal(detail.campaign.detection_count, 0);
    assert.equal(detail.anomalies.length, 0);
    assert.ok(detail.series.every((row) => row.detection === null));

    // Pesan berbeda saat analisis dibatasi rentang tanggal.
    const ranged = await api.runAnalysis({
      campaign_ids: [campaign.id],
      date_from: '2026-01-01',
      date_to: '2026-01-10',
    });
    assert.match(ranged.campaigns[0].message ?? '', /pada rentang yang dipilih/);
    assert.deepEqual(ranged.period, { date_from: '2026-01-01', date_to: '2026-01-10' });
  });

  it('analisis 30 hari mendeteksi anomali kuat, menyimpan semua hasil, dan memperbarui status', async () => {
    const campaign = await campaignWithSeries(30, { 24: STRONG_ANOMALY });
    const response = await api.runAnalysis({ campaign_ids: [campaign.id] });
    assert.deepEqual(response.totals, {
      campaigns_requested: 1,
      campaigns_analyzed: 1,
      campaigns_insufficient: 0,
      records_analyzed: 30,
      anomalies_found: response.campaigns[0].anomalies_found,
    });
    assert.ok(response.totals.anomalies_found >= 1);
    assert.match(response.message, /^Analisis selesai: 30 baris diproses, \d+ anomali ditemukan\.$/);

    const result = response.campaigns[0];
    assert.equal(result.status, 'analyzed');
    assert.equal(result.status_label, 'Selesai Dianalisis');
    assert.equal(result.days_analyzed, 30);
    assert.equal(result.records_analyzed, 30);
    assert.equal(result.records_in_range, 30);
    assert.equal(result.minimum_days, 14);
    assert.equal(result.anomalies.length, result.anomalies_found);
    const severityTotal =
      result.by_severity.low + result.by_severity.medium + result.by_severity.high;
    assert.equal(severityTotal, result.anomalies_found);
    for (const key of ['low', 'medium', 'high'] as const) {
      assert.equal(
        result.by_severity[key],
        result.anomalies.filter((item) => item.severity === key).length,
      );
    }
    assert.equal(result.model?.name, 'IsolationForest');
    assert.equal(result.model?.library, 'scikit-learn');
    assert.equal(result.model?.n_estimators, 100);
    assert.equal(result.model?.contamination, 0.07);
    assert.equal(result.model?.random_state, 42);
    assert.equal(result.model?.scaling, 'StandardScaler');
    assert.equal((result.model?.features as string[]).length, 10);
    assert.equal(typeof result.model?.high_threshold, 'number');
    assert.equal(typeof result.model?.medium_threshold, 'number');

    const results = result.results ?? [];
    assert.equal(results.length, 30);
    assert.equal(results.filter((item) => item.is_anomaly).length, result.anomalies_found);
    const normalRow = results.find((item) => !item.is_anomaly);
    assert.ok(normalRow);
    assert.equal(normalRow.reason, NORMAL_REASON);
    assert.match(normalRow.recommendation, /pemantauan rutin/i);
    assert.equal(normalRow.severity_label, 'Rendah');
    assert.equal(normalRow.follow_up_status, 'new');
    assert.equal(normalRow.follow_up_label, 'Baru');
    assert.equal(normalRow.follow_up_note, null);
    assert.equal(normalRow.analyzed_by_name, 'Alya Putri');
    assert.equal(normalRow.analyzed_at, response.analyzed_at);

    for (const item of result.results ?? []) {
      assert.ok(['low', 'medium', 'high'].includes(item.severity));
      assert.ok(item.reason.length > 0);
      assert.ok(item.recommendation.length > 0);
      assert.ok(['Rendah', 'Sedang', 'Tinggi'].includes(item.severity_label));
      assert.equal(item.campaign_id, campaign.id);
      assert.equal(item.campaign_name, campaign.name);
      assert.equal(item.analyzed_by, response.analyzed_by.id);
    }

    // Anomali terurut tanggal terbaru lebih dulu.
    for (let index = 1; index < result.anomalies.length; index += 1) {
      assert.ok(result.anomalies[index - 1].date >= result.anomalies[index].date);
    }
    const strong = result.anomalies.find((item) => item.date === '2026-01-25');
    assert.ok(strong, 'Anomali kuat pada 2026-01-25 harus terdeteksi');
    assert.equal(strong.is_anomaly, true);
    assert.ok(strong.severity === 'high' || strong.severity === 'medium');

    // Tersimpan di database dan terlihat melalui endpoint detail & daftar deteksi.
    const detail = await api.campaign(campaign.id);
    assert.equal(detail.campaign.monitoring_status, 'anomaly');
    assert.equal(detail.campaign.monitoring_status_label, 'Anomali');
    assert.equal(detail.campaign.detection_count, 30);
    assert.equal(detail.campaign.anomaly_count, result.anomalies_found);
    assert.equal(detail.campaign.open_anomaly_count, result.anomalies_found);
    assert.equal(detail.anomalies.length, result.anomalies_found);
    assert.equal(detail.series.length, 30);
    assert.ok(detail.series.every((row) => row.detection !== null));

    const listed = await api.detections({ campaign_id: campaign.id, only_anomalies: false, limit: 100 });
    assert.equal(listed.count, 30);
    const listedAnomalies = await api.detections({ campaign_id: campaign.id });
    assert.equal(listedAnomalies.count, result.anomalies_found);
  });

  it('analisis ulang menimpa hasil lama kampanye dan mengatur ulang tindak lanjut', async () => {
    const campaign = await campaignWithSeries(30, { 24: STRONG_ANOMALY });
    const first = await api.runAnalysis({ campaign_ids: [campaign.id] });
    const firstResult = first.campaigns[0];
    const firstIds = (firstResult.results ?? []).map((item) => item.id).sort();
    assert.ok(firstResult.anomalies.length > 0);

    const target = firstResult.anomalies[0];
    await api.updateFollowUp(target.id, {
      follow_up_status: 'done',
      follow_up_note: 'Sudah ditindaklanjuti.',
    });
    const beforeRerun = await api.detections({ campaign_id: campaign.id, follow_up_status: 'done' });
    assert.equal(beforeRerun.count, 1);

    const second = await api.runAnalysis({ campaign_ids: [campaign.id] });
    const secondResult = second.campaigns[0];
    const secondIds = (secondResult.results ?? []).map((item) => item.id).sort();
    assert.equal(secondIds.length, 30);
    assert.notDeepEqual(secondIds, firstIds);
    assert.equal(
      secondIds.filter((id) => firstIds.includes(id)).length,
      0,
      'ID deteksi lama harus diganti setelah analisis ulang',
    );
    assert.equal(secondResult.anomalies_found, firstResult.anomalies_found);
    assert.ok(
      (secondResult.results ?? []).every(
        (item) => item.follow_up_status === 'new' && item.follow_up_note === null,
      ),
    );

    const db = loadDb();
    const stored = db.detection_results.filter((row) => row.campaign_id === campaign.id);
    assert.equal(stored.length, 30);
    assert.ok(stored.every((row) => row.follow_up_status === 'new' && row.follow_up_note === null));
  });

  it('analisis rentang tanggal hanya menulis ulang deteksi di dalam rentang', async () => {
    const campaign = await campaignWithSeries(30, { 24: STRONG_ANOMALY });
    const full = await api.runAnalysis({ campaign_ids: [campaign.id] });
    const fullByRecord = new Map((full.campaigns[0].results ?? []).map((item) => [item.record_id, item]));
    const detailBefore = await api.campaign(campaign.id);
    const inRangeIds = new Set(
      detailBefore.series
        .filter((row) => row.date >= '2026-01-15' && row.date <= '2026-01-31')
        .map((row) => row.record_id),
    );
    assert.equal(inRangeIds.size, 16);

    const partial = await api.runAnalysis({
      campaign_ids: [campaign.id],
      date_from: '2026-01-15',
      date_to: '2026-01-31',
    });
    assert.deepEqual(partial.period, { date_from: '2026-01-15', date_to: '2026-01-31' });
    const result = partial.campaigns[0];
    assert.equal(result.status, 'analyzed');
    assert.equal(result.days_analyzed, 16);
    assert.equal(result.records_analyzed, 16);
    assert.equal(result.records_in_range, 16);
    assert.equal(result.results?.length, 16);
    assert.ok((result.results ?? []).every((item) => inRangeIds.has(item.record_id)));

    const stored = loadDb().detection_results.filter((row) => row.campaign_id === campaign.id);
    assert.equal(stored.length, 30);
    const storedByRecord = new Map(stored.map((row) => [row.record_id, row]));
    for (const recordId of storedByRecord.keys()) {
      const previous = fullByRecord.get(recordId);
      assert.ok(previous);
      if (inRangeIds.has(recordId)) {
        assert.notEqual(storedByRecord.get(recordId)?.id, previous.id);
      } else {
        assert.equal(storedByRecord.get(recordId)?.id, previous.id);
      }
    }

    // Rentang di bawah 14 hari tidak menghapus hasil sebelumnya.
    const shortRange = await api.runAnalysis({
      campaign_ids: [campaign.id],
      date_from: '2026-01-25',
      date_to: '2026-01-31',
    });
    assert.equal(shortRange.campaigns[0].status, 'insufficient_data');
    assert.equal(shortRange.campaigns[0].records_in_range, 6);
    assert.equal(
      loadDb().detection_results.filter((row) => row.campaign_id === campaign.id).length,
      30,
    );
  });

  it('mode semua kampanye, urutan kampanye, dan deduplikasi ID', async () => {
    await loginAs('admin');
    const beta = await createTestCampaign({ name: 'Kampanye Beta', client_name: 'Klien Beta' });
    const alpha = await createTestCampaign({ name: 'Kampanye Alpha', client_name: 'Klien Alfa' });
    await loginAs('staff');
    await addSeries(beta.id, { days: 15 });
    await addSeries(alpha.id, { days: 15 });

    // Kosongkan database selain dua kampanye uji agar analisis ringan dan terisolasi.
    const db = loadDb();
    db.campaigns = db.campaigns.filter((item) => item.id === beta.id || item.id === alpha.id);
    const keep = new Set([beta.id, alpha.id]);
    db.performance_records = db.performance_records.filter((row) => keep.has(row.campaign_id));
    db.detection_results = db.detection_results.filter((row) => keep.has(row.campaign_id));
    saveDb(db);

    const all = await api.runAnalysis({ all_campaigns: true });
    assert.deepEqual(
      all.campaigns.map((item) => item.campaign_name),
      ['Kampanye Alpha', 'Kampanye Beta'],
    );
    const found = all.campaigns.reduce((sum, item) => sum + item.anomalies_found, 0);
    assert.deepEqual(all.totals, {
      campaigns_requested: 2,
      campaigns_analyzed: 2,
      campaigns_insufficient: 0,
      records_analyzed: 30,
      anomalies_found: found,
    });
    for (const item of all.campaigns) {
      assert.equal(
        item.by_severity.low + item.by_severity.medium + item.by_severity.high,
        item.anomalies_found,
      );
    }
    assert.equal(loadDb().detection_results.length, 30);

    const deduped = await api.runAnalysis({
      campaign_ids: [alpha.id, ` ${alpha.id} `, alpha.id],
    });
    assert.equal(deduped.totals.campaigns_requested, 1);
    assert.equal(deduped.campaigns[0].campaign_id, alpha.id);
  });

  it('validasi payload, kampanye tidak ditemukan, database kosong, dan RBAC', async () => {
    await loginAs('admin');
    await expectApiError(
      api.runAnalysis({ campaign_ids: [] }),
      403,
      'forbidden',
    );
    clearStoredAuth();
    await expectApiError(
      api.runAnalysis({ campaign_ids: [] }),
      401,
      'not_authenticated',
    );

    await loginAs('staff');
    const empty = await expectApiError(api.runAnalysis({}), 422, 'validation_error');
    assert.equal(empty.fields.form, 'Pilih minimal satu kampanye untuk dianalisis.');

    const notArray = await expectApiError(
      api.runAnalysis({ campaign_ids: 'abc' }),
      422,
      'validation_error',
    );
    assert.equal(notArray.fields.campaign_ids, 'Nilai tidak valid.');

    const badItem = await expectApiError(
      api.runAnalysis({ campaign_ids: [123] }),
      422,
      'validation_error',
    );
    assert.equal(badItem.fields['campaign_ids.0'], 'Nilai tidak valid.');

    const badBoolean = await expectApiError(
      api.runAnalysis({ campaign_ids: [], all_campaigns: 'mungkin' }),
      422,
      'validation_error',
    );
    assert.ok(badBoolean.fields.all_campaigns);

    const badDate = await expectApiError(
      api.runAnalysis({ all_campaigns: true, date_from: '2026-02-30', date_to: 'x' }),
      422,
      'validation_error',
    );
    assert.ok(badDate.fields.date_from);
    assert.ok(badDate.fields.date_to);

    const reversed = await expectApiError(
      api.runAnalysis({ all_campaigns: true, date_from: '2026-02-10', date_to: '2026-02-01' }),
      422,
      'validation_error',
    );
    assert.equal(reversed.fields.form, 'Tanggal akhir rentang tidak boleh sebelum tanggal awal.');

    const missing = await expectApiError(
      api.runAnalysis({ campaign_ids: ['tidak-ada'] }),
      404,
      'campaign_not_found',
    );
    assert.match(missing.message, /tidak ditemukan/);

    const db = loadDb();
    db.campaigns = [];
    db.performance_records = [];
    db.detection_results = [];
    saveDb(db);
    const noCampaigns = await expectApiError(
      api.runAnalysis({ all_campaigns: true }),
      422,
      'no_campaigns',
    );
    assert.match(noCampaigns.message, /Belum ada kampanye/);
  });
});
