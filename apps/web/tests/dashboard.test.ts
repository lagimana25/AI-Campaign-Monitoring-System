import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { api } from '../src/lib/api.ts';
import { loadDb, saveDb } from '../src/lib/local/db.ts';
import { expectApiError, loginAs, resetTestState } from './helpers.ts';

describe('Dashboard ringkasan dan filter', () => {
  beforeEach(() => {
    resetTestState();
  });

  it('seed demo menghasilkan periode default 30 hari, ringkasan, tren, dan peringatan', async () => {
    await loginAs('staff');
    const body = await api.dashboard({});
    assert.deepEqual(body.period, { from: '2026-11-21', to: '2026-12-20', days: 30 });
    assert.deepEqual(body.available_period, { from: '2026-10-22', to: '2026-12-20' });
    assert.equal(body.filters.channel, 'all');
    assert.equal(body.filters.channels.length, 5);

    assert.equal(body.summary.active_campaigns, 8);
    assert.equal(body.summary.total_cost, 1_406_579_000);
    assert.equal(body.summary.total_conversions, 15_968);
    assert.equal(body.summary.active_anomalies, 13);
    assert.equal(body.summary.total_clicks, 434_716);
    assert.equal(body.summary.total_impressions, 25_996_313);
    assert.equal(body.summary.data_rows, 260);
    assert.equal(body.summary.cost_change_pct, 24.6);
    assert.equal(body.summary.conversions_change_pct, 23.9);
    assert.deepEqual(body.summary.previous_period, {
      from: '2026-10-22',
      to: '2026-11-20',
      total_cost: 1_129_194_000,
      total_conversions: 12_885,
    });

    assert.equal(body.trend.length, 30);
    assert.equal(body.trend[0].date, '2026-11-21');
    assert.equal(body.trend.at(-1)?.date, '2026-12-20');
    assert.equal(
      Math.round(body.trend.reduce((sum, point) => sum + point.cost, 0) * 100) / 100,
      body.summary.total_cost,
    );
    assert.equal(
      body.trend.reduce((sum, point) => sum + point.conversions, 0),
      body.summary.total_conversions,
    );

    assert.equal(body.campaigns.length, 10);
    assert.equal(body.campaigns[0].name, 'Always-On Performance Q4');
    assert.equal(body.campaigns[0].monitoring_status, 'anomaly');
    assert.ok(body.campaigns.every((item) => item.period_cost >= 0));
    assert.ok(body.campaigns.some((item) => item.period_cost > 0));

    assert.equal(body.alerts.total, 13);
    assert.equal(body.alerts.limit, 6);
    assert.equal(body.alerts.items.length, 6);
    const ranks: Record<string, number> = { high: 3, medium: 2, low: 1 };
    const severities = body.alerts.items.map((item) => ranks[item.severity]);
    assert.deepEqual(severities, [...severities].sort((a, b) => b - a));
    for (const item of body.alerts.items) {
      assert.equal(item.is_anomaly, true);
      assert.notEqual(item.follow_up_status, 'done');
      assert.ok(item.reason && item.recommendation);
      const campaign = body.campaigns.find((row) => row.id === item.campaign_id);
      assert.ok(campaign);
      assert.equal(item.campaign_name, campaign?.name);
    }
  });

  it('filter kanal dan rentang tanggal bekerja serta memvalidasi input', async () => {
    await loginAs('staff');
    const meta = await api.dashboard({ channel: 'Meta Ads' });
    assert.equal(meta.filters.channel, 'Meta Ads');
    assert.equal(meta.campaigns.length, 3);
    assert.ok(meta.campaigns.every((item) => item.channel === 'Meta Ads'));
    assert.equal(meta.summary.active_campaigns, 2);
    assert.ok(meta.alerts.items.every((item) => item.channel === 'Meta Ads'));

    const google = await api.dashboard({ channel: 'Google Ads' });
    assert.equal(google.campaigns.length, 3);
    assert.equal(google.summary.active_campaigns, 3);
    assert.ok(google.alerts.items.every((item) => item.channel === 'Google Ads'));
    assert.ok(google.alerts.items.some((item) => item.date === '2026-12-15'));

    const oneDay = await api.dashboard({ from: '2026-12-15', to: '2026-12-15' });
    assert.deepEqual(oneDay.period, { from: '2026-12-15', to: '2026-12-15', days: 1 });
    assert.equal(oneDay.trend.length, 1);
    assert.equal(oneDay.trend[0].date, '2026-12-15');
    assert.ok(oneDay.summary.active_anomalies >= 1);
    assert.ok(oneDay.alerts.items.every((item) => item.date === '2026-12-15'));

    const badChannel = await expectApiError(api.dashboard({ channel: 'Radio' }), 422, 'invalid_channel');
    assert.ok(badChannel.fields.channel);
    const badRange = await expectApiError(
      api.dashboard({ from: '2026-12-20', to: '2026-12-01' }),
      422,
      'invalid_date_range',
    );
    assert.ok(badRange.fields.date_from);
    const badDate = await expectApiError(
      api.dashboard({ from: '2026-02-30' }),
      422,
      'validation_error',
    );
    assert.ok(badDate.fields.from);
  });

  it('database tanpa kampanye memberi nilai default aman', async () => {
    await loginAs('admin');
    const db = loadDb();
    db.campaigns = [];
    db.performance_records = [];
    db.detection_results = [];
    saveDb(db);

    const body = await api.dashboard({});
    assert.equal(body.summary.active_campaigns, 0);
    assert.equal(body.summary.total_cost, 0);
    assert.equal(body.summary.total_conversions, 0);
    assert.equal(body.summary.active_anomalies, 0);
    assert.equal(body.summary.cost_change_pct, null);
    assert.equal(body.summary.conversions_change_pct, null);
    assert.deepEqual(body.trend, []);
    assert.deepEqual(body.campaigns, []);
    assert.deepEqual(body.alerts.items, []);
    assert.equal(body.alerts.total, 0);
    assert.deepEqual(body.available_period, { from: null, to: null });
    assert.deepEqual(body.period, body.period);
    assert.equal(body.period.days, 30);
  });
});
