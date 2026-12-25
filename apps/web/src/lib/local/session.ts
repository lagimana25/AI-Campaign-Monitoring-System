/** Sesi lokal: token HMAC-SHA256 dengan masa berlaku, disimpan seperti kontrak lama. */
import type { User } from '../types';
import { base64UrlToBytes, bytesToBase64Url, hmacSha256, randomHexSecret, timingSafeEqualBytes, utf8 } from './crypto.ts';
import { readItem, removeItem, writeItem } from './storage.ts';

export const TOKEN_STORAGE_KEY = 'campaign-monitor-token';
const USER_STORAGE_KEY = 'campaign-monitor-user';
const SECRET_STORAGE_KEY = 'campaign-monitor-session-secret';
export const UNAUTHORIZED_EVENT = 'campaign-monitor:unauthorized';
export const ACCESS_TOKEN_EXPIRE_MINUTES = 480;

export interface TokenPayload {
  sub: string;
  email: string;
  role: string;
  iat: number;
  exp: number;
}

export function getStoredToken(): string | null {
  try {
    return readItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function getStoredUser(): User | null {
  try {
    const raw = readItem(USER_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as User;
    return parsed && parsed.id && parsed.role ? parsed : null;
  } catch {
    return null;
  }
}

export function storeAuth(token: string, user: User): void {
  try {
    writeItem(TOKEN_STORAGE_KEY, token);
    writeItem(USER_STORAGE_KEY, JSON.stringify(user));
  } catch {
    // Penyimpanan lokal tidak tersedia; sesi tetap berjalan di memori.
  }
}

export function storeUser(user: User): void {
  try {
    writeItem(USER_STORAGE_KEY, JSON.stringify(user));
  } catch {
    // abaikan
  }
}

export function clearStoredAuth(): void {
  try {
    removeItem(TOKEN_STORAGE_KEY);
    removeItem(USER_STORAGE_KEY);
  } catch {
    // abaikan
  }
}

function getSessionSecret(): string {
  let secret = readItem(SECRET_STORAGE_KEY);
  if (!secret) {
    secret = randomHexSecret(32);
    writeItem(SECRET_STORAGE_KEY, secret);
  }
  return secret;
}

export async function createAccessToken(user: Pick<User, 'id' | 'email' | 'role'>): Promise<{ token: string; expiresIn: number }> {
  const now = Math.floor(Date.now() / 1000);
  const expiresIn = ACCESS_TOKEN_EXPIRE_MINUTES * 60;
  const payload: TokenPayload = {
    sub: user.id,
    email: user.email,
    role: user.role,
    iat: now,
    exp: now + expiresIn,
  };
  const header = bytesToBase64Url(utf8(JSON.stringify({ alg: 'HS256', typ: 'JWT' })));
  const body = bytesToBase64Url(utf8(JSON.stringify(payload)));
  const unsigned = `${header}.${body}`;
  const signature = bytesToBase64Url(await hmacSha256(unsigned, getSessionSecret()));
  return { token: `${unsigned}.${signature}`, expiresIn };
}

export async function verifyAccessToken(token: string): Promise<TokenPayload | null> {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const [headerPart, bodyPart, signaturePart] = parts;
    const expected = await hmacSha256(`${headerPart}.${bodyPart}`, getSessionSecret());
    const actual = base64UrlToBytes(signaturePart);
    if (!timingSafeEqualBytes(actual, expected)) return null;
    const header = JSON.parse(new TextDecoder().decode(base64UrlToBytes(headerPart))) as { alg?: string };
    if (header.alg !== 'HS256') return null;
    const payload = JSON.parse(new TextDecoder().decode(base64UrlToBytes(bodyPart))) as TokenPayload;
    if (!payload || typeof payload.sub !== 'string' || typeof payload.exp !== 'number') return null;
    if (payload.exp <= Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch {
    return null;
  }
}
