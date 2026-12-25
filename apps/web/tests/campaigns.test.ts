import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { api } from '../src/lib/api.ts';
import {
  addSeries,
  createTestCampaign,
  expectApiError,
  loginAs,
  resetTestState,
  STRONG_ANOMALY,
} from './helpers.ts';

describe('CRUD kampanye, validasi, filter, dan hapus berantai', () => {
  beforeEach(() => {
    resetTestState();
  });

  it('seed demo berisi 10 kampanye dan daftar mendukung filter/pencarian', async () => {
    await loginAs('staff');
    const listing = await api.campaigns({});
    assert.equal(listing.total, 10);
    assert.equal(listing.campaigns.length, 10);
    // Urutan: anomali lebih dulu, lalu aktif, lalu normal.
    assert.equal(listing.campaigns[0].monitoring_status, 'anomaly');
    assert.equal(listing.campaigns[0].name, 'Always-On Performance Q4');
    assert.equal(
      listing.campaigns.slice(0, 7).every((item) => item.monitoring_status === 'anomaly'),
      true,
    );
    assert.deepEqual(
      listing.campaigns.slice(7).map((item) => item.monitoring_status),
      ['normal', 'normal', 'normal'],
    );

    const tiktok = await api.campaigns({ channel: 'TikTok Ads' });
    assert.deepEqual(
      tiktok.campaigns.map((item) => item.name).sort(),
      ['Festival Campaign', 'Gen Z Discovery Push'],
    );

    const finished = await api.campaigns({ status: 'finished' });
    assert.deepEqual(
      finished.campaigns.map((item) => item.name).sort(),
      ['Festival Campaign', 'Mid-Season Promo'],
    );

    const searchName = await api.campaigns({ search: 'always' });
    assert.equal(searchName.total, 1);
    assert.equal(searchName.campaigns[0].name, 'Always-On Performance Q4');

    const searchClient = await api.campaigns({ search: 'Nusantara Retail' });
    assert.equal(searchClient.total, 2);

    const all = await api.campaigns({ channel: 'all', status: 'all', search: '  ' });
    assert.equal(all.total, 10);

    const badChannel = await expectApiError(api.campaigns({ channel: 'TV' }), 422, 'invalid_channel');
    assert.ok(badChannel.fields.channel);
    await expectApiError(api.campaigns({ status: 'draft' }), 422, 'invalid_status');
  });

  it('Admin dapat membuat kampanye baru dengan status awal belum dianalisis', async () => {
    await loginAs('admin');
    const response = await api.createCampaign({
      name: '  Kampanye Alfa  ',
      client_name: '  Klien Satu  ',
      channel: 'Google Ads',
      start_date: '2026-01-01',
      end_date: '2026-03-31',
      total_budget: 500_000_000,
      status: 'active',
    });
    assert.equal(response.message, 'Kampanye berhasil ditambahkan.');
    const campaign = response.campaign;
    assert.equal(campaign.name, 'Kampanye Alfa');
    assert.equal(campaign.client_name, 'Klien Satu');
    assert.equal(campaign.status, 'active');
    assert.equal(campaign.status_label, 'Aktif');
    assert.equal(campaign.monitoring_status, 'not_analyzed');
    assert.equal(campaign.monitoring_status_label, 'Belum Dianalisis');
    assert.equal(campaign.data_days, 0);
    assert.equal(campaign.detection_count, 0);
    assert.equal(campaign.created_by_name, 'Rina Wulandari');
    assert.equal(campaign.first_data_date, null);
    assert.equal(campaign.last_analyzed_at, null);

    const listing = await api.campaigns({ search: 'alfa' });
    assert.equal(listing.total, 1);
    assert.equal(listing.campaigns[0].id, campaign.id);
  });

  it('status default aktif dan validasi field kampanye berbahasa Indonesia', async () => {
    await loginAs('admin');
    const defaults = await api.createCampaign({
      name: 'Kampanye Default',
      client_name: 'Klien Default',
      channel: 'Lainnya',
      start_date: '2026-01-01',
      end_date: '2026-01-01',
      total_budget: 1,
      status: undefined as never,
    });
    assert.equal(defaults.campaign.status, 'active');

    const reversed = await expectApiError(
      api.createCampaign({
        name: 'Kampanye Valid',
        client_name: 'Klien Valid',
        channel: 'Google Ads',
        start_date: '2026-03-10',
        end_date: '2026-03-01',
        total_budget: 1_000,
        status: 'active',
      }),
      422,
      'validation_error',
    );
    assert.match(reversed.message, /Tanggal selesai/);
    assert.ok(reversed.fields.end_date);
    assert.ok(reversed.fields.form);

    const zeroBudget = await expectApiError(
      api.createCampaign({
        name: 'Kampanye Valid',
        client_name: 'Klien Valid',
        channel: 'Google Ads',
        start_date: '2026-03-01',
        end_date: '2026-03-10',
        total_budget: 0,
        status: 'active',
      }),
      422,
      'validation_error',
    );
    assert.match(zeroBudget.fields.total_budget, /lebih dari 0/);

    const badChannel = await expectApiError(
      api.createCampaign({
        name: 'Kampanye Valid',
        client_name: 'Klien Valid',
        channel: 'TV Nasional',
        start_date: '2026-03-01',
        end_date: '2026-03-10',
        total_budget: 1_000,
        status: 'active',
      }),
      422,
      'validation_error',
    );
    assert.equal(badChannel.fields.channel, 'Pilihan tidak valid.');

    const shortName = await expectApiError(
      api.createCampaign({
        name: 'AB',
        client_name: 'K',
        channel: 'Google Ads',
        start_date: '2026-03-01',
        end_date: '2026-03-10',
        total_budget: 1_000,
        status: 'active',
      }),
      422,
      'validation_error',
    );
    assert.ok(shortName.fields.name);
    assert.ok(shortName.fields.client_name);

    const missing = await expectApiError(
      api.createCampaign({
        name: 'Kampanye Valid',
        client_name: 'Klien Valid',
        channel: 'Google Ads',
        start_date: '2026-03-01',
        end_date: '2026-03-10',
      } as never),
      422,
      'validation_error',
    );
    assert.equal(missing.fields.total_budget, 'Kolom ini wajib diisi.');

    const invalidDate = await expectApiError(
      api.createCampaign({
        name: 'Kampanye Valid',
        client_name: 'Klien Valid',
        channel: 'Google Ads',
        start_date: '2026-02-30',
        end_date: '2026-03-10',
        total_budget: 1_000,
        status: 'active',
      }),
      422,
      'validation_error',
    );
    assert.match(invalidDate.fields.start_date, /tanggal yang valid/i);
  });

  it('nama kampanye unik per klien tanpa membedakan huruf besar/kecil', async () => {
    await loginAs('admin');
    await createTestCampaign({ name: 'Promo Akhir Tahun', client_name: 'Nusantara Retail' });
    const duplicate = await expectApiError(
      api.createCampaign({
        name: 'promo akhir tahun',
        client_name: 'nusantara retail',
        channel: 'Meta Ads',
        start_date: '2026-02-01',
        end_date: '2026-03-01',
        total_budget: 100_000_000,
        status: 'active',
      }),
      409,
      'campaign_exists',
    );
    assert.match(duplicate.message, /sudah ada/i);
    assert.ok(duplicate.fields.name);

    // Nama sama untuk klien berbeda diperbolehkan.
    await createTestCampaign({ name: 'Promo Akhir Tahun', client_name: 'Klien Berbeda' });

    const other = await createTestCampaign({ name: 'Kampanye Lain', client_name: 'Nusantara Retail' });
    const conflict = await expectApiError(
      api.updateCampaign(other.id, {
        name: 'PROMO AKHIR TAHUN',
        client_name: 'Nusantara Retail',
      }),
      409,
      'campaign_exists',
    );
    assert.equal(conflict.code, 'campaign_exists');
  });

  it('Admin dapat memperbarui kampanye dan menolak perubahan kosong/rentang terbalik', async () => {
    await loginAs('admin');
    const campaign = await createTestCampaign();
    const updated = await api.updateCampaign(campaign.id, {
      name: 'Kampanye Alfa Revisi',
      total_budget: 750_000_000,
      status: 'finished',
      channel: 'YouTube Ads',
    });
    assert.equal(updated.message, 'Kampanye berhasil diperbarui.');
    assert.equal(updated.campaign.name, 'Kampanye Alfa Revisi');
    assert.equal(updated.campaign.total_budget, 750_000_000);
    assert.equal(updated.campaign.status, 'finished');
    assert.equal(updated.campaign.status_label, 'Selesai');
    assert.equal(updated.campaign.channel, 'YouTube Ads');

    await expectApiError(api.updateCampaign(campaign.id, {}), 422, 'empty_update');

    const badRange = await expectApiError(
      api.updateCampaign(campaign.id, { end_date: '2025-12-31' }),
      422,
      'validation_error',
    );
    assert.match(badRange.message, /Tanggal selesai/);
    assert.ok(badRange.fields.end_date);

    const invalid = await expectApiError(
      api.updateCampaign(campaign.id, { total_budget: -5, channel: 'Radio', name: 'X' }),
      422,
      'validation_error',
    );
    assert.ok(invalid.fields.total_budget);
    assert.ok(invalid.fields.channel);
    assert.ok(invalid.fields.name);

    await expectApiError(api.updateCampaign('tidak-ada', { name: 'Nama Baru' }), 404, 'campaign_not_found');
    await expectApiError(api.campaign('tidak-ada'), 404, 'campaign_not_found');

    // Nilai null/undefined dianggap tidak diubah sehingga tidak ada perubahan.
    await expectApiError(
      api.updateCampaign(campaign.id, {
        status: null as never,
        total_budget: undefined,
      }),
      422,
      'empty_update',
    );
  });

  it('detail kampanye memuat ringkasan metrik, deret harian, dan status data belum cukup', async () => {
    await loginAs('admin');
    const campaign = await createTestCampaign({ total_budget: 10_000_000 });
    await loginAs('staff');
    const records = await addSeries(campaign.id, { days: 3 });
    const detail = await api.campaign(campaign.id);
    assert.equal(detail.series.length, 3);
    assert.deepEqual(detail.anomalies, []);
    assert.ok(detail.series[0].date < detail.series[1].date);
    const expectedCost = Math.round(records.reduce((sum, row) => sum + row.cost, 0) * 100) / 100;
    assert.equal(detail.summary.cost, expectedCost);
    assert.equal(detail.summary.records_count, 3);
    assert.equal(
      detail.summary.budget_used_pct,
      Math.round((expectedCost / 10_000_000) * 100 * 10) / 10,
    );
    assert.equal(
      detail.summary.budget_remaining,
      Math.round((10_000_000 - expectedCost) * 100) / 100,
    );
    assert.deepEqual(detail.summary.anomalies_by_severity, { low: 0, medium: 0, high: 0 });
    assert.equal(detail.campaign.monitoring_status, 'insufficient_data');
    assert.equal(detail.campaign.monitoring_status_label, 'Data Belum Cukup');
    assert.equal(detail.campaign.first_data_date, records[0].date);
    assert.equal(detail.campaign.last_data_date, records[2].date);
  });

  it('detail kampanye seed berisi deret lengkap dan anomali terurut terbaru lebih dulu', async () => {
    await loginAs('staff');
    const detail = await api.campaign('257cd1ea-963c-5867-9ec5-220445a1eea9');
    assert.equal(detail.campaign.name, 'Always-On Performance Q4');
    assert.equal(detail.series.length, 60);
    assert.equal(detail.summary.records_count, 60);
    assert.equal(detail.anomalies.length, 5);
    assert.equal(detail.campaign.anomaly_count, 5);
    assert.equal(detail.campaign.open_anomaly_count, 2);
    for (let index = 1; index < detail.anomalies.length; index += 1) {
      assert.ok(detail.anomalies[index - 1].date >= detail.anomalies[index].date);
    }
    const anomalyWithDetection = detail.series.filter((point) => point.detection?.is_anomaly);
    assert.equal(anomalyWithDetection.length, 5);
    const normalPoint = detail.series.find((point) => point.detection?.is_anomaly === false);
    assert.ok(normalPoint);
    assert.equal(normalPoint.detection?.reason, 'Pola performa masih dalam rentang normal.');
  });

  it('menghapus kampanye menghapus data performa dan deteksi secara berantai', async () => {
    await loginAs('admin');
    const campaign = await createTestCampaign();
    await loginAs('staff');
    await addSeries(campaign.id, { days: 16, anomalies: { 14: STRONG_ANOMALY } });
    const run = await api.runAnalysis({ campaign_ids: [campaign.id], all_campaigns: false });
    assert.equal(run.campaigns[0].status, 'analyzed');
    assert.equal(run.campaigns[0].results?.length, 16);
    const analyzedIds = new Set((run.campaigns[0].results ?? []).map((item) => item.id));
    assert.equal(analyzedIds.size, 16);

    await loginAs('admin');
    const deleted = await api.deleteCampaign(campaign.id);
    assert.equal(deleted.deleted_id, campaign.id);
    assert.equal(deleted.deleted_performance_rows, 16);
    assert.equal(deleted.deleted_detection_rows, 16);
    assert.match(deleted.message, /16 data performa/);
    assert.match(deleted.message, /16 hasil deteksi/);

    await expectApiError(api.campaign(campaign.id), 404, 'campaign_not_found');
    await expectApiError(api.deleteCampaign(campaign.id), 404, 'campaign_not_found');

    const detections = await api.detections({ only_anomalies: false, limit: 1000 });
    assert.equal(
      detections.detections.some((item) => item.campaign_id === campaign.id),
      false,
    );
    assert.equal(detections.count, 455);
  });
});
