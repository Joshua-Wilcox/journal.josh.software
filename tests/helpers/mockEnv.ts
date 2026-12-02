import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import type { Env, WorkersAiBinding } from '@worker/env';
import { createApp } from '@worker/index';

const MIGRATIONS_DIR = path.resolve(process.cwd(), 'migrations');
const MIGRATION_SQL = fs
  .readdirSync(MIGRATIONS_DIR)
  .filter((f) => f.endsWith('.sql'))
  .sort()
  .map((f) => fs.readFileSync(path.join(MIGRATIONS_DIR, f), 'utf-8'))
  .join('\n;\n');

class SqliteD1PreparedStatement {
  private db: Database.Database;
  private sql: string;
  private params: unknown[] = [];

  constructor(db: Database.Database, sql: string) {
    this.db = db;
    this.sql = sql;
  }

  bind(...values: unknown[]) {
    this.params = values;
    return this;
  }

  async first<T = Record<string, unknown>>(colName?: string): Promise<T | null> {
    const stmt = this.db.prepare(this.sql);
    const row = stmt.get(...this.params) as Record<string, unknown> | undefined;
    if (!row) return null;
    if (colName) return (row[colName] as T) ?? null;
    return row as T;
  }

  async all<T = Record<string, unknown>>(): Promise<{ results: T[]; success: true; meta: Record<string, unknown> }> {
    const stmt = this.db.prepare(this.sql);
    const rows = stmt.all(...this.params) as T[];
    return { results: rows, success: true, meta: { changes: 0 } };
  }

  async run(): Promise<{ success: true; meta: { changes: number } }> {
    const stmt = this.db.prepare(this.sql);
    const info = stmt.run(...this.params);
    return { success: true, meta: { changes: info.changes } };
  }

  executeSync() {
    const stmt = this.db.prepare(this.sql);
    if (/^\s*SELECT/i.test(this.sql)) {
      return { results: stmt.all(...this.params), success: true, meta: { changes: 0 } };
    }
    const info = stmt.run(...this.params);
    return { results: [], success: true, meta: { changes: info.changes } };
  }
}

export function createMockD1(): D1Database {
  const sqlite = new Database(':memory:');
  sqlite.pragma('foreign_keys = ON');
  sqlite.exec(MIGRATION_SQL);

  return {
    prepare(query: string) {
      return new SqliteD1PreparedStatement(sqlite, query) as unknown as D1PreparedStatement;
    },
    async batch<T = unknown>(statements: D1PreparedStatement[]) {
      const tx = sqlite.transaction(() =>
        statements.map((s) => (s as unknown as SqliteD1PreparedStatement).executeSync())
      );
      return tx() as unknown as D1Result<T>[];
    },
    async exec(query: string) {
      sqlite.exec(query);
      return { count: 1, duration: 0 };
    },
    async dump() {
      return new ArrayBuffer(0);
    },
  } as unknown as D1Database;
}

export function createMockR2() {
  const store = new Map<string, { bytes: Uint8Array; contentType?: string }>();
  const bucket = {
    store,
    async put(key: string, value: ArrayBuffer | Uint8Array | string, opts?: { httpMetadata?: { contentType?: string } }) {
      const bytes =
        typeof value === 'string'
          ? new TextEncoder().encode(value)
          : value instanceof Uint8Array
            ? value
            : new Uint8Array(value);
      store.set(key, { bytes, contentType: opts?.httpMetadata?.contentType });
      return { key, size: bytes.byteLength };
    },
    async get(key: string) {
      const rec = store.get(key);
      if (!rec) return null;
      return {
        key,
        body: rec.bytes,
        size: rec.bytes.byteLength,
        httpMetadata: { contentType: rec.contentType },
        async arrayBuffer() {
          return rec.bytes.buffer.slice(rec.bytes.byteOffset, rec.bytes.byteOffset + rec.bytes.byteLength);
        },
      };
    },
    async delete(key: string | string[]) {
      const keys = Array.isArray(key) ? key : [key];
      for (const k of keys) store.delete(k);
    },
  };
  return bucket as unknown as R2Bucket & { store: Map<string, { bytes: Uint8Array; contentType?: string }> };
}

export function createTestHarness(options?: { ai?: WorkersAiBinding }) {
  const DB = createMockD1();
  const MEDIA = createMockR2();
  const env: Env = {
    DB,
    MEDIA,
    AI: options?.ai,
    APP_URL: 'https://journal.josh.software',
  };
  const app = createApp();

  async function req(pathAndQuery: string, init: RequestInit = {}) {
    const request = new Request(`https://journal.josh.software${pathAndQuery}`, init);
    return app.fetch(request, env, {
      waitUntil: () => undefined,
      passThroughOnException: () => undefined,
    } as unknown as ExecutionContext);
  }

  async function reqJson<T = any>(pathAndQuery: string, init: RequestInit = {}): Promise<T> {
    const res = await req(pathAndQuery, init);
    return (await res.json()) as T;
  }

  async function registerAndGetCookie(email: string, password = 'password123', displayName = 'Tester') {
    const res = await req('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password, displayName, timezone: 'UTC' }),
    });
    const setCookieHeader = res.headers.get('set-cookie') || '';
    const cookie = setCookieHeader.split(';')[0];
    const body = (await res.json()) as { user: { id: string; email: string } };
    return { cookie, user: body.user, status: res.status };
  }

  return { env, app, req, reqJson, registerAndGetCookie, mediaStore: MEDIA.store };
}
