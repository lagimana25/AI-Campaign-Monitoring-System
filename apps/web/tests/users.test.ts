import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { api, storeAuth } from '../src/lib/api.ts';
import { loadDb } from '../src/lib/local/db.ts';
import { ACCOUNTS, expectApiError, loginAs, loginSession, resetTestState } from './helpers.ts';

describe('Kelola pengguna (khusus Admin)', () => {
  beforeEach(() => {
    resetTestState();
  });

  it('daftar pengguna hanya untuk Admin, terurut role lalu nama, tanpa hash sandi', async () => {
    await expectApiError(api.users(), 401, 'not_authenticated');
    await loginAs('staff');
    await expectApiError(api.users(), 403, 'forbidden');

    await loginAs('admin');
    const { users } = await api.users();
    assert.equal(users.length, 4);
    assert.deepEqual(
      users.map((user) => user.full_name),
      ['Bagas Pratama', 'Rina Wulandari', 'Alya Putri', 'Dimas Saputra'],
    );
    assert.deepEqual(
      users.map((user) => user.role),
      ['admin', 'admin', 'marketing_staff', 'marketing_staff'],
    );
    assert.equal(users[0].role_label, 'Admin');
    assert.equal(users[2].role_label, 'Marketing Staff');
    assert.equal(JSON.stringify(users).includes('password'), false);
  });

  it('Admin dapat membuat pengguna baru dan sandi disimpan sebagai hash', async () => {
    await loginAs('admin');
    const created = await api.createUser({
      full_name: '  Nadia Baru  ',
      email: '  Nadia@Uji.Local ',
      password: 'Rahasia123!',
      role: 'marketing_staff',
    });
    assert.equal(created.message, 'Pengguna berhasil ditambahkan.');
    assert.equal(created.user.full_name, 'Nadia Baru');
    assert.equal(created.user.email, 'nadia@uji.local');
    assert.equal(created.user.role, 'marketing_staff');
    assert.equal(created.user.role_label, 'Marketing Staff');

    const db = loadDb();
    const stored = db.users.find((user) => user.email === 'nadia@uji.local');
    assert.ok(stored);
    assert.match(stored.password_hash, /^pbkdf2_sha256\$240000\$[0-9a-f]{32}\$[0-9a-f]{64}$/);
    assert.equal(JSON.stringify(db).includes('Rahasia123!'), false);

    const login = await api.login('nadia@uji.local', 'Rahasia123!');
    assert.equal(login.user.role, 'marketing_staff');

    const duplicate = await expectApiError(
      api.createUser({
        full_name: 'Nadia Lain',
        email: 'NADIA@uji.local',
        password: 'Rahasia123!',
        role: 'admin',
      }),
      409,
      'email_taken',
    );
    assert.ok(duplicate.fields.email);
  });

  it('validasi pembuatan pengguna berbahasa Indonesia', async () => {
    await loginAs('admin');
    const error = await expectApiError(
      api.createUser({
        full_name: 'X',
        email: 'bukan-email',
        password: '123',
        role: 'superuser' as never,
      }),
      422,
      'validation_error',
    );
    assert.ok(error.message.startsWith('Data yang dikirim tidak valid'));
    assert.deepEqual(
      Object.keys(error.fields).sort(),
      ['email', 'full_name', 'password', 'role'],
    );
    assert.match(error.fields.full_name, /minimal 2/);
    assert.match(error.fields.password, /minimal 8/);
    assert.equal(error.fields.role, 'Pilihan tidak valid.');
  });

  it('Admin dapat mengubah nama, role, dan kata sandi pengguna lain', async () => {
    await loginAs('admin');
    const created = await api.createUser({
      full_name: 'Nadia Baru',
      email: 'nadia@uji.local',
      password: 'Rahasia123!',
      role: 'marketing_staff',
    });
    const updated = await api.updateUser(created.user.id, {
      full_name: 'Nadia Admin',
      role: 'admin',
      password: 'RahasiaBaru456!',
    });
    assert.equal(updated.message, 'Data pengguna berhasil diperbarui.');
    assert.equal(updated.user.role, 'admin');
    assert.equal(updated.user.full_name, 'Nadia Admin');

    await expectApiError(api.login('nadia@uji.local', 'Rahasia123!'), 401, 'invalid_credentials');
    const relogin = await api.login('nadia@uji.local', 'RahasiaBaru456!');
    assert.equal(relogin.user.role, 'admin');
    storeAuth(relogin.access_token, relogin.user);
    assert.equal((await api.users()).users.length, 5);
  });

  it('Admin tidak dapat menurunkan role akunnya sendiri', async () => {
    const admin = await loginAs('admin');
    const error = await expectApiError(
      api.updateUser(admin.id, { role: 'marketing_staff' }),
      400,
      'cannot_demote_self',
    );
    assert.match(error.message, /tidak dapat mengubah role akun sendiri/);
  });

  it('Admin dapat mengubah kata sandi sendiri tanpa mengubah role', async () => {
    const admin = await loginAs('admin');
    const updated = await api.updateUser(admin.id, { password: 'AdminBaru789!' });
    assert.equal(updated.user.role, 'admin');
    assert.equal(updated.user.full_name, 'Rina Wulandari');
    await expectApiError(api.login(ACCOUNTS.admin.email, ACCOUNTS.admin.password), 401, 'invalid_credentials');
    const login = await api.login(ACCOUNTS.admin.email, 'AdminBaru789!');
    assert.equal(login.user.id, admin.id);
  });

  it('update pengguna: validasi, body kosong, dan pengguna tidak ditemukan', async () => {
    const admin = await loginAs('admin');
    const empty = await expectApiError(api.updateUser(admin.id, {}), 422, 'empty_update');
    assert.match(empty.message, /Tidak ada perubahan/);

    const invalid = await expectApiError(
      api.updateUser(admin.id, { full_name: 'A', password: '123', role: 'bos' as never }),
      422,
      'validation_error',
    );
    assert.deepEqual(Object.keys(invalid.fields).sort(), ['full_name', 'password', 'role']);

    const missing = await expectApiError(
      api.updateUser('tidak-ada', { full_name: 'Nama Lain' }),
      404,
      'user_not_found',
    );
    assert.match(missing.message, /tidak ditemukan/i);
  });

  it('Marketing Staff ditolak dari seluruh operasi kelola pengguna', async () => {
    const admin = await loginAs('admin');
    const adminId = admin.id;
    await loginSession('staff');
    await expectApiError(api.users(), 403, 'forbidden');
    await expectApiError(
      api.createUser({
        full_name: 'Coba Buat',
        email: 'coba@uji.local',
        password: 'Rahasia123!',
        role: 'admin',
      }),
      403,
      'forbidden',
    );
    const update = await expectApiError(
      api.updateUser(adminId, { role: 'marketing_staff' }),
      403,
      'forbidden',
    );
    assert.match(update.message, /tidak memiliki izin/);
  });
});
