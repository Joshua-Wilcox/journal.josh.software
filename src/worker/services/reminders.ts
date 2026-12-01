import type { Env } from '../env';
import { newId, toBase64Url } from '../crypto';

export async function savePushSubscription(
  db: D1Database,
  userId: string,
  sub: { endpoint: string; p256dh: string; auth: string; userAgent?: string }
): Promise<void> {
  const now = new Date().toISOString();
  await db
    .prepare(
      `INSERT INTO push_subscriptions (id, user_id, endpoint, p256dh, auth, user_agent, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(endpoint) DO UPDATE SET user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth`
    )
    .bind(newId(), userId, sub.endpoint, sub.p256dh, sub.auth, (sub.userAgent || '').slice(0, 200), now)
    .run();
}

export async function deletePushSubscription(db: D1Database, userId: string, endpoint: string): Promise<void> {
  await db
    .prepare('DELETE FROM push_subscriptions WHERE user_id = ? AND endpoint = ?')
    .bind(userId, endpoint)
    .run();
}

export async function listPushSubscriptions(db: D1Database, userId: string) {
  const { results } = await db
    .prepare('SELECT id, endpoint, user_agent, created_at FROM push_subscriptions WHERE user_id = ? ORDER BY created_at DESC')
    .bind(userId)
    .all<{ id: string; endpoint: string; user_agent: string; created_at: string }>();
  return results.map((r) => ({
    id: r.id,
    endpoint: r.endpoint,
    userAgent: r.user_agent,
    createdAt: r.created_at,
  }));
}

function getLocalDateAndMinutes(now: Date, timeZone: string): { dateIso: string; minutes: number } {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(now);
    const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '00';
    const dateIso = `${get('year')}-${get('month')}-${get('day')}`;
    const minutes = Number(get('hour')) * 60 + Number(get('minute'));
    return { dateIso, minutes };
  } catch {
    return {
      dateIso: now.toISOString().slice(0, 10),
      minutes: now.getUTCHours() * 60 + now.getUTCMinutes(),
    };
  }
}

function parseHhMm(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return (Number.isNaN(h) ? 20 : h) * 60 + (Number.isNaN(m) ? 0 : m);
}

async function createVapidJwt(audience: string, subject: string, privateKeyJwkOrPkcs8: string): Promise<string | null> {
  try {
    const header = toBase64Url(new TextEncoder().encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
    const exp = Math.floor(Date.now() / 1000) + 12 * 3600;
    const payload = toBase64Url(new TextEncoder().encode(JSON.stringify({ aud: audience, exp, sub: subject })));
    const signingInput = `${header}.${payload}`;
    const jwk = JSON.parse(privateKeyJwkOrPkcs8);
    const key = await crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
    const sig = await crypto.subtle.sign(
      { name: 'ECDSA', hash: 'SHA-256' },
      key,
      new TextEncoder().encode(signingInput)
    );
    return `${signingInput}.${toBase64Url(new Uint8Array(sig))}`;
  } catch {
    return null;
  }
}

async function sendWebPushPing(env: Env, endpoint: string): Promise<boolean> {
  if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY) return false;
  const origin = new URL(endpoint).origin;
  const jwt = await createVapidJwt(origin, env.VAPID_SUBJECT || 'mailto:noreply@journal.josh.software', env.VAPID_PRIVATE_KEY);
  if (!jwt) return false;

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      TTL: '3600',
      Authorization: `vapid t=${jwt}, k=${env.VAPID_PUBLIC_KEY}`,
    },
  });
  return res.ok;
}

export async function dispatchDueReminders(env: Env, now = new Date()): Promise<{ checked: number; dispatched: number }> {
  const { results: users } = await env.DB.prepare(
    `SELECT s.user_id, s.timezone, s.reminder_enabled, s.reminder_time, s.reminder_text
     FROM user_settings s
     WHERE EXISTS (SELECT 1 FROM push_subscriptions p WHERE p.user_id = s.user_id)`
  ).all<{
    user_id: string;
    timezone: string;
    reminder_enabled: number;
    reminder_time: string;
    reminder_text: string;
  }>();

  let dispatched = 0;

  for (const u of users) {
    const { dateIso, minutes } = getLocalDateAndMinutes(now, u.timezone || 'UTC');
    const subs = await listPushSubscriptions(env.DB, u.user_id);
    if (subs.length === 0) continue;

    // 1. Daily journal check-in reminder
    if (u.reminder_enabled) {
      const targetMin = parseHhMm(u.reminder_time);
      if (minutes >= targetMin && minutes < targetMin + 15) {
        const alreadySent = await env.DB.prepare(
          `SELECT id FROM reminder_logs WHERE user_id = ? AND kind = 'daily' AND target_id = 'daily' AND sent_date = ?`
        )
          .bind(u.user_id, dateIso)
          .first();

        if (!alreadySent) {
          for (const sub of subs) {
            await sendWebPushPing(env, sub.endpoint).catch(() => false);
          }
          await env.DB.prepare(
            `INSERT OR IGNORE INTO reminder_logs (id, user_id, kind, target_id, sent_date, created_at)
             VALUES (?, ?, 'daily', 'daily', ?, ?)`
          )
            .bind(newId(), u.user_id, dateIso, now.toISOString())
            .run();
          dispatched++;
        }
      }
    }

    // 2. Per-goal reminders
    const { results: goals } = await env.DB.prepare(
      `SELECT id, reminder_time FROM goals
       WHERE user_id = ? AND archived_at IS NULL AND reminder_enabled = 1`
    )
      .bind(u.user_id)
      .all<{ id: string; reminder_time: string }>();

    for (const g of goals) {
      const targetMin = parseHhMm(g.reminder_time);
      if (minutes >= targetMin && minutes < targetMin + 15) {
        const alreadyDone = await env.DB.prepare(
          `SELECT id FROM goal_completions WHERE user_id = ? AND goal_id = ? AND completion_date = ?`
        )
          .bind(u.user_id, g.id, dateIso)
          .first();
        if (alreadyDone) continue;

        const alreadySent = await env.DB.prepare(
          `SELECT id FROM reminder_logs WHERE user_id = ? AND kind = 'goal' AND target_id = ? AND sent_date = ?`
        )
          .bind(u.user_id, g.id, dateIso)
          .first();
        if (alreadySent) continue;

        for (const sub of subs) {
          await sendWebPushPing(env, sub.endpoint).catch(() => false);
        }
        await env.DB.prepare(
          `INSERT OR IGNORE INTO reminder_logs (id, user_id, kind, target_id, sent_date, created_at)
           VALUES (?, ?, 'goal', ?, ?, ?)`
        )
          .bind(newId(), u.user_id, g.id, dateIso, now.toISOString())
          .run();
        dispatched++;
      }
    }
  }

  return { checked: users.length, dispatched };
}
