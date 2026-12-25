/** Layanan kelola pengguna (khusus Admin). */
import type { Role, User, UserCreatePayload, UserUpdatePayload } from '../types';
import { requireAdmin, requireUser, isValidEmail } from './auth.ts';
import { hashPassword, newUuid } from './crypto.ts';
import { loadDb, saveDb, type StoredUser } from './db.ts';
import { ROLES, serializeUser, utcNow } from './domain.ts';
import { ApiError } from './errors.ts';
import {
  checkString,
  isPlainObject,
  throwIfFields,
  validationFail,
} from './validate.ts';

function sortUsers(users: StoredUser[]): StoredUser[] {
  return [...users].sort((a, b) => {
    const roleOrder = a.role === b.role ? 0 : a.role === 'admin' ? -1 : 1;
    if (roleOrder !== 0) return roleOrder;
    return a.full_name.toLowerCase().localeCompare(b.full_name.toLowerCase());
  });
}

export async function listUsers(): Promise<{ users: User[] }> {
  const db = loadDb();
  const current = await requireUser(db);
  requireAdmin(current);
  return { users: sortUsers(db.users).map(serializeUser) };
}

function validateUserCreate(payload: unknown): UserCreatePayload {
  if (!isPlainObject(payload)) validationFail({ form: 'Data yang dikirim tidak valid.' });
  const fields: Record<string, string> = {};
  const fullNameRaw = checkString(fields, 'full_name', payload.full_name, { min: 2, max: 100 });
  const emailRaw = checkString(fields, 'email', payload.email, { min: 5, max: 254 });
  const password = checkString(fields, 'password', payload.password, { min: 8, max: 128 });
  let role = payload.role;
  if (role === undefined || role === null) {
    fields.role = 'Kolom ini wajib diisi.';
  } else if (typeof role !== 'string' || !ROLES.includes(role as Role)) {
    fields.role = 'Pilihan tidak valid.';
    role = undefined;
  }

  let fullName = fullNameRaw ?? '';
  if (fullNameRaw !== null) {
    fullName = fullNameRaw.trim();
    if (fullName.length < 2) fields.full_name = 'Nama lengkap minimal 2 karakter.';
  }
  let email = emailRaw ?? '';
  if (emailRaw !== null) {
    email = emailRaw.trim().toLowerCase();
    if (!isValidEmail(email)) fields.email = 'Format email tidak valid.';
  }
  throwIfFields(fields);
  return {
    full_name: fullName,
    email,
    password: password as string,
    role: role as Role,
  };
}

export async function createUser(
  payload: UserCreatePayload,
): Promise<{ message: string; user: User }> {
  const db = loadDb();
  const current = await requireUser(db);
  requireAdmin(current);
  const cleaned = validateUserCreate(payload);
  if (db.users.some((item) => item.email.toLowerCase() === cleaned.email)) {
    throw new ApiError(
      409,
      'email_taken',
      'Email sudah digunakan oleh akun lain.',
      { email: 'Email sudah terdaftar.' },
    );
  }
  const record: StoredUser = {
    id: newUuid(),
    full_name: cleaned.full_name,
    email: cleaned.email,
    password_hash: await hashPassword(cleaned.password),
    role: cleaned.role,
    created_at: utcNow(),
  };
  db.users.push(record);
  saveDb(db);
  return { message: 'Pengguna berhasil ditambahkan.', user: serializeUser(record) };
}

interface CleanUpdate {
  full_name?: string;
  role?: Role;
  password?: string;
}

function validateUserUpdate(payload: unknown): { updates: CleanUpdate } {
  if (!isPlainObject(payload)) validationFail({ form: 'Data yang dikirim tidak valid.' });
  const fields: Record<string, string> = {};
  const updates: CleanUpdate = {};

  if (payload.full_name !== undefined && payload.full_name !== null) {
    const raw = checkString(fields, 'full_name', payload.full_name, { min: 2, max: 100 });
    if (raw !== null) {
      const trimmed = raw.trim();
      if (trimmed.length < 2) fields.full_name = 'Nama terlalu pendek.';
      else updates.full_name = trimmed;
    }
  }
  if (payload.role !== undefined && payload.role !== null) {
    if (typeof payload.role !== 'string' || !ROLES.includes(payload.role as Role)) {
      fields.role = 'Pilihan tidak valid.';
    } else {
      updates.role = payload.role as Role;
    }
  }
  if (payload.password !== undefined && payload.password !== null) {
    const password = checkString(fields, 'password', payload.password, { min: 8, max: 128 });
    if (password !== null) updates.password = password;
  }
  throwIfFields(fields);
  return { updates };
}

export async function updateUser(
  userId: string,
  payload: UserUpdatePayload,
): Promise<{ message: string; user: User }> {
  const db = loadDb();
  const current = await requireUser(db);
  requireAdmin(current);
  const { updates } = validateUserUpdate(payload);
  const target = db.users.find((item) => item.id === userId);
  if (!target) {
    throw new ApiError(404, 'user_not_found', 'Pengguna tidak ditemukan.');
  }
  if (
    Object.keys(updates).length === 0 ||
    (updates.full_name === undefined && updates.role === undefined && updates.password === undefined)
  ) {
    throw new ApiError(422, 'empty_update', 'Tidak ada perubahan yang dikirim.');
  }
  if (updates.full_name !== undefined && updates.full_name.trim().length < 2) {
    throw new ApiError(422, 'validation_error', 'Nama lengkap minimal 2 karakter.', {
      full_name: 'Nama terlalu pendek.',
    });
  }
  if (userId === current.id && updates.role && updates.role !== target.role) {
    throw new ApiError(
      400,
      'cannot_demote_self',
      'Anda tidak dapat mengubah role akun sendiri. Minta Admin lain untuk melakukannya.',
    );
  }
  if (updates.full_name !== undefined) target.full_name = updates.full_name.trim();
  if (updates.role !== undefined) target.role = updates.role;
  if (updates.password !== undefined) target.password_hash = await hashPassword(updates.password);
  saveDb(db);
  return { message: 'Data pengguna berhasil diperbarui.', user: serializeUser(target) };
}
