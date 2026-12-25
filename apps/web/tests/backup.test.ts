import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import {
  api,
  clearStoredAuth,
  getStoredToken,
  getStoredUser,
  storeAuth,
} from '../src/lib/api.ts';
import { DB_SCHEMA_VERSION, DB_STORAGE_KEY, loadDb, saveDb } from '../src/lib/local/db.ts';
import {
  clearMemoryFallback,
  readItem,
  removeItem,
  writeItem,
} from '../src/lib/local/storage.ts';
import {
  createTestCampaign,
  expectApiError,
  installDownloadStub,
  lastDownload,
  loginAs,
  resetTestState,
} from './helpers.ts';

const SEED_COUNTS = {
  users: 4,
  campaigns: 10,
  performance_records: 455,
  detection_results: 455,
};

async function captureBackup(): Promise<{ filename: string; text: string; backup: any }> {
  const downloads = installDownloadStub();
  const returned = await api.downloadBackup();
  const download = lastDownload(downloads);
  assert.equal(returned, download.filename);
  const text = await download.blob.text();
  return { filename: download.filename, text, backup: JSON.parse(text) };
}

describe('Cadangan lokal Admin: unduh, pulihkan, reset data demo', () => {
  beforeEach(() => {
    resetTestState();
  });

  it('unduh cadangan hanya untuk Admin dan berisi seluruh database berversi', async () => {
    await loginAs('staff');
    await expectApiError(api.downloadBackup(), 403, 'forbidden');
    await expectApiError(api.importBackup('{}'), 403, 'forbidden');
    await expectApiError(api.resetDemoData(), 403, 'forbidden');

    clearStoredAuth();
    await expectApiError(api.downloadBackup(), 401, 'not_authenticated');
    await expectApiError(api.importBackup('{}'), 401, 'not_authenticated');
    await expectApiError(api.resetDemoData(), 401, 'not_authenticated');

    await loginAs('admin');
    const { filename, backup } = await captureBackup();
    assert.match(filename, /^cadangan-campaign-monitor-\d{8}-\d{4}\.json$/);
    assert.equal(backup.app, 'ai-campaign-monitor');
    assert.equal(backup.schema_version, DB_SCHEMA_VERSION);
    assert.ok(!Number.isNaN(Date.parse(backup.exported_at)));
    assert.equal(backup.users.length, SEED_COUNTS.users);
    assert.equal(backup.campaigns.length, SEED_COUNTS.campaigns);
    assert.equal(backup.performance_records.length, SEED_COUNTS.performance_records);
    assert.equal(backup.detection_results.length, SEED_COUNTS.detection_results);
    for (const user of backup.users) {
      assert.match(user.password_hash, /^pbkdf2_sha256\$240000\$[0-9a-f]+\$[0-9a-f]+$/);
      assert.equal(user.password, undefined);
    }
    assert.equal(backup.token, undefined);
  });

  it('pulihkan cadangan dari string JSON (termasuk BOM) maupun objek menggantikan database aktif', async () => {
    await loginAs('admin');
    const { text, backup } = await captureBackup();

    await createTestCampaign({ name: 'Kampanye Sementara' });
    assert.equal((await api.campaigns({})).total, 11);

    const first = await api.importBackup(`\uFEFF${text}`);
    assert.equal(first.requires_relogin, false);
    assert.deepEqual(first.counts, SEED_COUNTS);
    assert.match(first.message, /^Cadangan berhasil dipulihkan/);
    assert.match(first.message, /10 kampanye, 455 data performa, 455 hasil deteksi/);
    const listing = await api.campaigns({});
    assert.equal(listing.total, 10);
    assert.ok(!listing.campaigns.some((item) => item.name === 'Kampanye Sementara'));
    assert.equal((await api.me()).user.email, 'admin@monitor.local');
    assert.ok(getStoredToken());

    // Ubah database lagi lalu pulihkan memakai objek (bukan string).
    const db = loadDb();
    db.campaigns = db.campaigns.slice(0, 2);
    saveDb(db);
    assert.equal((await api.campaigns({})).total, 2);

    const second = await api.importBackup(backup);
    assert.equal(second.requires_relogin, false);
    assert.deepEqual(second.counts, SEED_COUNTS);
    assert.equal((await api.campaigns({})).total, 10);
    assert.equal(loadDb().performance_records.length, 455);
  });

  it('menolak berkas cadangan rusak atau tidak konsisten tanpa mengubah database', async () => {
    await loginAs('admin');
    const { backup } = await captureBackup();
    const clone = (): any => structuredClone(backup);

    const cases: Array<[string, unknown, RegExp]> = [
      ['JSON rusak', '{tidak-valid', /bukan JSON yang valid/],
      ['bukan objek', '[]', /format utama harus berupa objek JSON/],
      ['versi skema', { ...clone(), schema_version: 2 }, /versi skema tidak didukung/],
      [
        'tabel wajib',
        { ...clone(), campaigns: undefined },
        /tabel users, campaigns, performance_records, dan detection_results wajib berupa array/,
      ],
      [
        'pengguna kosong',
        { ...clone(), users: [], campaigns: [], performance_records: [], detection_results: [] },
        /tidak ada akun pengguna/,
      ],
      [
        'hash sandi',
        (() => {
          const data = clone();
          data.users[0].password_hash = 'plain';
          return data;
        })(),
        /format hash kata sandi pengguna tidak dikenal/,
      ],
      [
        'email ganda',
        (() => {
          const data = clone();
          data.users.push({ ...data.users[0], id: 'duplikat-email', email: data.users[0].email.toUpperCase() });
          return data;
        })(),
        /email pengguna ganda/,
      ],
      [
        'ID pengguna ganda',
        (() => {
          const data = clone();
          data.users.push({ ...data.users[0], email: 'lain@monitor.local' });
          return data;
        })(),
        /ID pengguna ganda/,
      ],
      [
        'role pengguna',
        (() => {
          const data = clone();
          data.users[0].role = 'superadmin';
          return data;
        })(),
        /role pengguna tidak dikenal/,
      ],
      [
        'nama kampanye ganda',
        (() => {
          const data = clone();
          data.campaigns[1].name = data.campaigns[0].name;
          data.campaigns[1].client_name = data.campaigns[0].client_name;
          return data;
        })(),
        /nama kampanye ganda untuk klien yang sama/,
      ],
      [
        'anggaran kampanye',
        (() => {
          const data = clone();
          data.campaigns[0].total_budget = 0;
          return data;
        })(),
        /isian kampanye tidak lengkap atau tidak valid/,
      ],
      [
        'rentang tanggal kampanye',
        (() => {
          const data = clone();
          data.campaigns[0].end_date = '2000-01-01';
          return data;
        })(),
        /rentang tanggal kampanye terbalik/,
      ],
      [
        'pembuat kampanye tidak dikenal',
        (() => {
          const data = clone();
          data.campaigns[0].created_by = 'tidak-dikenal';
          return data;
        })(),
        /isian kampanye tidak lengkap atau tidak valid/,
      ],
      [
        'baris performa klik melebihi impresi',
        (() => {
          const data = clone();
          data.performance_records[0].clicks = data.performance_records[0].impressions + 1;
          return data;
        })(),
        /baris performa tidak valid/,
      ],
      [
        'baris performa ganda',
        (() => {
          const data = clone();
          data.performance_records.push({ ...data.performance_records[0], id: 'perf-duplikat' });
          return data;
        })(),
        /data performa ganda untuk kampanye dan tanggal yang sama/,
      ],
      [
        'penginput performa tidak dikenal',
        (() => {
          const data = clone();
          data.performance_records[0].input_by = 'tidak-dikenal';
          return data;
        })(),
        /baris performa tidak valid/,
      ],
      [
        'deteksi ganda untuk satu baris',
        (() => {
          const data = clone();
          data.detection_results.push({ ...data.detection_results[0], id: 'det-duplikat' });
          return data;
        })(),
        /satu baris performa memiliki lebih dari satu hasil deteksi/,
      ],
      [
        'nilai anomali deteksi',
        (() => {
          const data = clone();
          data.detection_results[0].is_anomaly = 2;
          return data;
        })(),
        /hasil deteksi tidak valid/,
      ],
      [
        'catatan tindak lanjut deteksi',
        (() => {
          const data = clone();
          data.detection_results[0].follow_up_note = 123;
          return data;
        })(),
        /hasil deteksi tidak valid/,
      ],
      [
        'penganalisis deteksi tidak dikenal',
        (() => {
          const data = clone();
          data.detection_results[0].analyzed_by = 'tidak-dikenal';
          return data;
        })(),
        /hasil deteksi tidak valid/,
      ],
    ];

    for (const [label, payload, pattern] of cases) {
      const error = await expectApiError(api.importBackup(payload), 422, 'invalid_backup');
      assert.match(error.message, pattern, `Kasus ${label}: ${error.message}`);
    }
    assert.equal((await api.campaigns({})).total, 10);
    assert.equal(loadDb().users.length, 4);
    assert.equal((await api.me()).user.email, 'admin@monitor.local');
  });

  it('pemulihan tanpa akun Admin aktif di cadangan mengosongkan sesi dan meminta masuk ulang', async () => {
    await loginAs('admin');
    const { backup } = await captureBackup();
    const data = structuredClone(backup);
    const current = data.users.find((user: any) => user.email === 'admin@monitor.local');
    const otherAdmin = data.users.find((user: any) => user.email === 'bagas@monitor.local');
    assert.ok(current);
    assert.ok(otherAdmin);
    data.users = data.users.filter((user: any) => user.id !== current.id);
    for (const campaign of data.campaigns) {
      if (campaign.created_by === current.id) campaign.created_by = otherAdmin.id;
    }
    for (const row of data.performance_records) {
      if (row.input_by === current.id) row.input_by = otherAdmin.id;
    }
    for (const row of data.detection_results) {
      if (row.analyzed_by === current.id) row.analyzed_by = otherAdmin.id;
    }

    const result = await api.importBackup(data);
    assert.equal(result.requires_relogin, true);
    assert.match(result.message, /akun Admin Anda tidak ada di data cadangan/);
    assert.equal(result.counts.users, 3);
    assert.equal(result.counts.campaigns, 10);
    assert.equal(getStoredToken(), null);
    assert.equal(getStoredUser(), null);
    await expectApiError(api.me(), 401, 'not_authenticated');
    await expectApiError(api.dashboard({}), 401, 'not_authenticated');

    // Admin lain yang ada di cadangan tetap dapat masuk.
    const login = await api.login('bagas@monitor.local', 'Admin123!');
    storeAuth(login.access_token, login.user);
    assert.equal((await api.me()).user.email, 'bagas@monitor.local');
  });

  it('pemulihan ketika role Admin aktif diturunkan juga meminta masuk ulang', async () => {
    await loginAs('admin');
    const { backup } = await captureBackup();
    const data = structuredClone(backup);
    const current = data.users.find((user: any) => user.email === 'admin@monitor.local');
    current.role = 'marketing_staff';
    const result = await api.importBackup(data);
    assert.equal(result.requires_relogin, true);
    assert.match(result.message, /akun Admin Anda tidak ada di data cadangan/);
    assert.equal(getStoredToken(), null);
    await expectApiError(api.me(), 401, 'not_authenticated');
  });

  it('reset data demo mengembalikan seed bersih dan mempertahankan sesi Admin seed', async () => {
    await loginAs('admin');
    await createTestCampaign({ name: 'Kampanye Sementara' });
    const listingBefore = await api.campaigns({});
    assert.equal(listingBefore.total, 11);
    // Hapus satu kampanye seed untuk memastikan reset memulihkan yang hilang.
    const deleted = await api.deleteCampaign('534a0ff1-6f6c-53e0-b34b-5605a3ee515b');
    assert.equal(deleted.deleted_performance_rows, 40);

    const result = await api.resetDemoData();
    assert.equal(result.requires_relogin, false);
    assert.deepEqual(result.counts, SEED_COUNTS);
    assert.equal(
      result.message,
      'Data demo berhasil dikembalikan ke kondisi awal (10 kampanye, 455 data performa, 455 hasil deteksi).',
    );
    assert.ok(getStoredToken());
    assert.equal((await api.me()).user.email, 'admin@monitor.local');

    const listing = await api.campaigns({});
    assert.equal(listing.total, 10);
    assert.ok(!listing.campaigns.some((item) => item.name === 'Kampanye Sementara'));
    const detail = await api.campaign('534a0ff1-6f6c-53e0-b34b-5605a3ee515b');
    assert.equal(detail.campaign.name, 'Gen Z Discovery Push');
    assert.equal(detail.series.length, 40);
    assert.equal(loadDb().performance_records.length, 455);
    assert.equal(loadDb().detection_results.length, 455);
    assert.deepEqual(loadDb().users.map((user) => user.email).sort(), [
      'admin@monitor.local',
      'bagas@monitor.local',
      'dimas@monitor.local',
      'staff@monitor.local',
    ]);
  });

  it('reset data demo oleh Admin yang tidak ada di seed meminta masuk ulang', async () => {
    await loginAs('admin');
    const created = await api.createUser({
      full_name: 'Admin Baru',
      email: 'admin.baru@monitor.local',
      password: 'AdminBaru123!',
      role: 'admin',
    });
    assert.equal(created.user.role, 'admin');
    const login = await api.login('admin.baru@monitor.local', 'AdminBaru123!');
    storeAuth(login.access_token, login.user);
    assert.equal((await api.me()).user.email, 'admin.baru@monitor.local');

    const result = await api.resetDemoData();
    assert.equal(result.requires_relogin, true);
    assert.equal(
      result.message,
      'Data demo berhasil dikembalikan ke kondisi awal, tetapi akun Admin Anda tidak ada di data demo. Silakan masuk kembali.',
    );
    assert.deepEqual(result.counts, SEED_COUNTS);
    assert.equal(getStoredToken(), null);
    assert.equal(getStoredUser(), null);
    await expectApiError(api.me(), 401, 'not_authenticated');
    await loginAs('admin');
    assert.equal((await api.me()).user.email, 'admin@monitor.local');
  });
});

describe('Penyimpanan lokal: kuota penuh, fallback memori, dan database rusak', () => {
  beforeEach(() => {
    resetTestState();
    clearMemoryFallback();
  });

  it('kuota penuh saat menulis database menghasilkan error 507 storage_full tanpa merusak data lama', async () => {
    const storage = resetTestState();
    await loginAs('admin');
    const downloads = installDownloadStub();
    await api.downloadBackup();
    const backupText = await lastDownload(downloads).blob.text();
    assert.ok(backupText.length > 0);
    storage.failWrites = true;

    const createError = await expectApiError(
      api.createCampaign({
        name: 'Kampanye Gagal Simpan',
        client_name: 'Klien Uji',
        channel: 'Google Ads',
        start_date: '2026-01-01',
        end_date: '2026-04-01',
        total_budget: 1_000_000,
        status: 'active',
      }),
      507,
      'storage_full',
    );
    assert.match(createError.message, /Penyimpanan lokal browser penuh/);
    const stored = JSON.parse(storage.getItem(DB_STORAGE_KEY) as string);
    assert.equal(stored.campaigns.length, 10);
    assert.ok(!stored.campaigns.some((item: any) => item.name === 'Kampanye Gagal Simpan'));
    assert.equal((await api.campaigns({})).total, 10);

    // Pulihkan cadangan saat kuota penuh juga gagal sebelum mengubah auth.
    await expectApiError(api.importBackup(backupText), 507, 'storage_full');
    assert.ok(getStoredToken());
    assert.deepEqual(loadDb().campaigns.length, 10);
    await expectApiError(api.resetDemoData(), 507, 'storage_full');
    assert.ok(getStoredToken());
    assert.equal((await api.me()).user.email, 'admin@monitor.local');
  });

  it('database lokal rusak, versi skema salah, atau field hilang dipulihkan ke seed', async () => {
    const storage = resetTestState();
    await loginAs('admin');
    const seeded = JSON.parse(storage.getItem(DB_STORAGE_KEY) as string);
    assert.equal(seeded.schema_version, 1);
    assert.equal(seeded.campaigns.length, 10);

    storage.setItem(DB_STORAGE_KEY, '{json-rusak');
    assert.equal((await api.campaigns({})).total, 10);
    assert.equal(JSON.parse(storage.getItem(DB_STORAGE_KEY) as string).campaigns.length, 10);

    storage.setItem(DB_STORAGE_KEY, JSON.stringify({ ...seeded, schema_version: 99 }));
    assert.equal((await api.campaigns({})).total, 10);
    assert.equal(JSON.parse(storage.getItem(DB_STORAGE_KEY) as string).schema_version, 1);

    storage.setItem(
      DB_STORAGE_KEY,
      JSON.stringify({ schema_version: 1, users: seeded.users, campaigns: seeded.campaigns }),
    );
    assert.equal((await api.campaigns({})).total, 10);
    const repaired = JSON.parse(storage.getItem(DB_STORAGE_KEY) as string);
    assert.equal(repaired.performance_records.length, 455);
    assert.equal(repaired.detection_results.length, 455);
    assert.equal((await api.me()).user.email, 'admin@monitor.local');
  });

  it('penyimpanan tanpa localStorage memakai fallback memori untuk baca/tulis/hapus', () => {
    Object.defineProperty(globalThis, 'localStorage', {
      value: undefined,
      configurable: true,
      writable: true,
    });
    clearMemoryFallback();
    assert.equal(readItem('kunci'), null);
    writeItem('kunci', 'nilai');
    assert.equal(readItem('kunci'), 'nilai');
    assert.equal(readItem('kunci-lain'), null);
    removeItem('kunci');
    assert.equal(readItem('kunci'), null);
  });

  it('kegagalan non-kuota memakai fallback memori, sedangkan kuota dilempar ke pemanggil', () => {
    const fake: Storage = {
      length: 0,
      clear() {},
      getItem() {
        return null;
      },
      key() {
        return null;
      },
      removeItem() {},
      setItem() {
        const error = new Error('Akses ditolak');
        error.name = 'SecurityError';
        throw error;
      },
    };
    Object.defineProperty(globalThis, 'localStorage', {
      value: fake,
      configurable: true,
      writable: true,
    });
    clearMemoryFallback();
    writeItem('sementara', 'isi');
    assert.equal(readItem('sementara'), 'isi');

    Object.defineProperty(fake, 'setItem', {
      value() {
        const error = new Error('Kuota penuh');
        error.name = 'QuotaExceededError';
        throw error;
      },
      configurable: true,
    });
    assert.throws(
      () => writeItem('penuh', 'isi'),
      (error: unknown) => error instanceof Error && error.name === 'QuotaExceededError',
    );
    assert.equal(readItem('penuh'), null);

    Object.defineProperty(fake, 'setItem', {
      value() {
        const error = new Error('Kuota penuh Firefox');
        error.name = 'NS_ERROR_DOM_QUOTA_REACHED';
        throw error;
      },
      configurable: true,
    });
    assert.throws(
      () => writeItem('penuh2', 'isi'),
      (error: unknown) => error instanceof Error && error.name === 'NS_ERROR_DOM_QUOTA_REACHED',
    );
  });
});
