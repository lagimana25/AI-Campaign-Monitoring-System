import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { api } from '../src/lib/api.ts';
import {
  expectApiError,
  installDownloadStub,
  lastDownload,
  loginAs,
  makeFile,
  resetTestState,
} from './helpers.ts';

const SEED_CAMPAIGN_ID = '534a0ff1-6f6c-53e0-b34b-5605a3ee515b';

function forbiddenError(call: () => Promise<unknown>) {
  return expectApiError(call(), 403, 'forbidden');
}

describe('Matriks RBAC (Admin vs Marketing Staff) & proteksi autentikasi', () => {
  beforeEach(() => {
    resetTestState();
  });

  it('semua endpoint terproteksi menolak permintaan tanpa token', async () => {
    const csv = makeFile('campaign_id,date,cost,impressions,clicks,conversions\n');
    const calls: Array<[string, () => Promise<unknown>]> = [
      ['me', () => api.me()],
      ['logout', () => api.logout()],
      ['dashboard', () => api.dashboard({})],
      ['campaigns', () => api.campaigns({})],
      ['campaign', () => api.campaign(SEED_CAMPAIGN_ID)],
      ['createCampaign', () => api.createCampaign({} as never)],
      ['updateCampaign', () => api.updateCampaign(SEED_CAMPAIGN_ID, {})],
      ['deleteCampaign', () => api.deleteCampaign(SEED_CAMPAIGN_ID)],
      ['users', () => api.users()],
      ['createUser', () => api.createUser({} as never)],
      ['updateUser', () => api.updateUser('tidak-ada', {})],
      ['createPerformance', () => api.createPerformance({} as never)],
      ['previewCsv', () => api.previewCsv(csv, false)],
      ['commitCsv', () => api.commitCsv(csv, false)],
      ['downloadSampleCsv', () => api.downloadSampleCsv('tidak-ada')],
      ['runAnalysis', () => api.runAnalysis({ campaign_ids: [], all_campaigns: true })],
      ['detections', () => api.detections({})],
      [
        'updateFollowUp',
        () => api.updateFollowUp('tidak-ada', { follow_up_status: 'done', follow_up_note: null }),
      ],
      ['overviewReport', () => api.overviewReport({})],
      ['exportOverviewReport', () => api.exportOverviewReport({})],
      ['campaignReport', () => api.campaignReport('tidak-ada', {})],
      ['exportCampaignReport', () => api.exportCampaignReport('tidak-ada', {})],
      ['metaOptions', () => api.metaOptions()],
      ['modelEvaluation', () => api.modelEvaluation()],
      ['downloadBackup', () => api.downloadBackup()],
      ['importBackup', () => api.importBackup({})],
      ['resetDemoData', () => api.resetDemoData()],
    ];
    for (const [label, call] of calls) {
      const error = await expectApiError(call(), 401, 'not_authenticated');
      assert.match(error.message, /masuk terlebih dahulu/i, label);
    }
  });

  it('Admin ditolak dari operasional Marketing Staff', async () => {
    installDownloadStub();
    await loginAs('admin');
    const csv = makeFile('campaign_id,date,cost,impressions,clicks,conversions\n');

    const checks: Array<[string, () => Promise<unknown>]> = [
      [
        'createPerformance',
        () =>
          api.createPerformance({
            campaign_id: SEED_CAMPAIGN_ID,
            date: '2027-02-01',
            cost: 1_000_000,
            impressions: 10_000,
            clicks: 100,
            conversions: 5,
            overwrite: false,
          }),
      ],
      ['previewCsv', () => api.previewCsv(csv, false)],
      ['commitCsv', () => api.commitCsv(csv, false)],
      ['downloadSampleCsv', () => api.downloadSampleCsv(SEED_CAMPAIGN_ID)],
      [
        'runAnalysis',
        () => api.runAnalysis({ campaign_ids: [SEED_CAMPAIGN_ID], all_campaigns: false }),
      ],
      [
        'updateFollowUp',
        () =>
          api.updateFollowUp('tidak-ada', { follow_up_status: 'done', follow_up_note: 'Catatan Admin' }),
      ],
    ];
    for (const [label, call] of checks) {
      const error = await forbiddenError(call);
      assert.match(error.message, /tidak memiliki izin/, label);
    }
  });

  it('Marketing Staff ditolak dari administrasi Admin', async () => {
    installDownloadStub();
    const session = await api.login('admin@monitor.local', 'Admin123!');
    const admin = session.user;
    await loginAs('staff');

    const checks: Array<[string, () => Promise<unknown>]> = [
      [
        'createCampaign',
        () =>
          api.createCampaign({
            name: 'Kampanye Staff',
            client_name: 'Klien Staff',
            channel: 'Google Ads',
            start_date: '2026-01-01',
            end_date: '2026-03-31',
            total_budget: 100_000_000,
            status: 'active',
          }),
      ],
      ['updateCampaign', () => api.updateCampaign(SEED_CAMPAIGN_ID, { name: 'Diubah Staff' })],
      ['deleteCampaign', () => api.deleteCampaign(SEED_CAMPAIGN_ID)],
      ['users', () => api.users()],
      [
        'createUser',
        () =>
          api.createUser({
            full_name: 'Akun Staff',
            email: 'akunstaff@uji.local',
            password: 'Rahasia123!',
            role: 'admin',
          }),
      ],
      ['updateUser', () => api.updateUser(admin.id, { full_name: 'Diubah Staff' })],
      ['overviewReport', () => api.overviewReport({})],
      ['exportOverviewReport', () => api.exportOverviewReport({})],
      ['downloadBackup', () => api.downloadBackup()],
      ['importBackup', () => api.importBackup({})],
      ['resetDemoData', () => api.resetDemoData()],
    ];
    for (const [label, call] of checks) {
      const error = await forbiddenError(call);
      assert.match(error.message, /tidak memiliki izin/, label);
    }
  });

  it('baca bersama dapat diakses kedua role', async () => {
    const downloads = installDownloadStub();
    for (const account of ['admin', 'staff'] as const) {
      await loginAs(account);
      const sources: Array<[string, () => Promise<unknown>]> = [
        ['me', () => api.me()],
        ['dashboard', () => api.dashboard({})],
        ['campaigns', () => api.campaigns({})],
        ['campaign', () => api.campaign(SEED_CAMPAIGN_ID)],
        ['metaOptions', () => api.metaOptions()],
        ['modelEvaluation', () => api.modelEvaluation()],
        ['detections', () => api.detections({})],
        ['detections?only_anomalies=false', () => api.detections({ only_anomalies: false, limit: 5 })],
        ['campaignReport', () => api.campaignReport(SEED_CAMPAIGN_ID, {})],
        ['exportCampaignReport', () => api.exportCampaignReport(SEED_CAMPAIGN_ID, {})],
      ];
      for (const [label, call] of sources) {
        const result = await call();
        assert.ok(result, `${account} ${label}`);
      }
    }
    assert.equal(downloads.length, 2);
    assert.match(lastDownload(downloads).filename, /^laporan-kampanye-/);
  });

  it('Marketing Staff tetap dapat menjalankan operasional harian', async () => {
    const downloads = installDownloadStub();
    const admin = await loginAs('admin');
    const campaign = await api.createCampaign({
      name: `Kampanye RBAC ${Date.now()}`,
      client_name: 'Klien RBAC',
      channel: 'Meta Ads',
      start_date: '2026-02-01',
      end_date: '2026-04-30',
      total_budget: 200_000_000,
      status: 'active',
    });
    assert.equal(admin.role, 'admin');

    await loginAs('staff');
    const created = await api.createPerformance({
      campaign_id: campaign.campaign.id,
      date: '2026-02-02',
      cost: 1_250_000,
      impressions: 100_000,
      clicks: 2_500,
      conversions: 50,
      overwrite: false,
    });
    assert.equal(created.overwritten, false);

    const sample = await api.downloadSampleCsv(campaign.campaign.id);
    assert.match(sample, /^contoh-performa-/);
    assert.equal(lastDownload(downloads).filename, sample);

    const csv = makeFile(
      `campaign_id,date,cost,impressions,clicks,conversions\n${campaign.campaign.id},2026-02-03,1250000,100000,2500,50\n`,
    );
    const preview = await api.previewCsv(csv, false);
    assert.equal(preview.summary.valid_rows, 1);

    const run = await api.runAnalysis({
      campaign_ids: [campaign.campaign.id],
      all_campaigns: false,
    });
    assert.equal(run.totals.campaigns_insufficient, 1);

    await loginAs('admin');
    assert.equal((await api.users()).users.length, 4);
    assert.equal((await api.overviewReport({})).summary.total_campaigns, 11);
  });
});
