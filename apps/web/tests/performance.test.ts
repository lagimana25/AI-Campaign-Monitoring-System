import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { beforeEach, describe, it } from 'node:test';
import { api } from '../src/lib/api.ts';
import {
  parseCsvRows,
  parseCsvTable,
  listCampaignPerformance,
} from '../src/lib/local/performance.ts';
import {
  createTestCampaign,
  csvHeader,
  expectApiError,
  installDownloadStub,
  lastDownload,
  loginAs,
  makeFile,
  resetTestState,
} from './helpers.ts';

const DEMO_CSV_BYTES = readFileSync(
  new URL('../../../data/examples/performance_upload_demo.csv', import.meta.url),
);
const DEMO_CAMPAIGN_ID = '534a0ff1-6f6c-53e0-b34b-5605a3ee515b';

function isValidationMessage(message: string): boolean {
  return /Data yang dikirim tidak valid|tidak boleh melebihi impresi/.test(message);
}

function demoFile(): File {
  return new File([new Uint8Array(DEMO_CSV_BYTES)], 'demo.csv', { type: 'text/csv' });
}

describe('Input performa manual, validasi, impor CSV, dan metrik turunan', () => {
  beforeEach(() => {
    resetTestState();
  });

  it('input manual menghitung metrik turunan dan siapa yang menginput', async () => {
    await loginAs('admin');
    const campaign = await createTestCampaign();
    await loginAs('staff');
    const response = await api.createPerformance({
      campaign_id: campaign.id,
      date: '2026-02-01',
      cost: 1_250_000,
      impressions: 100_000,
      clicks: 2_500,
      conversions: 50,
      overwrite: false,
    });
    assert.equal(response.overwritten, false);
    assert.match(response.message, /berhasil disimpan/);
    const record = response.record as Record<string, unknown>;
    assert.equal(record.ctr, 0.025);
    assert.equal(record.cpc, 500);
    assert.equal(record.cpa, 25_000);
    assert.equal(record.cvr, 0.02);
    assert.equal(record.campaign_name, campaign.name);
    assert.equal(record.input_by_name, 'Alya Putri');
    assert.equal(record.date, '2026-02-01');
    assert.equal(record.cost, 1_250_000);
    assert.equal(record.impressions, 100_000);
    assert.equal(record.clicks, 2_500);
    assert.equal(record.conversions, 50);
    assert.ok(typeof record.id === 'string' && (record.id as string).length > 0);

    const detail = await api.campaign(campaign.id);
    assert.equal(detail.summary.records_count, 1);
    assert.equal(detail.summary.cost, 1_250_000);
    assert.equal(detail.summary.ctr, 0.025);
    assert.equal(detail.summary.cpc, 500);
    assert.equal(detail.summary.cpa, 25_000);
    assert.equal(detail.summary.cvr, 0.02);
  });

  it('pembagian nol menghasilkan metrik turunan nol dan koersi string numerik', async () => {
    await loginAs('admin');
    const campaign = await createTestCampaign();
    await loginAs('staff');
    const zero = await api.createPerformance({
      campaign_id: campaign.id,
      date: '2026-02-02',
      cost: 0,
      impressions: 0,
      clicks: 0,
      conversions: 0,
      overwrite: false,
    });
    const record = zero.record as Record<string, number>;
    assert.equal(record.ctr, 0);
    assert.equal(record.cpc, 0);
    assert.equal(record.cpa, 0);
    assert.equal(record.cvr, 0);

    const coerced = await api.createPerformance({
      campaign_id: campaign.id,
      date: '2026-02-03',
      cost: '1000000' as unknown as number,
      impressions: '1000' as unknown as number,
      clicks: '500' as unknown as number,
      conversions: '10' as unknown as number,
      overwrite: false,
    });
    const coercedRecord = coerced.record as Record<string, number>;
    assert.equal(coercedRecord.cost, 1_000_000);
    assert.equal(coercedRecord.ctr, 0.5);
    assert.equal(coercedRecord.cpc, 2_000);
    assert.equal(coercedRecord.cpa, 100_000);
    assert.equal(coercedRecord.cvr, 0.02);
  });

  it('validasi input manual menolak angka negatif, pecahan, klik melebihi impresi, dan teks', async () => {
    await loginAs('admin');
    const campaign = await createTestCampaign();
    await loginAs('staff');
    const base = {
      campaign_id: campaign.id,
      date: '2026-02-03',
      cost: 1_000_000,
      impressions: 100,
      clicks: 10,
      conversions: 1,
      overwrite: false,
    };
    const invalids: Array<[Record<string, unknown>, string]> = [
      [{ cost: -1 }, 'cost'],
      [{ impressions: -5 }, 'impressions'],
      [{ clicks: 101 }, 'clicks'],
      [{ conversions: -3 }, 'conversions'],
      [{ cost: 'bukan-angka' }, 'cost'],
      [{ impressions: 10.5 }, 'impressions'],
      [{ clicks: '2.5' }, 'clicks'],
      [{ cost: true }, 'cost'],
      [{ overwrite: 'mungkin' }, 'overwrite'],
    ];
    for (const [override, field] of invalids) {
      const error = await expectApiError(api.createPerformance({ ...base, ...override } as never), 422, 'validation_error');
      assert.ok(isValidationMessage(error.message), 'Pesan galat validasi tidak sesuai');
      assert.ok(error.fields[field], `Field ${field} harus ditandai untuk ${JSON.stringify(override)}`);
      if (field === 'clicks' && override.clicks === 101) {
        assert.match(error.fields.clicks, /tidak boleh melebihi impresi/);
      }
    }

    const missingFields = await expectApiError(api.createPerformance({} as never), 422, 'validation_error');
    assert.ok(missingFields.fields.campaign_id);
    assert.ok(missingFields.fields.date);
    assert.ok(missingFields.fields.cost);
    assert.ok(missingFields.fields.impressions);
    assert.ok(missingFields.fields.clicks);
    assert.ok(missingFields.fields.conversions);

    const invalidDate = await expectApiError(
      api.createPerformance({ ...base, date: '03-02-2026' } as never),
      422,
      'validation_error',
    );
    assert.ok(invalidDate.fields.date);

    const missingCampaign = await expectApiError(
      api.createPerformance({ ...base, campaign_id: 'tidak-ada' }),
      404,
      'campaign_not_found',
    );
    assert.match(missingCampaign.message, /tidak ditemukan/i);

    const detail = await api.campaign(campaign.id);
    assert.equal(detail.summary.records_count, 0);
  });

  it('data ganda ditolak sampai dikonfirmasi timpa lalu memperbarui baris yang sama', async () => {
    await loginAs('admin');
    const campaign = await createTestCampaign();
    await loginAs('staff');
    const first = await api.createPerformance({
      campaign_id: campaign.id,
      date: '2026-02-04',
      cost: 1_000_000,
      impressions: 10_000,
      clicks: 200,
      conversions: 10,
      overwrite: false,
    });

    const duplicate = await expectApiError(
      api.createPerformance({
        campaign_id: campaign.id,
        date: '2026-02-04',
        cost: 2_000_000,
        impressions: 20_000,
        clicks: 400,
        conversions: 20,
        overwrite: false,
      }),
      409,
      'duplicate_record',
    );
    assert.match(duplicate.message, /2026-02-04/);
    assert.match(duplicate.message, /Konfirmasi untuk menimpa/);
    assert.ok(duplicate.fields.date);

    const overwrite = await api.createPerformance({
      campaign_id: campaign.id,
      date: '2026-02-04',
      cost: 2_000_000,
      impressions: 20_000,
      clicks: 400,
      conversions: 20,
      overwrite: true,
    });
    assert.equal(overwrite.overwritten, true);
    assert.match(overwrite.message, /ditimpa/);
    assert.equal(overwrite.record.cost, 2_000_000);
    assert.equal(overwrite.record.impressions, 20_000);
    assert.equal(overwrite.record.id, first.record.id);
    const detail = await api.campaign(campaign.id);
    assert.equal(detail.summary.records_count, 1);
    assert.equal(detail.summary.cost, 2_000_000);
  });

  it('pratinjau CSV contoh menandai baris valid dan tidak valid tanpa mengubah database', async () => {
    await loginAs('staff');
    const response = await api.previewCsv(demoFile(), false);
    assert.deepEqual(response.summary, {
      total_rows: 6,
      valid_rows: 4,
      invalid_rows: 2,
      will_overwrite: 0,
      overwrite_enabled: false,
    });
    assert.equal(response.message, '4 baris valid dan 2 baris tidak valid ditemukan.');
    assert.equal(response.rows.length, 6);
    const valid = response.rows.filter((row) => row.valid);
    const invalid = response.rows.filter((row) => !row.valid);
    assert.deepEqual(
      valid.map((row) => row.date),
      ['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24'],
    );
    assert.deepEqual(
      invalid.map((row) => row.row_number),
      [6, 7],
    );
    assert.equal(invalid[0].campaign_id, DEMO_CAMPAIGN_ID);
    assert.equal(invalid[0].campaign_name, 'Gen Z Discovery Push');
    assert.ok(invalid[0].errors.some((msg) => msg.toLowerCase().includes('melebihi impresi')));
    assert.ok(invalid[1].errors.some((msg) => msg.toLowerCase().includes('tidak boleh negatif')));
    for (const row of valid) {
      assert.equal(row.will_overwrite, false);
      assert.equal(row.campaign_id, DEMO_CAMPAIGN_ID);
      assert.deepEqual(row.errors, []);
    }
    assert.equal((await api.detections({ campaign_id: DEMO_CAMPAIGN_ID, only_anomalies: false, limit: 1 })).count, 1);
    const detail = await api.campaign(DEMO_CAMPAIGN_ID);
    assert.equal(detail.summary.records_count, 40);
  });

  it('komit CSV menyimpan baris valid, melewati yang tidak valid, lalu mendeteksi duplikat dan timpa', async () => {
    await loginAs('staff');
    const committed = await api.commitCsv(demoFile(), false);
    assert.equal(committed.summary.saved, 4);
    assert.equal(committed.summary.inserted, 4);
    assert.equal(committed.summary.overwritten, 0);
    assert.equal(committed.summary.skipped_invalid, 2);
    assert.equal(committed.invalid_rows.length, 2);
    assert.match(committed.message, /4 baris valid berhasil disimpan/);
    let detail = await api.campaign(DEMO_CAMPAIGN_ID);
    assert.equal(detail.summary.records_count, 44);
    assert.deepEqual(
      detail.series.slice(-4).map((row) => row.date),
      ['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24'],
    );

    const previewAgain = await api.previewCsv(demoFile(), false);
    assert.equal(previewAgain.summary.valid_rows, 0);
    assert.equal(previewAgain.summary.invalid_rows, 6);
    assert.ok(
      previewAgain.rows.slice(0, 4).every((row) => row.errors.some((msg) => msg.includes('sudah ada'))),
    );

    const commitAgain = await expectApiError(api.commitCsv(demoFile(), false), 422, 'no_valid_rows');
    assert.match(commitAgain.message, /Tidak ada baris valid/);

    const previewOverwrite = await api.previewCsv(demoFile(), true);
    assert.equal(previewOverwrite.summary.valid_rows, 4);
    assert.equal(previewOverwrite.summary.invalid_rows, 2);
    assert.equal(previewOverwrite.summary.will_overwrite, 4);
    assert.equal(previewOverwrite.summary.overwrite_enabled, true);
    assert.ok(previewOverwrite.rows.slice(0, 4).every((row) => row.will_overwrite));

    const commitOverwrite = await api.commitCsv(demoFile(), true);
    assert.equal(commitOverwrite.summary.overwritten, 4);
    assert.equal(commitOverwrite.summary.inserted, 0);
    detail = await api.campaign(DEMO_CAMPAIGN_ID);
    assert.equal(detail.summary.records_count, 44);
  });

  it('CSV mendeteksi duplikat di dalam file, format tanggal salah, dan bukan bilangan bulat', async () => {
    await loginAs('staff');
    const content = [
      csvHeader(),
      `${DEMO_CAMPAIGN_ID},2026-03-01,1000000,10000,200,10`,
      `${DEMO_CAMPAIGN_ID},2026-03-01,1100000,11000,220,11`,
      `tidak-ada,2026-03-01,1000,100,10,1`,
      `${DEMO_CAMPAIGN_ID},2026-13-01,1000,100,10,1`,
      `${DEMO_CAMPAIGN_ID},2026-03-02,1000,100,10.5,1`,
      `${DEMO_CAMPAIGN_ID},2026-03-03,abc,100,10,1`,
      `${DEMO_CAMPAIGN_ID},2026-03-04,1000,100,10`,
      `${DEMO_CAMPAIGN_ID},2026-03-05,1000,100,10,1,extra`,
    ].join('\r\n');
    const preview = await api.previewCsv(makeFile(content), false);
    const rows = preview.rows;
    assert.equal(preview.summary.valid_rows, 2); // baris 2 dan baris 8 (kolom lebih diabaikan, Pydantic extra ignore)
    assert.ok(rows[1].errors.some((msg) => msg.toLowerCase().includes('duplikat')));
    assert.ok(rows[1].errors[0].includes('baris 2'));
    assert.ok(rows[2].errors.some((msg) => msg.toLowerCase().includes('tidak ditemukan')));
    assert.ok(rows[3].errors.some((msg) => msg.toLowerCase().includes('tidak valid')));
    assert.ok(rows[4].errors.some((msg) => msg.toLowerCase().includes('bilangan bulat')));
    assert.ok(rows[5].errors.some((msg) => msg.toLowerCase().includes('harus berupa angka')));
    assert.equal(rows[6].valid, false);
    assert.ok(rows[6].errors.some((msg) => msg.includes('Konversi wajib diisi.')));
    assert.equal(rows[7].valid, true);
  });

  it('CSV memvalidasi header, file kosong, encoding, ukuran, dan jumlah baris', async () => {
    await loginAs('staff');
    const badHeader = await expectApiError(
      api.previewCsv(makeFile('campaign_id,date,cost\nx,2026-01-01,100\n'), false),
      422,
      'invalid_csv_header',
    );
    assert.ok(badHeader.fields['csv.impressions']);
    assert.ok(badHeader.fields['csv.clicks']);
    assert.ok(badHeader.fields['csv.conversions']);
    assert.match(badHeader.message, /Kolom CSV tidak lengkap/);

    const duplicateHeader = await expectApiError(
      api.previewCsv(
        makeFile(
          'campaign_id,date,cost,impressions,clicks,conversions,date\nx,2026-01-01,1,1,0,0,2026-01-02\n',
        ),
        false,
      ),
      422,
      'invalid_csv_header',
    );
    assert.match(duplicateHeader.message, /ganda/);

    await expectApiError(api.previewCsv(makeFile(''), false), 422, 'empty_csv');
    await expectApiError(
      api.previewCsv(makeFile(`${csvHeader()}\n\n  ,  \n`), false),
      422,
      'empty_csv',
    );

    const invalidEncoding = new File([new Uint8Array([0xff, 0xfe, 0x00, 0x80])], 'biner.csv', {
      type: 'text/csv',
    });
    const encodingError = await expectApiError(api.previewCsv(invalidEncoding, false), 422, 'invalid_encoding');
    assert.match(encodingError.message, /encoding UTF-8/);

    const huge = 'x'.repeat(2 * 1024 * 1024 + 1);
    const bigError = await expectApiError(api.previewCsv(makeFile(huge), false), 413, 'file_too_large');
    assert.match(bigError.message, /2 MB/);

    const manyRows = [csvHeader()];
    for (let i = 0; i < 5001; i += 1) manyRows.push(`${DEMO_CAMPAIGN_ID},2026-04-01,1,1,0,0`);
    const rowsError = await expectApiError(api.previewCsv(makeFile(manyRows.join('\n')), false), 413, 'too_many_rows');
    assert.match(rowsError.message, /5000 baris/);
  });

  it('CSV mendukung BOM UTF-8, header huruf besar, dan nilai berkoma dalam kutip', async () => {
    await loginAs('admin');
    const campaign = await createTestCampaign();
    await loginAs('staff');
    const content = `\uFEFFCampaign_ID, Date ,COST,impressions,clicks,conversions\r\n${campaign.id},2026-02-10,1000,100,10,1\r\n`;
    const preview = await api.previewCsv(makeFile(content), false);
    assert.equal(preview.summary.valid_rows, 1);
    assert.equal(preview.rows[0].campaign_name, campaign.name);

    const quoted = parseCsvRows('a,"b,c","d ""e"""\n1,2,3');
    assert.deepEqual(quoted, [
      ['a', 'b,c', 'd "e"'],
      ['1', '2', '3'],
    ]);
    assert.throws(() => parseCsvTable(''), /kosong/i);
  });

  it('contoh CSV berisi 4 baris valid dan 2 baris tidak valid yang dapat dipratinjau', async () => {
    const downloads = installDownloadStub();
    await loginAs('admin');
    const campaign = await createTestCampaign({ channel: 'TikTok Ads' });
    await loginAs('staff');
    const filename = await api.downloadSampleCsv(campaign.id);
    assert.equal(filename, `contoh-performa-${campaign.id.slice(0, 8)}.csv`);
    const download = lastDownload(downloads);
    assert.equal(download.filename, filename);
    assert.match(download.mediaType, /^text\/csv/);
    const bytes = new Uint8Array(await download.blob.arrayBuffer());
    assert.deepEqual([...bytes.slice(0, 3)], [0xef, 0xbb, 0xbf]);
    const text = await download.blob.text();
    const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter((line) => line.trim());
    assert.equal(lines[0], csvHeader());
    assert.equal(lines.length, 7);

    const preview = await api.previewCsv(new File([text], 'contoh.csv', { type: 'text/csv' }), false);
    assert.equal(preview.summary.valid_rows, 4);
    assert.equal(preview.summary.invalid_rows, 2);
    assert.equal(preview.rows[4].valid, false);
    assert.ok(preview.rows[4].errors.some((msg) => msg.includes('melebihi impresi')));
    assert.ok(preview.rows[5].errors.some((msg) => msg.includes('negatif')));

    await expectApiError(api.downloadSampleCsv('tidak-ada'), 404, 'campaign_not_found');
    await expectApiError(api.downloadSampleCsv(''), 422, 'validation_error');
  });

  it('daftar performa per kampanye mendukung rentang tanggal dan batas baris', async () => {
    await loginAs('admin');
    const listing = await listCampaignPerformance(DEMO_CAMPAIGN_ID);
    assert.equal(listing.campaign.id, DEMO_CAMPAIGN_ID);
    assert.equal(listing.campaign.name, 'Gen Z Discovery Push');
    assert.equal(listing.total, 40);
    assert.equal(listing.records.length, 40);
    const dates = listing.records.map((row) => row.date);
    assert.deepEqual(dates, [...dates].sort());

    const limited = await listCampaignPerformance(DEMO_CAMPAIGN_ID, { limit: 2 });
    assert.equal(limited.total, 40);
    assert.deepEqual(
      limited.records.map((row) => row.date),
      dates.slice(-2),
    );

    const ranged = await listCampaignPerformance(DEMO_CAMPAIGN_ID, {
      date_from: '2026-11-21',
      date_to: '2026-11-21',
    });
    assert.equal(ranged.total, 1);
    assert.equal(ranged.records[0].date, '2026-11-21');

    await expectApiError(listCampaignPerformance('tidak-ada'), 404, 'campaign_not_found');
    await expectApiError(
      listCampaignPerformance(DEMO_CAMPAIGN_ID, { date_from: '2026-12-01', date_to: '2026-11-01' }),
      422,
      'invalid_date_range',
    );
    await expectApiError(
      listCampaignPerformance(DEMO_CAMPAIGN_ID, { date_from: '01-12-2026' }),
      422,
      'validation_error',
    );
  });

  it('timpa performa manual menghapus hasil deteksi baris tersebut', async () => {
    await loginAs('admin');
    const campaign = await createTestCampaign();
    await loginAs('staff');
    const created = await api.createPerformance({
      campaign_id: campaign.id,
      date: '2026-02-05',
      cost: 1_000_000,
      impressions: 10_000,
      clicks: 200,
      conversions: 10,
      overwrite: false,
    });
    const recordId = created.record.id;
    // Suntik hasil deteksi lewat analisis satu kampanye sintetis.
    const dbModule = await import('../src/lib/local/db.ts');
    const db = dbModule.loadDb();
    db.detection_results.push({
      id: 'deteksi-uji-1',
      campaign_id: campaign.id,
      record_id: recordId,
      is_anomaly: 1,
      anomaly_score: -0.7,
      severity: 'high',
      reason: 'Uji.',
      recommendation: 'Uji.',
      follow_up_status: 'new',
      follow_up_note: null,
      analyzed_by: created.record.input_by as string,
      analyzed_at: '2026-02-05T00:00:00+00:00',
    });
    dbModule.saveDb(db);

    const overwritten = await api.createPerformance({
      campaign_id: campaign.id,
      date: '2026-02-05',
      cost: 3_000_000,
      impressions: 15_000,
      clicks: 300,
      conversions: 20,
      overwrite: true,
    });
    assert.equal(overwritten.record.id, recordId);
    const after = dbModule.loadDb();
    assert.equal(
      after.detection_results.some((row) => row.record_id === recordId),
      false,
    );
  });
});
