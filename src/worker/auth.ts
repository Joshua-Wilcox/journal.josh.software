import type { Context } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import type { ApiTokenInfo, OAuthConnectionInfo, ScopeName, UserProfile } from '@shared/types';
import type { Env } from './env';
import { hashSecret, newId, randomToken, sha256Hex, verifySecret } from './crypto';
import { seedNewUserData } from './services/seed';

export const SESSION_COOKIE = 'journal_session';
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export interface AuthContext {
  userId: string;
  scopes: ScopeName[];
  authType: 'session' | 'api_token' | 'oauth';
  sessionId?: string;
  oauthClientId?: string;
  resource?: string | null;
}

export function hasScope(auth: AuthContext, required: ScopeName): boolean {
  return auth.scopes.includes('admin') || auth.scopes.includes(required);
}

interface UserRow {
  id: string;
  email: string;
  display_name: string;
  password_hash: string;
  password_salt: string;
  pin_hash: string | null;
  pin_salt: string | null;
  pin_lock_timeout_minutes: number;
  created_at: string;
}

export async function getUserProfile(db: D1Database, userId: string): Promise<UserProfile | null> {
  const row = await db
    .prepare(
      `SELECT u.id, u.email, u.display_name, u.pin_hash, u.pin_lock_timeout_minutes, u.created_at,
              (SELECT COUNT(*) FROM passkeys p WHERE p.user_id = u.id) AS passkey_count
       FROM users u WHERE u.id = ?`
    )
    .bind(userId)
    .first<{
      id: string;
      email: string;
      display_name: string;
      pin_hash: string | null;
      pin_lock_timeout_minutes: number;
      created_at: string;
      passkey_count: number;
    }>();

  if (!row) return null;
  return {
    id: row.id,
    email: row.email,
    displayName: row.display_name,
    hasPinLock: Boolean(row.pin_hash),
    pinLockTimeoutMinutes: row.pin_lock_timeout_minutes ?? 5,
    hasPasskey: (row.passkey_count ?? 0) > 0,
    createdAt: row.created_at,
  };
}

export async function registerUser(
  db: D1Database,
  input: { email: string; password: string; displayName: string; timezone?: string }
): Promise<{ user: UserProfile; sessionToken: string; sessionId: string }> {
  const email = input.email.trim().toLowerCase();
  const existing = await db.prepare('SELECT id FROM users WHERE email = ?').bind(email).first();
  if (existing) {
    throw new Error('EMAIL_EXISTS');
  }

  const userId = newId();
  const now = new Date().toISOString();
  const { hash, salt } = await hashSecret(input.password);

  await db
    .prepare(
      `INSERT INTO users (id, email, display_name, password_hash, password_salt, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(userId, email, input.displayName.trim() || email.split('@')[0], hash, salt, now, now)
    .run();

  await seedNewUserData(db, userId, input.timezone || 'UTC');

  const { token, sessionId } = await createSession(db, userId, 'Initial Device');
  const user = (await getUserProfile(db, userId))!;
  return { user, sessionToken: token, sessionId };
}

export async function loginUser(
  db: D1Database,
  input: { email: string; password: string; deviceName?: string }
): Promise<{ user: UserProfile; sessionToken: string; sessionId: string } | null> {
  const email = input.email.trim().toLowerCase();
  const row = await db
    .prepare(
      'SELECT id, email, display_name, password_hash, password_salt, pin_hash, pin_salt, pin_lock_timeout_minutes, created_at FROM users WHERE email = ?'
    )
    .bind(email)
    .first<UserRow>();

  if (!row) return null;
  const ok = await verifySecret(input.password, row.password_hash, row.password_salt);
  if (!ok) return null;

  const { token, sessionId } = await createSession(db, row.id, input.deviceName || 'Web Browser');
  const user = (await getUserProfile(db, row.id))!;
  return { user, sessionToken: token, sessionId };
}

export async function createSession(
  db: D1Database,
  userId: string,
  deviceName = 'Web Browser'
): Promise<{ token: string; sessionId: string }> {
  const sessionId = newId();
  const token = `jses_${randomToken(32)}`;
  const tokenHash = await sha256Hex(token);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + SESSION_TTL_MS).toISOString();

  await db
    .prepare(
      `INSERT INTO sessions (id, user_id, token_hash, device_name, expires_at, created_at, last_seen_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(sessionId, userId, tokenHash, deviceName.slice(0, 120), expiresAt, now.toISOString(), now.toISOString())
    .run();

  return { token, sessionId };
}

export function attachSessionCookie<E extends { Bindings: Env }>(c: Context<E>, token: string): void {
  const url = new URL(c.req.url);
  const isSecure = url.protocol === 'https:';
  setCookie(c, SESSION_COOKIE, token, {
    httpOnly: true,
    secure: isSecure,
    sameSite: 'Lax',
    path: '/',
    maxAge: Math.floor(SESSION_TTL_MS / 1000),
  });
}

export function clearSessionCookie<E extends { Bindings: Env }>(c: Context<E>): void {
  deleteCookie(c, SESSION_COOKIE, { path: '/' });
}

export async function resolveAuth<E extends { Bindings: Env }>(c: Context<E>): Promise<AuthContext | null> {
  const db = c.env.DB;
  const nowIso = new Date().toISOString();

  const authHeader = c.req.header('Authorization');
  if (authHeader && authHeader.toLowerCase().startsWith('bearer ')) {
    const rawToken = authHeader.slice(7).trim();
    if (!rawToken) return null;
    const tokenHash = await sha256Hex(rawToken);

    if (rawToken.startsWith('jnl_')) {
      const tokenRow = await db
        .prepare('SELECT id, user_id, scopes, expires_at FROM api_tokens WHERE token_hash = ?')
        .bind(tokenHash)
        .first<{ id: string; user_id: string; scopes: string; expires_at: string | null }>();
      if (!tokenRow) return null;
      if (tokenRow.expires_at && tokenRow.expires_at < nowIso) return null;

      await db.prepare('UPDATE api_tokens SET last_used_at = ? WHERE id = ?').bind(nowIso, tokenRow.id).run();
      let scopes: ScopeName[] = ['read', 'write', 'analytics'];
      try {
        scopes = JSON.parse(tokenRow.scopes);
      } catch {
        // default scopes
      }
      return { userId: tokenRow.user_id, scopes, authType: 'api_token' };
    }

    if (rawToken.startsWith('oat_')) {
      const oauthRow = await db
        .prepare('SELECT user_id, client_id, scope, expires_at, resource FROM oauth_tokens WHERE token_hash = ?')
        .bind(tokenHash)
        .first<{ user_id: string; client_id: string; scope: string; expires_at: string; resource: string | null }>();
      if (!oauthRow || oauthRow.expires_at < nowIso) return null;
      await db.prepare('UPDATE oauth_tokens SET last_used_at = ? WHERE token_hash = ?').bind(nowIso, tokenHash).run();
      const scopes = oauthRow.scope
        .split(/\s+/)
        .filter((s): s is ScopeName => ['read', 'write', 'analytics', 'admin'].includes(s));
      return {
        userId: oauthRow.user_id,
        scopes: scopes.length ? scopes : ['read'],
        authType: 'oauth',
        oauthClientId: oauthRow.client_id,
        resource: oauthRow.resource,
      };
    }

    return null;
  }

  const cookieToken = getCookie(c, SESSION_COOKIE);
  if (!cookieToken) return null;
  const tokenHash = await sha256Hex(cookieToken);
  const session = await db
    .prepare('SELECT id, user_id, expires_at FROM sessions WHERE token_hash = ?')
    .bind(tokenHash)
    .first<{ id: string; user_id: string; expires_at: string }>();

  if (!session || session.expires_at < nowIso) return null;
  await db.prepare('UPDATE sessions SET last_seen_at = ? WHERE id = ?').bind(nowIso, session.id).run();
  return {
    userId: session.user_id,
    scopes: ['read', 'write', 'analytics', 'admin'],
    authType: 'session',
    sessionId: session.id,
  };
}

export async function createApiToken(
  db: D1Database,
  userId: string,
  name: string,
  scopes: ScopeName[],
  expiresInDays?: number | null
): Promise<{ token: string; info: ApiTokenInfo }> {
  const id = newId();
  const raw = `jnl_${randomToken(32)}`;
  const prefix = raw.slice(0, 12);
  const tokenHash = await sha256Hex(raw);
  const now = new Date();
  const expiresAt = expiresInDays ? new Date(now.getTime() + expiresInDays * 86400000).toISOString() : null;

  await db
    .prepare(
      `INSERT INTO api_tokens (id, user_id, name, token_prefix, token_hash, scopes, last_used_at, expires_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?)`
    )
    .bind(id, userId, name.trim(), prefix, tokenHash, JSON.stringify(scopes), expiresAt, now.toISOString())
    .run();

  return {
    token: raw,
    info: {
      id,
      name: name.trim(),
      tokenPrefix: prefix,
      scopes,
      lastUsedAt: null,
      expiresAt,
      createdAt: now.toISOString(),
    },
  };
}

export async function listApiTokens(db: D1Database, userId: string): Promise<ApiTokenInfo[]> {
  const { results } = await db
    .prepare(
      'SELECT id, name, token_prefix, scopes, last_used_at, expires_at, created_at FROM api_tokens WHERE user_id = ? ORDER BY created_at DESC'
    )
    .bind(userId)
    .all<{
      id: string;
      name: string;
      token_prefix: string;
      scopes: string;
      last_used_at: string | null;
      expires_at: string | null;
      created_at: string;
    }>();

  return results.map((r) => ({
    id: r.id,
    name: r.name,
    tokenPrefix: r.token_prefix,
    scopes: JSON.parse(r.scopes) as ScopeName[],
    lastUsedAt: r.last_used_at,
    expiresAt: r.expires_at,
    createdAt: r.created_at,
  }));
}

export async function listOAuthConnections(db: D1Database, userId: string): Promise<OAuthConnectionInfo[]> {
  const { results } = await db
    .prepare(
      `SELECT t.client_id,
              c.client_name,
              c.client_uri,
              c.is_cimd,
              t.scope,
              t.created_at,
              t.last_used_at,
              t.expires_at
       FROM oauth_tokens t
       JOIN oauth_clients c ON c.client_id = t.client_id
       WHERE t.user_id = ?
       ORDER BY COALESCE(t.last_used_at, t.created_at) DESC`
    )
    .bind(userId)
    .all<{
      client_id: string;
      client_name: string;
      client_uri: string | null;
      is_cimd: number;
      scope: string;
      created_at: string;
      last_used_at: string | null;
      expires_at: string;
    }>();

  const byClient = new Map<string, OAuthConnectionInfo>();
  for (const r of results) {
    const parsedScopes = r.scope
      .split(/\s+/)
      .filter((s): s is ScopeName => ['read', 'write', 'analytics', 'admin'].includes(s));
    const existing = byClient.get(r.client_id);
    if (!existing) {
      byClient.set(r.client_id, {
        clientId: r.client_id,
        clientName: r.client_name,
        clientUri: r.client_uri,
        scopes: parsedScopes.length ? parsedScopes : ['read'],
        connectedAt: r.created_at,
        lastUsedAt: r.last_used_at,
        expiresAt: r.expires_at,
        isCimd: Boolean(r.is_cimd),
      });
    } else {
      const merged = new Set<ScopeName>([...existing.scopes, ...parsedScopes]);
      existing.scopes = Array.from(merged);
      if (r.created_at < existing.connectedAt) existing.connectedAt = r.created_at;
      if (r.last_used_at && (!existing.lastUsedAt || r.last_used_at > existing.lastUsedAt)) {
        existing.lastUsedAt = r.last_used_at;
      }
      if (r.expires_at > existing.expiresAt) existing.expiresAt = r.expires_at;
    }
  }
  return Array.from(byClient.values());
}

export async function revokeOAuthConnection(db: D1Database, userId: string, clientId: string): Promise<void> {
  await db.batch([
    db.prepare('DELETE FROM oauth_tokens WHERE user_id = ? AND client_id = ?').bind(userId, clientId),
    db.prepare('DELETE FROM oauth_codes WHERE user_id = ? AND client_id = ?').bind(userId, clientId),
  ]);
}

export async function setPinLock(
  db: D1Database,
  userId: string,
  pin: string | null,
  timeoutMinutes = 5
): Promise<void> {
  const now = new Date().toISOString();
  if (!pin) {
    await db
      .prepare('UPDATE users SET pin_hash = NULL, pin_salt = NULL, updated_at = ? WHERE id = ?')
      .bind(now, userId)
      .run();
    return;
  }
  const { hash, salt } = await hashSecret(pin);
  await db
    .prepare(
      'UPDATE users SET pin_hash = ?, pin_salt = ?, pin_lock_timeout_minutes = ?, updated_at = ? WHERE id = ?'
    )
    .bind(hash, salt, Math.max(0, Math.min(120, timeoutMinutes)), now, userId)
    .run();
}

export async function verifyPinLock(db: D1Database, userId: string, pin: string): Promise<boolean> {
  const row = await db
    .prepare('SELECT pin_hash, pin_salt FROM users WHERE id = ?')
    .bind(userId)
    .first<{ pin_hash: string | null; pin_salt: string | null }>();
  if (!row?.pin_hash || !row.pin_salt) return true;
  return verifySecret(pin, row.pin_hash, row.pin_salt);
}

export async function createWebAuthnChallenge(db: D1Database, userId: string, kind: 'register' | 'unlock'): Promise<string> {
  const id = newId();
  const challenge = randomToken(32);
  const expiresAt = new Date(Date.now() + 5 * 60 * 1000).toISOString();
  await db
    .prepare('INSERT INTO auth_challenges (id, user_id, challenge, kind, expires_at) VALUES (?, ?, ?, ?, ?)')
    .bind(id, userId, challenge, kind, expiresAt)
    .run();
  return challenge;
}

export async function savePasskeyCredential(
  db: D1Database,
  userId: string,
  input: { credentialId: string; publicKeyB64: string; deviceName?: string }
): Promise<void> {
  const now = new Date().toISOString();
  await db
    .prepare(
      `INSERT INTO passkeys (id, user_id, credential_id, public_key_b64, counter, device_name, created_at)
       VALUES (?, ?, ?, ?, 0, ?, ?)`
    )
    .bind(newId(), userId, input.credentialId, input.publicKeyB64, input.deviceName || 'Biometric Passkey', now)
    .run();
}

export async function listPasskeys(db: D1Database, userId: string) {
  const { results } = await db
    .prepare('SELECT id, credential_id, device_name, created_at FROM passkeys WHERE user_id = ? ORDER BY created_at DESC')
    .bind(userId)
    .all<{ id: string; credential_id: string; device_name: string; created_at: string }>();
  return results.map((r) => ({
    id: r.id,
    credentialId: r.credential_id,
    deviceName: r.device_name,
    createdAt: r.created_at,
  }));
}
