import type { Attachment, Entry, GalleryPhoto, MoodTier } from '@shared/types';
import type { WorkersAiBinding } from '../env';
import { newId } from '../crypto';

export const MAX_PHOTOS_PER_ENTRY = 9;
export const MAX_AUDIO_PER_ENTRY = 3;

interface EntryRow {
  id: string;
  user_id: string;
  mood_id: string;
  occurred_at: string;
  entry_date: string;
  entry_time: string;
  note_title: string;
  note_markdown: string;
  template_id: string | null;
  client_id: string | null;
  created_at: string;
  updated_at: string;
}

interface AttachmentRow {
  id: string;
  user_id: string;
  entry_id: string;
  kind: 'photo' | 'audio';
  storage_key: string;
  filename: string;
  mime_type: string;
  size_bytes: number;
  duration_seconds: number | null;
  transcript: string;
  sort_order: number;
  created_at: string;
}

function mapAttachment(r: AttachmentRow): Attachment {
  return {
    id: r.id,
    userId: r.user_id,
    entryId: r.entry_id,
    kind: r.kind,
    storageKey: r.storage_key,
    url: `/api/media/${encodeURIComponent(r.storage_key)}`,
    filename: r.filename,
    mimeType: r.mime_type,
    sizeBytes: r.size_bytes,
    durationSeconds: r.duration_seconds,
    transcript: r.transcript,
    sortOrder: r.sort_order,
    createdAt: r.created_at,
  };
}

async function hydrateEntries(db: D1Database, rows: EntryRow[]): Promise<Entry[]> {
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);
  const placeholders = ids.map(() => '?').join(',');

  const [actsRes, attRes] = await Promise.all([
    db
      .prepare(`SELECT entry_id, activity_id FROM entry_activities WHERE entry_id IN (${placeholders})`)
      .bind(...ids)
      .all<{ entry_id: string; activity_id: string }>(),
    db
      .prepare(
        `SELECT * FROM attachments WHERE entry_id IN (${placeholders}) ORDER BY sort_order ASC, created_at ASC`
      )
      .bind(...ids)
      .all<AttachmentRow>(),
  ]);

  const actMap = new Map<string, string[]>();
  for (const row of actsRes.results) {
    const arr = actMap.get(row.entry_id) ?? [];
    arr.push(row.activity_id);
    actMap.set(row.entry_id, arr);
  }

  const attMap = new Map<string, Attachment[]>();
  for (const row of attRes.results) {
    const arr = attMap.get(row.entry_id) ?? [];
    arr.push(mapAttachment(row));
    attMap.set(row.entry_id, arr);
  }

  return rows.map((r) => ({
    id: r.id,
    userId: r.user_id,
    moodId: r.mood_id,
    occurredAt: r.occurred_at,
    entryDate: r.entry_date,
    entryTime: r.entry_time,
    noteTitle: r.note_title,
    noteMarkdown: r.note_markdown,
    templateId: r.template_id,
    clientId: r.client_id,
    activityIds: actMap.get(r.id) ?? [],
    attachments: attMap.get(r.id) ?? [],
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }));
}

export interface EntryQueryFilter {
  from?: string; // YYYY-MM-DD
  to?: string; // YYYY-MM-DD
  moodId?: string;
  moodTier?: MoodTier;
  activityIds?: string[];
  query?: string;
  hasPhotos?: boolean;
  hasAudio?: boolean;
  hasNotes?: boolean;
  limit?: number;
  offset?: number;
}

export async function listEntries(
  db: D1Database,
  userId: string,
  filter: EntryQueryFilter = {}
): Promise<{ entries: Entry[]; total: number }> {
  const where: string[] = ['e.user_id = ?'];
  const params: unknown[] = [userId];

  if (filter.from) {
    where.push('e.entry_date >= ?');
    params.push(filter.from);
  }
  if (filter.to) {
    where.push('e.entry_date <= ?');
    params.push(filter.to);
  }
  if (filter.moodId) {
    where.push('e.mood_id = ?');
    params.push(filter.moodId);
  }
  if (filter.moodTier) {
    where.push('EXISTS (SELECT 1 FROM moods m WHERE m.id = e.mood_id AND m.tier = ?)');
    params.push(filter.moodTier);
  }
  if (filter.activityIds && filter.activityIds.length > 0) {
    const ph = filter.activityIds.map(() => '?').join(',');
    where.push(
      `EXISTS (SELECT 1 FROM entry_activities ea WHERE ea.entry_id = e.id AND ea.activity_id IN (${ph}))`
    );
    params.push(...filter.activityIds);
  }
  if (filter.hasPhotos) {
    where.push(`EXISTS (SELECT 1 FROM attachments a WHERE a.entry_id = e.id AND a.kind = 'photo')`);
  }
  if (filter.hasAudio) {
    where.push(`EXISTS (SELECT 1 FROM attachments a WHERE a.entry_id = e.id AND a.kind = 'audio')`);
  }
  if (filter.hasNotes) {
    where.push(`(TRIM(e.note_markdown) != '' OR TRIM(e.note_title) != '')`);
  }
  if (filter.query && filter.query.trim()) {
    const like = `%${filter.query.trim().toLowerCase()}%`;
    where.push(
      `(LOWER(e.note_title) LIKE ? OR LOWER(e.note_markdown) LIKE ? OR EXISTS (SELECT 1 FROM attachments a WHERE a.entry_id = e.id AND LOWER(a.transcript) LIKE ?))`
    );
    params.push(like, like, like);
  }

  const whereSql = where.join(' AND ');
  const countRow = await db
    .prepare(`SELECT COUNT(*) AS cnt FROM entries e WHERE ${whereSql}`)
    .bind(...params)
    .first<{ cnt: number }>();

  const limit = Math.min(Math.max(filter.limit ?? 100, 1), 500);
  const offset = Math.max(filter.offset ?? 0, 0);

  const { results } = await db
    .prepare(
      `SELECT e.* FROM entries e WHERE ${whereSql} ORDER BY e.entry_date DESC, e.entry_time DESC, e.created_at DESC LIMIT ? OFFSET ?`
    )
    .bind(...params, limit, offset)
    .all<EntryRow>();

  const entries = await hydrateEntries(db, results);
  return { entries, total: countRow?.cnt ?? 0 };
}

export async function getEntry(db: D1Database, userId: string, entryId: string): Promise<Entry | null> {
  const row = await db
    .prepare('SELECT * FROM entries WHERE id = ? AND user_id = ?')
    .bind(entryId, userId)
    .first<EntryRow>();
  if (!row) return null;
  const [entry] = await hydrateEntries(db, [row]);
  return entry;
}

async function syncActivityLinkedGoalsForDate(
  db: D1Database,
  userId: string,
  entryDate: string,
  entryId: string,
  activityIds: string[]
): Promise<void> {
  // Find all non-archived activity-linked goals for this user
  const { results: goals } = await db
    .prepare(
      `SELECT id, activity_id, start_date FROM goals WHERE user_id = ? AND kind = 'activity' AND activity_id IS NOT NULL AND archived_at IS NULL`
    )
    .bind(userId)
    .all<{ id: string; activity_id: string; start_date: string }>();

  if (goals.length === 0) return;

  const now = new Date().toISOString();
  const stmts: D1PreparedStatement[] = [];

  for (const g of goals) {
    if (entryDate < g.start_date) continue;
    if (activityIds.includes(g.activity_id)) {
      stmts.push(
        db
          .prepare(
            `INSERT OR IGNORE INTO goal_completions (id, user_id, goal_id, completion_date, source, entry_id, created_at)
             VALUES (?, ?, ?, ?, 'entry', ?, ?)`
          )
          .bind(newId(), userId, g.id, entryDate, entryId, now)
      );
    } else {
      // If no other entry on this date has the activity, remove entry-sourced completion
      const other = await db
        .prepare(
          `SELECT e.id FROM entries e
           JOIN entry_activities ea ON ea.entry_id = e.id
           WHERE e.user_id = ? AND e.entry_date = ? AND ea.activity_id = ? LIMIT 1`
        )
        .bind(userId, entryDate, g.activity_id)
        .first<{ id: string }>();
      if (!other) {
        stmts.push(
          db
            .prepare(
              `DELETE FROM goal_completions WHERE user_id = ? AND goal_id = ? AND completion_date = ? AND source = 'entry'`
            )
            .bind(userId, g.id, entryDate)
        );
      }
    }
  }

  if (stmts.length > 0) {
    await db.batch(stmts);
  }
}

export async function createEntry(
  db: D1Database,
  userId: string,
  input: {
    moodId: string;
    entryDate?: string;
    entryTime?: string;
    occurredAt?: string;
    noteTitle?: string;
    noteMarkdown?: string;
    templateId?: string | null;
    activityIds?: string[];
    clientId?: string | null;
  }
): Promise<Entry> {
  // Idempotent offline sync support via clientId
  if (input.clientId) {
    const existing = await db
      .prepare('SELECT id FROM entries WHERE user_id = ? AND client_id = ?')
      .bind(userId, input.clientId)
      .first<{ id: string }>();
    if (existing) {
      return (await getEntry(db, userId, existing.id))!;
    }
  }

  const mood = await db
    .prepare('SELECT id FROM moods WHERE id = ? AND user_id = ?')
    .bind(input.moodId, userId)
    .first();
  if (!mood) throw new Error('MOOD_NOT_FOUND');

  const now = new Date();
  const nowIso = now.toISOString();
  const entryDate = input.entryDate || nowIso.slice(0, 10);
  const entryTime = input.entryTime || nowIso.slice(11, 16);
  const occurredAt = input.occurredAt || `${entryDate}T${entryTime}:00.000Z`;
  const id = newId();

  const activityIds = Array.from(new Set(input.activityIds ?? []));
  const stmts: D1PreparedStatement[] = [
    db
      .prepare(
        `INSERT INTO entries (
          id, user_id, mood_id, occurred_at, entry_date, entry_time,
          note_title, note_markdown, template_id, client_id, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        id,
        userId,
        input.moodId,
        occurredAt,
        entryDate,
        entryTime,
        (input.noteTitle ?? '').trim(),
        input.noteMarkdown ?? '',
        input.templateId ?? null,
        input.clientId ?? null,
        nowIso,
        nowIso
      ),
  ];

  for (const actId of activityIds) {
    stmts.push(
      db.prepare('INSERT OR IGNORE INTO entry_activities (entry_id, activity_id) VALUES (?, ?)').bind(id, actId)
    );
  }

  await db.batch(stmts);
  await syncActivityLinkedGoalsForDate(db, userId, entryDate, id, activityIds);
  return (await getEntry(db, userId, id))!;
}

export async function updateEntry(
  db: D1Database,
  userId: string,
  entryId: string,
  patch: {
    moodId?: string;
    entryDate?: string;
    entryTime?: string;
    occurredAt?: string;
    noteTitle?: string;
    noteMarkdown?: string;
    templateId?: string | null;
    activityIds?: string[];
  }
): Promise<Entry | null> {
  const existing = await getEntry(db, userId, entryId);
  if (!existing) return null;

  if (patch.moodId) {
    const mood = await db
      .prepare('SELECT id FROM moods WHERE id = ? AND user_id = ?')
      .bind(patch.moodId, userId)
      .first();
    if (!mood) throw new Error('MOOD_NOT_FOUND');
  }

  const nextDate = patch.entryDate ?? existing.entryDate;
  const nextTime = patch.entryTime ?? existing.entryTime;
  const nextOccurredAt = patch.occurredAt ?? `${nextDate}T${nextTime}:00.000Z`;
  const nowIso = new Date().toISOString();

  const stmts: D1PreparedStatement[] = [
    db
      .prepare(
        `UPDATE entries
         SET mood_id = ?, occurred_at = ?, entry_date = ?, entry_time = ?,
             note_title = ?, note_markdown = ?, template_id = ?, updated_at = ?
         WHERE id = ? AND user_id = ?`
      )
      .bind(
        patch.moodId ?? existing.moodId,
        nextOccurredAt,
        nextDate,
        nextTime,
        patch.noteTitle !== undefined ? patch.noteTitle.trim() : existing.noteTitle,
        patch.noteMarkdown !== undefined ? patch.noteMarkdown : existing.noteMarkdown,
        patch.templateId !== undefined ? patch.templateId : existing.templateId,
        nowIso,
        entryId,
        userId
      ),
  ];

  const nextActivities = patch.activityIds !== undefined ? Array.from(new Set(patch.activityIds)) : existing.activityIds;
  if (patch.activityIds !== undefined) {
    stmts.push(db.prepare('DELETE FROM entry_activities WHERE entry_id = ?').bind(entryId));
    for (const actId of nextActivities) {
      stmts.push(
        db.prepare('INSERT OR IGNORE INTO entry_activities (entry_id, activity_id) VALUES (?, ?)').bind(entryId, actId)
      );
    }
  }

  await db.batch(stmts);
  await syncActivityLinkedGoalsForDate(db, userId, nextDate, entryId, nextActivities);
  if (nextDate !== existing.entryDate) {
    await syncActivityLinkedGoalsForDate(db, userId, existing.entryDate, entryId, []);
  }

  return getEntry(db, userId, entryId);
}

export async function deleteEntry(
  db: D1Database,
  media: R2Bucket,
  userId: string,
  entryId: string
): Promise<boolean> {
  const existing = await getEntry(db, userId, entryId);
  if (!existing) return false;

  for (const att of existing.attachments) {
    await media.delete(att.storageKey).catch(() => undefined);
  }

  await db.prepare('DELETE FROM entries WHERE id = ? AND user_id = ?').bind(entryId, userId).run();
  await syncActivityLinkedGoalsForDate(db, userId, existing.entryDate, entryId, []);
  return true;
}

export async function addAttachment(
  db: D1Database,
  media: R2Bucket,
  ai: WorkersAiBinding | undefined,
  userId: string,
  entryId: string,
  input: {
    kind: 'photo' | 'audio';
    filename: string;
    mimeType: string;
    bytes: ArrayBuffer;
    durationSeconds?: number | null;
    transcript?: string;
  }
): Promise<Attachment> {
  const entry = await db
    .prepare('SELECT id FROM entries WHERE id = ? AND user_id = ?')
    .bind(entryId, userId)
    .first();
  if (!entry) throw new Error('ENTRY_NOT_FOUND');

  const countRow = await db
    .prepare('SELECT COUNT(*) AS cnt FROM attachments WHERE entry_id = ? AND kind = ?')
    .bind(entryId, input.kind)
    .first<{ cnt: number }>();

  const maxAllowed = input.kind === 'photo' ? MAX_PHOTOS_PER_ENTRY : MAX_AUDIO_PER_ENTRY;
  if ((countRow?.cnt ?? 0) >= maxAllowed) {
    throw new Error(input.kind === 'photo' ? 'MAX_PHOTOS_EXCEEDED' : 'MAX_AUDIO_EXCEEDED');
  }

  const id = newId();
  const ext = (input.filename.split('.').pop() || (input.kind === 'photo' ? 'jpg' : 'webm')).replace(
    /[^a-zA-Z0-9]/g,
    ''
  );
  const storageKey = `${userId}/${entryId}/${id}.${ext || 'bin'}`;

  await media.put(storageKey, input.bytes, {
    httpMetadata: { contentType: input.mimeType },
  });

  let transcript = input.transcript?.trim() || '';
  if (input.kind === 'audio' && !transcript && ai) {
    try {
      const res = await ai.run('@cf/openai/whisper', {
        audio: Array.from(new Uint8Array(input.bytes)),
      });
      if (res?.text) transcript = res.text.trim();
    } catch {
      // Workers AI is optional; fall back to empty transcript gracefully
    }
  }

  const now = new Date().toISOString();
  await db
    .prepare(
      `INSERT INTO attachments (
        id, user_id, entry_id, kind, storage_key, filename, mime_type,
        size_bytes, duration_seconds, transcript, sort_order, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      id,
      userId,
      entryId,
      input.kind,
      storageKey,
      input.filename.slice(0, 200),
      input.mimeType,
      input.bytes.byteLength,
      input.durationSeconds ?? null,
      transcript,
      countRow?.cnt ?? 0,
      now
    )
    .run();

  const row = await db.prepare('SELECT * FROM attachments WHERE id = ?').bind(id).first<AttachmentRow>();
  return mapAttachment(row!);
}

export async function deleteAttachment(
  db: D1Database,
  media: R2Bucket,
  userId: string,
  attachmentId: string
): Promise<boolean> {
  const row = await db
    .prepare('SELECT id, storage_key FROM attachments WHERE id = ? AND user_id = ?')
    .bind(attachmentId, userId)
    .first<{ id: string; storage_key: string }>();
  if (!row) return false;

  await media.delete(row.storage_key).catch(() => undefined);
  await db.prepare('DELETE FROM attachments WHERE id = ? AND user_id = ?').bind(attachmentId, userId).run();
  return true;
}

export async function listGalleryPhotos(
  db: D1Database,
  userId: string,
  limit = 120,
  offset = 0
): Promise<GalleryPhoto[]> {
  const { results } = await db
    .prepare(
      `SELECT a.*, e.entry_date, e.entry_time, e.mood_id, e.note_title
       FROM attachments a
       JOIN entries e ON e.id = a.entry_id
       WHERE a.user_id = ? AND a.kind = 'photo'
       ORDER BY e.entry_date DESC, e.entry_time DESC, a.created_at DESC
       LIMIT ? OFFSET ?`
    )
    .bind(userId, limit, offset)
    .all<AttachmentRow & { entry_date: string; entry_time: string; mood_id: string; note_title: string }>();

  return results.map((r) => ({
    ...mapAttachment(r),
    entryDate: r.entry_date,
    entryTime: r.entry_time,
    moodId: r.mood_id,
    noteTitle: r.note_title,
  }));
}
