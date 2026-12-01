import type { Mood, MoodTier } from '@shared/types';
import { newId } from '../crypto';

interface MoodRow {
  id: string;
  user_id: string;
  tier: MoodTier;
  name: string;
  emoji: string;
  is_default: number;
  sort_order: number;
  archived_at: string | null;
  created_at: string;
}

function mapMood(r: MoodRow): Mood {
  return {
    id: r.id,
    userId: r.user_id,
    tier: r.tier,
    name: r.name,
    emoji: r.emoji,
    isDefault: Boolean(r.is_default),
    sortOrder: r.sort_order,
    archivedAt: r.archived_at,
    createdAt: r.created_at,
  };
}

export async function listMoods(db: D1Database, userId: string, includeArchived = true): Promise<Mood[]> {
  const sql = includeArchived
    ? 'SELECT * FROM moods WHERE user_id = ? ORDER BY tier DESC, is_default DESC, sort_order ASC, created_at ASC'
    : 'SELECT * FROM moods WHERE user_id = ? AND archived_at IS NULL ORDER BY tier DESC, is_default DESC, sort_order ASC, created_at ASC';
  const { results } = await db.prepare(sql).bind(userId).all<MoodRow>();
  return results.map(mapMood);
}

export async function createMood(
  db: D1Database,
  userId: string,
  input: { tier: MoodTier; name: string; emoji: string; sortOrder?: number }
): Promise<Mood> {
  const id = newId();
  const now = new Date().toISOString();
  const maxRow = await db
    .prepare('SELECT COALESCE(MAX(sort_order), 0) AS m FROM moods WHERE user_id = ? AND tier = ?')
    .bind(userId, input.tier)
    .first<{ m: number }>();
  const sortOrder = input.sortOrder ?? (maxRow?.m ?? 0) + 1;

  await db
    .prepare(
      `INSERT INTO moods (id, user_id, tier, name, emoji, is_default, sort_order, archived_at, created_at)
       VALUES (?, ?, ?, ?, ?, 0, ?, NULL, ?)`
    )
    .bind(id, userId, input.tier, input.name.trim(), input.emoji.trim(), sortOrder, now)
    .run();

  const created = await db.prepare('SELECT * FROM moods WHERE id = ?').bind(id).first<MoodRow>();
  return mapMood(created!);
}

export async function updateMood(
  db: D1Database,
  userId: string,
  moodId: string,
  patch: { name?: string; emoji?: string; tier?: MoodTier; sortOrder?: number; archived?: boolean }
): Promise<Mood | null> {
  const current = await db
    .prepare('SELECT * FROM moods WHERE id = ? AND user_id = ?')
    .bind(moodId, userId)
    .first<MoodRow>();
  if (!current) return null;

  // Default moods cannot be archived or moved to another tier (per Daylio rules)
  const nextTier = current.is_default ? current.tier : (patch.tier ?? current.tier);
  const nextArchived = current.is_default
    ? null
    : patch.archived === undefined
      ? current.archived_at
      : patch.archived
        ? new Date().toISOString()
        : null;

  await db
    .prepare(
      `UPDATE moods SET name = ?, emoji = ?, tier = ?, sort_order = ?, archived_at = ?
       WHERE id = ? AND user_id = ?`
    )
    .bind(
      patch.name !== undefined ? patch.name.trim() : current.name,
      patch.emoji !== undefined ? patch.emoji.trim() : current.emoji,
      nextTier,
      patch.sortOrder !== undefined ? patch.sortOrder : current.sort_order,
      nextArchived,
      moodId,
      userId
    )
    .run();

  const updated = await db.prepare('SELECT * FROM moods WHERE id = ?').bind(moodId).first<MoodRow>();
  return updated ? mapMood(updated) : null;
}

/**
 * Deletes a custom mood. All entries using it are reassigned to the default mood in its category,
 * matching Daylio's documented behavior.
 */
export async function deleteMood(db: D1Database, userId: string, moodId: string): Promise<{ reassignedCount: number }> {
  const mood = await db
    .prepare('SELECT * FROM moods WHERE id = ? AND user_id = ?')
    .bind(moodId, userId)
    .first<MoodRow>();
  if (!mood) throw new Error('MOOD_NOT_FOUND');
  if (mood.is_default) throw new Error('CANNOT_DELETE_DEFAULT_MOOD');

  const defaultMood = await db
    .prepare('SELECT id FROM moods WHERE user_id = ? AND tier = ? AND is_default = 1')
    .bind(userId, mood.tier)
    .first<{ id: string }>();
  if (!defaultMood) throw new Error('DEFAULT_MOOD_MISSING');

  const countRow = await db
    .prepare('SELECT COUNT(*) AS cnt FROM entries WHERE user_id = ? AND mood_id = ?')
    .bind(userId, moodId)
    .first<{ cnt: number }>();

  await db.batch([
    db.prepare('UPDATE entries SET mood_id = ? WHERE user_id = ? AND mood_id = ?').bind(defaultMood.id, userId, moodId),
    db.prepare('DELETE FROM moods WHERE id = ? AND user_id = ?').bind(moodId, userId),
  ]);

  return { reassignedCount: countRow?.cnt ?? 0 };
}

/**
 * Replaces / merges all entries from `sourceMoodId` into `targetMoodId`.
 * Optionally archives or deletes `sourceMoodId` afterwards (if custom).
 */
export async function replaceMood(
  db: D1Database,
  userId: string,
  sourceMoodId: string,
  targetMoodId: string,
  afterAction: 'keep' | 'archive' | 'delete' = 'keep'
): Promise<{ replacedCount: number }> {
  if (sourceMoodId === targetMoodId) throw new Error('SAME_MOOD');
  const [source, target] = await Promise.all([
    db.prepare('SELECT * FROM moods WHERE id = ? AND user_id = ?').bind(sourceMoodId, userId).first<MoodRow>(),
    db.prepare('SELECT * FROM moods WHERE id = ? AND user_id = ?').bind(targetMoodId, userId).first<MoodRow>(),
  ]);
  if (!source || !target) throw new Error('MOOD_NOT_FOUND');

  const countRow = await db
    .prepare('SELECT COUNT(*) AS cnt FROM entries WHERE user_id = ? AND mood_id = ?')
    .bind(userId, sourceMoodId)
    .first<{ cnt: number }>();

  const stmts: D1PreparedStatement[] = [
    db
      .prepare('UPDATE entries SET mood_id = ? WHERE user_id = ? AND mood_id = ?')
      .bind(targetMoodId, userId, sourceMoodId),
  ];

  if (afterAction === 'archive' && !source.is_default) {
    stmts.push(
      db
        .prepare('UPDATE moods SET archived_at = ? WHERE id = ? AND user_id = ?')
        .bind(new Date().toISOString(), sourceMoodId, userId)
    );
  } else if (afterAction === 'delete' && !source.is_default) {
    stmts.push(db.prepare('DELETE FROM moods WHERE id = ? AND user_id = ?').bind(sourceMoodId, userId));
  }

  await db.batch(stmts);
  return { replacedCount: countRow?.cnt ?? 0 };
}

export async function reorderMoods(
  db: D1Database,
  userId: string,
  items: Array<{ id: string; tier?: MoodTier; sortOrder: number }>
): Promise<void> {
  const stmts: D1PreparedStatement[] = [];
  for (const item of items) {
    if (item.tier !== undefined) {
      stmts.push(
        db
          .prepare('UPDATE moods SET sort_order = ?, tier = CASE WHEN is_default = 1 THEN tier ELSE ? END WHERE id = ? AND user_id = ?')
          .bind(item.sortOrder, item.tier, item.id, userId)
      );
    } else {
      stmts.push(
        db.prepare('UPDATE moods SET sort_order = ? WHERE id = ? AND user_id = ?').bind(item.sortOrder, item.id, userId)
      );
    }
  }
  if (stmts.length) await db.batch(stmts);
}
