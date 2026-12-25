import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { api, getStoredToken, isApiError } from '../src/lib/api.ts';
import { triggerDownload } from '../src/lib/local/files.ts';
import {
  expectApiError,
  installDownloadStub,
  lastDownload,
  loginAs,
  resetTestState,
} from './helpers.ts';

const GEN_Z_ID = '534a0ff1-6f6c-53e0-b34b-5605a3ee515b';

function assertDownloadUnavailable(action: () => unknown): void {
  assert.throws(action, (error: unknown) => {
    assert.ok(isApiError(error));
    assert.equal(error.status, 0);
    assert.equal(error.code, 'download_unavailable');
    assert.equal(
      error.message,
      'Browser tidak mengizinkan unduhan berkas. Periksa izin unduhan lalu coba lagi.',
    );
    return true;
  });
}

describe('Unduhan berkas sisi browser', () => {
  it('triggerDownload gagal dengan ApiError yang ramah bila DOM browser tidak tersedia', () => {
    assert.equal(typeof (globalThis as { document?: unknown }).document, 'undefined');
    assertDownloadUnavailable(() => triggerDownload('contoh.csv', 'a,b', 'text/csv'));
  });

  it('triggerDownload membuat tautan tersembunyi lalu mengunduh berkas dengan nama dan tipe benar', () => {
    resetTestState();
    const downloads = installDownloadStub();
    const returned = triggerDownload('laporan.csv', '\uFEFFa,b\n1,2\n', 'text/csv; charset=utf-8');
    assert.equal(returned, 'laporan.csv');
    const download = lastDownload(downloads);
    assert.equal(download.filename, 'laporan.csv');
    assert.equal(download.mediaType, 'text/csv; charset=utf-8');
  });

  it('kegagalan unduhan dari API tidak mengosongkan sesi pengguna', async () => {
    resetTestState();
    installDownloadStub();
    await loginAs('staff');
    const token = getStoredToken();
    assert.ok(token);
    const urlApi = URL as unknown as { createObjectURL: (blob: Blob) => string };
    const original = urlApi.createObjectURL;
    urlApi.createObjectURL = () => {
      throw new Error('Diblokir browser');
    };
    try {
      await expectApiError(api.exportCampaignReport(GEN_Z_ID, {}), 0, 'download_unavailable');
      await expectApiError(api.downloadSampleCsv(GEN_Z_ID), 0, 'download_unavailable');
      assert.equal(getStoredToken(), token);
      assert.equal((await api.me()).user.email, 'staff@monitor.local');
    } finally {
      urlApi.createObjectURL = original;
    }

    // Admin juga mendapat error yang sama saat mengunduh laporan keseluruhan.
    await loginAs('admin');
    urlApi.createObjectURL = () => {
      throw new Error('Diblokir browser');
    };
    try {
      await expectApiError(api.exportOverviewReport({}), 0, 'download_unavailable');
    } finally {
      urlApi.createObjectURL = original;
    }
  });
});
