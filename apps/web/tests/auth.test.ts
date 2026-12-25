import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import {
  api,
  clearStoredAuth,
  errorMessage,
  getStoredToken,
  isApiError,
  storeAuth,
} from '../src/lib/api.ts';
import { createAccessToken, verifyAccessToken } from '../src/lib/local/session.ts';
import { DB_STORAGE_KEY, loadDb } from '../src/lib/local/db.ts';
import { ACCOUNTS, expectApiError, loginAs, loginSession, resetTestState } from './helpers.ts';

describe('Autentikasi lokal & sesi', () => {
  beforeEach(() => {
    resetTestState();
  });

  it('login berhasil menormalkan email dan mengembalikan token + user aman', async () => {
    const response = await api.login('  ADMIN@monitor.local ', ACCOUNTS.admin.password);
    assert.equal(response.token_type, 'bearer');
    assert.ok(response.access_token.split('.').length === 3);
    assert.equal(response.expires_in, 480 * 60);
    assert.equal(response.user.email, 'admin@monitor.local');
    assert.equal(response.user.role, 'admin');
    assert.equal(response.user.role_label, 'Admin');
    assert.equal('password' in response.user, false);
    assert.equal(JSON.stringify(response.user).toLowerCase().includes('password'), false);
  });

  it('login gagal untuk kata sandi salah atau email tidak dikenal', async () => {
    await expectApiError(api.login('admin@monitor.local', 'salah'), 401, 'invalid_credentials');
    await expectApiError(api.login('tidak.ada@monitor.local', 'Admin123!'), 401, 'invalid_credentials');
  });

  it('login memvalidasi field kosong/terlalu pendek', async () => {
    const error = await expectApiError(api.login('', ''), 422, 'validation_error');
    assert.ok(error.fields.email);
    assert.ok(error.fields.password);
  });

  it('me membutuhkan token dan mengembalikan user dari token tersimpan', async () => {
    await expectApiError(api.me(), 401, 'not_authenticated');
    const session = await loginSession('staff');
    assert.equal(getStoredToken(), session.access_token);
    const me = await api.me();
    assert.equal(me.user.email, 'staff@monitor.local');
    assert.equal(me.user.role, 'marketing_staff');
  });

  it('me menolak token rusak, token kedaluwarsa, dan akun yang sudah dihapus', async () => {
    const session = await loginSession('admin');
    // Token dirusak tanda tangannya
    const [h, p, s] = session.access_token.split('.');
    storeAuth(`${h}.${p}.${s.slice(0, -2)}xx`, session.user);
    await expectApiError(api.me(), 401, 'invalid_token');

    // Token kedaluwarsa (exp lampau)
    const expired = await createAccessToken({
      id: session.user.id,
      email: session.user.email,
      role: 'admin',
    });
    const payload = JSON.parse(atob(expired.token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))) as {
      exp: number;
    };
    const originalNow = Date.now;
    try {
      Date.now = () => (payload.exp + 10) * 1000;
      storeAuth(expired.token, session.user);
      assert.equal(await verifyAccessToken(expired.token), null);
      await expectApiError(api.me(), 401, 'invalid_token');
    } finally {
      Date.now = originalNow;
    }

    // Akun dihapus dari database (simulasi restore tanpa akun ini)
    const fresh = await loginSession('admin');
    const db = loadDb();
    db.users = db.users.filter((item) => item.id !== session.user.id);
    localStorage.setItem(DB_STORAGE_KEY, JSON.stringify(db));
    storeAuth(fresh.access_token, fresh.user);
    const error = await expectApiError(api.me(), 401, 'invalid_token');
    assert.match(error.message, /tidak ditemukan/i);
  });

  it('logout mengembalikan pesan dan membutuhkan sesi', async () => {
    await expectApiError(api.logout(), 401, 'not_authenticated');
    await loginSession('staff');
    const response = await api.logout();
    assert.equal(response.message, 'Anda telah keluar dari sistem.');
  });

  it('registrasi mandiri membuat Marketing Staff dan langsung memberi sesi', async () => {
    const response = await api.register({
      full_name: '  Rina Marketing  ',
      email: '  RINA@Contoh.local ',
      password: 'Rahasia123!',
    });
    assert.ok(response.access_token);
    assert.ok(response.message.includes('Marketing Staff'));
    assert.equal(response.user.full_name, 'Rina Marketing');
    assert.equal(response.user.email, 'rina@contoh.local');
    assert.equal(response.user.role, 'marketing_staff');
    assert.equal(response.user.role_label, 'Marketing Staff');

    // email ganda (case-insensitive)
    const duplicate = await expectApiError(
      api.register({ full_name: 'Rina Lain', email: 'rina@contoh.local', password: 'Rahasia123!' }),
      409,
      'email_taken',
    );
    assert.ok(duplicate.fields.email);

    // login dengan akun baru
    const login = await api.login('rina@contoh.local', 'Rahasia123!');
    assert.equal(login.user.id, response.user.id);
  });

  it('registrasi memvalidasi nama, email, dan kata sandi', async () => {
    const short = await expectApiError(
      api.register({ full_name: 'A', email: 'a@b', password: '1234567' }),
      422,
      'validation_error',
    );
    assert.ok(short.fields.full_name);
    assert.ok(short.fields.email);
    assert.ok(short.fields.password);

    const spaces = await expectApiError(
      api.register({ full_name: '   ', email: 'tanpa-at.local', password: 'Rahasia123!' }),
      422,
      'validation_error',
    );
    assert.ok(spaces.fields.full_name);
    assert.ok(spaces.fields.email);

    const badEmail = await expectApiError(
      api.register({ full_name: 'Nama Valid', email: 'nama@localhost', password: 'Rahasia123!' }),
      422,
      'validation_error',
    );
    assert.equal(badEmail.fields.email, 'Format email tidak valid.');
  });

  it('menyimpan password sebagai hash PBKDF2 dan tidak menyimpan sandi mentah', async () => {
    await api.register({ full_name: 'Hash Test', email: 'hash@contoh.local', password: 'Rahasia123!' });
    const db = loadDb();
    const user = db.users.find((item) => item.email === 'hash@contoh.local');
    assert.ok(user);
    assert.match(user.password_hash, /^pbkdf2_sha256\$240000\$[0-9a-f]{32}\$[0-9a-f]{64}$/);
    assert.equal(JSON.stringify(db).includes('Rahasia123!'), false);
  });

  it('errorMessage dan isApiError bekerja untuk error lokal maupun umum', () => {
    const error = new Error('Contoh');
    assert.equal(errorMessage(error), 'Contoh');
    assert.equal(errorMessage(null, 'fallback'), 'fallback');
    assert.equal(isApiError(error), false);
    clearStoredAuth();
  });
});
