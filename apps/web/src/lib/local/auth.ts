/** Layanan autentikasi & sesi lokal (login, register, me, logout). */
import type { LoginResponse, RegisterPayload, Role, User } from '../types';
import { hashPassword, newUuid, verifyPassword } from './crypto.ts';
import { loadDb, saveDb, type LocalDatabase, type StoredUser } from './db.ts';
import { serializeUser, utcNow } from './domain.ts';
import { ApiError } from './errors.ts';
import { createAccessToken, getStoredToken, verifyAccessToken } from './session.ts';
import {
  checkString,
  isPlainObject,
  throwIfFields,
  validationFail,
} from './validate.ts';

export const SELF_REGISTER_ROLE: Role = 'marketing_staff';
export const INVALID_CREDENTIALS_MESSAGE =
  'Email atau kata sandi salah. Periksa kembali kredensial Anda.';

export interface SessionUserResult {
  user: User;
  record: StoredUser;
}

export async function requireUser(db: LocalDatabase): Promise<StoredUser> {
  const token = getStoredToken();
  if (!token) {
    throw new ApiError(401, 'not_authenticated', 'Silakan masuk terlebih dahulu.');
  }
  const payload = await verifyAccessToken(token);
  if (!payload) {
    throw new ApiError(
      401,
      'invalid_token',
      'Sesi tidak valid atau sudah berakhir. Silakan masuk kembali.',
    );
  }
  const record = db.users.find((item) => item.id === payload.sub);
  if (!record) {
    throw new ApiError(
      401,
      'invalid_token',
      'Akun untuk sesi ini tidak ditemukan. Silakan masuk kembali.',
    );
  }
  return record;
}

export function requireAdmin(user: StoredUser): StoredUser {
  if (user.role !== 'admin') {
    throw new ApiError(
      403,
      'forbidden',
      'Akses ditolak. Role Anda tidak memiliki izin untuk tindakan ini.',
    );
  }
  return user;
}

export function requireStaff(user: StoredUser): StoredUser {
  if (user.role !== 'marketing_staff') {
    throw new ApiError(
      403,
      'forbidden',
      'Akses ditolak. Role Anda tidak memiliki izin untuk tindakan ini.',
    );
  }
  return user;
}

export function isValidEmail(email: string): boolean {
  if (email.includes(' ')) return false;
  if (!email.includes('@')) return false;
  const domain = email.split('@').at(-1) ?? '';
  return domain.includes('.');
}

function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

function validateLoginBody(payload: unknown): { email: string; password: string } {
  if (!isPlainObject(payload)) {
    validationFail({ form: 'Data yang dikirim tidak valid.' });
  }
  const fields: Record<string, string> = {};
  const emailRaw = checkString(fields, 'email', payload.email, { min: 3, max: 254 });
  const password = checkString(fields, 'password', payload.password, { min: 1, max: 200 });
  throwIfFields(fields);
  return { email: normalizeEmail(emailRaw as string), password: password as string };
}

export function validateRegisterBody(payload: unknown): RegisterPayload {
  if (!isPlainObject(payload)) {
    validationFail({ form: 'Data yang dikirim tidak valid.' });
  }
  const fields: Record<string, string> = {};
  const fullNameRaw = checkString(fields, 'full_name', payload.full_name, { min: 2, max: 100 });
  const emailRaw = checkString(fields, 'email', payload.email, { min: 5, max: 254 });
  const password = checkString(fields, 'password', payload.password, { min: 8, max: 128 });

  let fullName = fullNameRaw ?? '';
  if (fullNameRaw !== null) {
    fullName = fullNameRaw.trim();
    if (fullName.length < 2) fields.full_name = 'Nama lengkap minimal 2 karakter.';
  }
  let email = emailRaw ?? '';
  if (emailRaw !== null) {
    email = normalizeEmail(emailRaw);
    if (!isValidEmail(email)) fields.email = 'Format email tidak valid.';
  }
  throwIfFields(fields);
  return { full_name: fullName, email, password: password as string };
}

export async function issueSession(user: StoredUser): Promise<LoginResponse> {
  const serialized = serializeUser(user);
  const { token, expiresIn } = await createAccessToken(serialized);
  return {
    access_token: token,
    token_type: 'bearer',
    expires_in: expiresIn,
    user: serialized,
  };
}

export async function login(emailInput: string, passwordInput: string): Promise<LoginResponse> {
  const { email, password } = validateLoginBody({ email: emailInput, password: passwordInput });
  const db = loadDb();
  const row = db.users.find((item) => item.email.toLowerCase() === email);
  if (!row || !(await verifyPassword(password, row.password_hash))) {
    throw new ApiError(401, 'invalid_credentials', INVALID_CREDENTIALS_MESSAGE);
  }
  return issueSession(row);
}

export async function register(
  payload: RegisterPayload,
): Promise<LoginResponse & { message: string }> {
  const cleaned = validateRegisterBody(payload);
  const db = loadDb();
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
    role: SELF_REGISTER_ROLE,
    created_at: utcNow(),
  };
  db.users.push(record);
  saveDb(db);
  const session = await issueSession(record);
  return {
    message: 'Akun berhasil dibuat sebagai Marketing Staff. Anda langsung masuk ke sistem.',
    ...session,
  };
}

export async function me(): Promise<{ user: User }> {
  const db = loadDb();
  const user = await requireUser(db);
  return { user: serializeUser(user) };
}

export async function logout(): Promise<{ message: string }> {
  const db = loadDb();
  await requireUser(db);
  return { message: 'Anda telah keluar dari sistem.' };
}
