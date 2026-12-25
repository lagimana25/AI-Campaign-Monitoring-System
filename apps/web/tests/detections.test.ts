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

const ALWAYS_ON_ID = '257cd1ea-963c-5867-9ec5-220445a1eea9';
const GEN_Z_ID = '534a0ff1-6f6c-53e0-b34b-5605a3ee515b';
const SEVERITY_RANK: Record<string, number> = { high: 3, medium: 2, low: 1 };

describe('Daftar hasil deteksi dan tindak lanjut anomali', () => {
  beforeEach(() => {
    resetTestState();
  });

  it('seed demo berisi 37 anomali dengan distribusi tindak lanjut dan urutan yang benar', async () => {
    await loginAs('staff');
    const all = await api.detections({});
    assert.equal(all.count, 37);
    assert.equal(all.detections.length, 37);
    for (const item of all.detections) {
      assert.equal(item.is_anomaly, true);
      assert.ok(item.campaign_name);
      assert.ok(SEVERITY_RANK[item.severity]);
      assert.match(item.reason, /\.$/);
      assert.ok(item.recommendation.length > 0);
      assert.ok(['new', 'reviewing', 'done'].includes(item.follow_up_status));
    }
    for (let index = 1; index < all.detections.length; index += 1) {
      const previous = all.detections[index - 1];
      const current = all.detections[index];
      assert.ok(previous.date >= current.date);
      if (previous.date === current.date) {
        assert.ok(SEVERITY_RANK[previous.severity] >= SEVERITY_RANK[current.severity]);
      }
    }

    const done = await api.detections({ follow_up_status: 'done' });
    assert.equal(done.count, 23);
    const reviewing = await api.detections({ follow_up_status: 'reviewing' });
    assert.equal(reviewing.count, 7);
    const fresh = await api.detections({ follow_up_status: 'new' });
    assert.equal(fresh.count, 7);

    const high = await api.detections({ severity: 'high' });
    assert.ok(high.count > 0);
    assert.ok(high.detections.every((item) => item.severity === 'high'));

    const combined = await api.detections({ severity: 'high', follow_up_status: 'done' });
    assert.ok(combined.detections.every((item) => item.severity === 'high' && item.follow_up_status === 'done'));

    const genZ = await api.detections({ campaign_id: GEN_Z_ID });
    assert.equal(genZ.count, 3);
    assert.ok(genZ.detections.every((item) => item.campaign_name === 'Gen Z Discovery Push'));

    const ranged = await api.detections({
      campaign_id: ALWAYS_ON_ID,
      date_from: '2026-12-01',
      date_to: '2026-12-10',
    });
    assert.equal(ranged.count, 1);
    assert.equal(ranged.detections[0].date, '2026-12-02');

    const limited = await api.detections({ limit: 5 });
    assert.equal(limited.count, 5);
    assert.equal(limited.detections.length, 5);

    const everything = await api.detections({ only_anomalies: false, limit: 1000 });
    assert.equal(everything.count, 455);
    assert.equal(everything.detections.filter((item) => item.is_anomaly).length, 37);
  });

  it('validasi parameter daftar deteksi', async () => {
    await loginAs('staff');
    const zeroLimit = await expectApiError(api.detections({ limit: 0 }), 422, 'validation_error');
    assert.ok(zeroLimit.fields.limit);
    const bigLimit = await expectApiError(api.detections({ limit: 1001 }), 422, 'validation_error');
    assert.ok(bigLimit.fields.limit);
    const fractionLimit = await expectApiError(api.detections({ limit: 2.5 }), 422, 'validation_error');
    assert.ok(fractionLimit.fields.limit);

    const badDate = await expectApiError(api.detections({ date_from: '2026-13-01' }), 422, 'validation_error');
    assert.ok(badDate.fields.date_from);
    await expectApiError(
      api.detections({ date_from: '2026-12-10', date_to: '2026-12-01' }),
      422,
      'invalid_date_range',
    );
    await expectApiError(api.detections({ severity: 'critical' }), 422, 'invalid_severity');
    await expectApiError(api.detections({ follow_up_status: 'selesai' }), 422, 'invalid_follow_up_status');
  });

  it('alur tindak lanjut mengubah status kampanye dan memvalidasi input', async () => {
    await loginAs('admin');
    const campaign = await createTestCampaign();
    await loginAs('staff');
    await addSeries(campaign.id, { days: 30, anomalies: { 24: STRONG_ANOMALY } });
    const run = await api.runAnalysis({ campaign_ids: [campaign.id], all_campaigns: false });
    const result = run.campaigns[0];
    assert.equal(result.status, 'analyzed');
    const anomalyIds = result.anomalies.map((item) => item.id);
    const normalIds = (result.results ?? []).filter((item) => !item.is_anomaly).map((item) => item.id);
    assert.ok(anomalyIds.length > 0);
    assert.ok(normalIds.length > 0);

    const target = anomalyIds[0];
    const reviewing = await api.updateFollowUp(target, {
      follow_up_status: 'reviewing',
      follow_up_note: '  Sedang dicek tim media buying.  ',
    });
    assert.equal(reviewing.message, 'Status tindak lanjut berhasil diperbarui.');
    assert.equal(reviewing.detection.follow_up_status, 'reviewing');
    assert.equal(reviewing.detection.follow_up_label, 'Sedang Ditinjau');
    assert.equal(reviewing.detection.follow_up_note, 'Sedang dicek tim media buying.');
    assert.equal((await api.campaign(campaign.id)).campaign.monitoring_status, 'anomaly');

    for (const anomalyId of anomalyIds) {
      const done = await api.updateFollowUp(anomalyId, {
        follow_up_status: 'done',
        follow_up_note: 'Tindakan koreksi selesai diterapkan.',
      });
      assert.equal(done.detection.follow_up_status, 'done');
      assert.equal(done.detection.follow_up_label, 'Selesai');
    }
    const detail = await api.campaign(campaign.id);
    assert.equal(detail.campaign.monitoring_status, 'normal');
    assert.equal(detail.campaign.monitoring_status_label, 'Normal');
    assert.equal(detail.campaign.open_anomaly_count, 0);

    const listed = await api.detections({
      campaign_id: campaign.id,
      follow_up_status: 'done',
      limit: 1000,
    });
    assert.deepEqual(
      listed.detections.map((item) => item.id).sort(),
      [...anomalyIds].sort(),
    );

    const bySeverity = await api.detections({
      campaign_id: campaign.id,
      severity: result.anomalies[0].severity,
    });
    assert.ok(bySeverity.count > 0);
    assert.ok(bySeverity.detections.every((item) => item.severity === result.anomalies[0].severity));

    const allRows = await api.detections({
      campaign_id: campaign.id,
      only_anomalies: false,
      limit: 50,
    });
    assert.equal(allRows.count, 30);

    // Catatan kosong disimpan sebagai null.
    const cleared = await api.updateFollowUp(target, { follow_up_status: 'done', follow_up_note: '   ' });
    assert.equal(cleared.detection.follow_up_note, null);

    const notAnomaly = await expectApiError(
      api.updateFollowUp(normalIds[0], { follow_up_status: 'done', follow_up_note: null }),
      400,
      'not_anomaly',
    );
    assert.match(notAnomaly.message, /hanya dapat diubah untuk baris anomali/i);

    const invalidStatus = await expectApiError(
      api.updateFollowUp(target, { follow_up_status: 'selesai' as never, follow_up_note: null }),
      422,
      'validation_error',
    );
    assert.ok(invalidStatus.fields.follow_up_status);
    assert.equal(invalidStatus.fields.follow_up_status, 'Pilihan tidak valid.');

    const tooLong = await expectApiError(
      api.updateFollowUp(target, { follow_up_status: 'done', follow_up_note: 'x'.repeat(1001) }),
      422,
      'validation_error',
    );
    assert.match(tooLong.fields.follow_up_note, /maksimal 1000/);

    const missing = await expectApiError(
      api.updateFollowUp('tidak-ada', { follow_up_status: 'done', follow_up_note: null }),
      404,
      'detection_not_found',
    );
    assert.match(missing.message, /tidak ditemukan/i);

    await loginAs('admin');
    await expectApiError(
      api.updateFollowUp(target, { follow_up_status: 'done', follow_up_note: null }),
      403,
      'forbidden',
    );
  });
});
