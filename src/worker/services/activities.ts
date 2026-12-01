import type { Activity, ActivityGroup } from '@shared/types';
import { newId } from '../crypto';

interface GroupRow {
  id: string;
  user_id: string;
  name: string;
  sort_order: number;
  is_collapsed: number;
  archived_at: string | null;
  created_at: string;
}

interface ActivityRow {
  id: string;
  user_id: string;
  group_id: string;
  name: string;
  icon: string;
  sort_order: number;
  archived_at: string | null;
  created_at: string;
}

function mapGroup(r: GroupRow): ActivityGroup {
  return {
    id: r.id,
    userId: r.user_id,
    name: r.name,
    sortOrder: r.sort_order,
    isCollapsed: Boolean(r.is_collapsed),
    archivedAt: r.archived_at,
    createdAt: r.created_at,
  };
}

function mapActivity(r: ActivityRow): Activity {
  return {
    id: r.id,
    userId: r.user_id,
    groupId: r.group_id,
    name: r.name,
    icon: r.icon,
    sortOrder: r.sort_order,
    archivedAt: r.archived_at,
    createdAt: r.created_at,
  };
}

export async function listActivityGroups(
  db: D1Database,
  userId: string,
  includeArchived = true
): Promise<ActivityGroup[]> {
  const sql = includeArchived
    ? 'SELECT * FROM activity_groups WHERE user_id = ? ORDER BY sort_order ASC, created_at ASC'
    : 'SELECT * FROM activity_groups WHERE user_id = ? AND archived_at IS NULL ORDER BY sort_order ASC, created_at ASC';
  const { results } = await db.prepare(sql).bind(userId).all<GroupRow>();
  return results.map(mapGroup);
}

export async function createActivityGroup(
  db: D1Database,
  userId: string,
  input: { name: string; sortOrder?: number }
): Promise<ActivityGroup> {
  const id = newId();
  const now = new Date().toISOString();
  const maxRow = await db
    .prepare('SELECT COALESCE(MAX(sort_order), -1) AS m FROM activity_groups WHERE user_id = ?')
    .bind(userId)
    .first<{ m: number }>();
  const sortOrder = input.sortOrder ?? (maxRow?.m ?? -1) + 1;

  await db
    .prepare(
      `INSERT INTO activity_groups (id, user_id, name, sort_order, is_collapsed, archived_at, created_at)
       VALUES (?, ?, ?, ?, 0, NULL, ?)`
    )
    .bind(id, userId, input.name.trim(), sortOrder, now)
    .run();

  const row = await db.prepare('SELECT * FROM activity_groups WHERE id = ?').bind(id).first<GroupRow>();
  return mapGroup(row!);
}

export async function updateActivityGroup(
  db: D1Database,
  userId: string,
  groupId: string,
  patch: { name?: string; sortOrder?: number; isCollapsed?: boolean; archived?: boolean }
): Promise<ActivityGroup | null> {
  const current = await db
    .prepare('SELECT * FROM activity_groups WHERE id = ? AND user_id = ?')
    .bind(groupId, userId)
    .first<GroupRow>();
  if (!current) return null;

  const nextArchived =
    patch.archived === undefined ? current.archived_at : patch.archived ? new Date().toISOString() : null;

  await db
    .prepare(
      `UPDATE activity_groups SET name = ?, sort_order = ?, is_collapsed = ?, archived_at = ?
       WHERE id = ? AND user_id = ?`
    )
    .bind(
      patch.name !== undefined ? patch.name.trim() : current.name,
      patch.sortOrder !== undefined ? patch.sortOrder : current.sort_order,
      patch.isCollapsed !== undefined ? (patch.isCollapsed ? 1 : 0) : current.is_collapsed,
      nextArchived,
      groupId,
      userId
    )
    .run();

  const updated = await db.prepare('SELECT * FROM activity_groups WHERE id = ?').bind(groupId).first<GroupRow>();
  return updated ? mapGroup(updated) : null;
}

export async function deleteActivityGroup(db: D1Database, userId: string, groupId: string): Promise<boolean> {
  const res = await db
    .prepare('DELETE FROM activity_groups WHERE id = ? AND user_id = ?')
    .bind(groupId, userId)
    .run();
  return (res.meta.changes ?? 0) > 0;
}

export async function listActivities(
  db: D1Database,
  userId: string,
  includeArchived = true
): Promise<Activity[]> {
  const sql = includeArchived
    ? 'SELECT * FROM activities WHERE user_id = ? ORDER BY sort_order ASC, created_at ASC'
    : 'SELECT * FROM activities WHERE user_id = ? AND archived_at IS NULL ORDER BY sort_order ASC, created_at ASC';
  const { results } = await db.prepare(sql).bind(userId).all<ActivityRow>();
  return results.map(mapActivity);
}

export async function createActivity(
  db: D1Database,
  userId: string,
  input: { groupId: string; name: string; icon?: string; sortOrder?: number }
): Promise<Activity> {
  const group = await db
    .prepare('SELECT id FROM activity_groups WHERE id = ? AND user_id = ?')
    .bind(input.groupId, userId)
    .first();
  if (!group) throw new Error('GROUP_NOT_FOUND');

  const id = newId();
  const now = new Date().toISOString();
  const maxRow = await db
    .prepare('SELECT COALESCE(MAX(sort_order), -1) AS m FROM activities WHERE user_id = ? AND group_id = ?')
    .bind(userId, input.groupId)
    .first<{ m: number }>();
  const sortOrder = input.sortOrder ?? (maxRow?.m ?? -1) + 1;

  await db
    .prepare(
      `INSERT INTO activities (id, user_id, group_id, name, icon, sort_order, archived_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, NULL, ?)`
    )
    .bind(id, userId, input.groupId, input.name.trim(), input.icon || 'sparkles', sortOrder, now)
    .run();

  const row = await db.prepare('SELECT * FROM activities WHERE id = ?').bind(id).first<ActivityRow>();
  return mapActivity(row!);
}

export async function updateActivity(
  db: D1Database,
  userId: string,
  activityId: string,
  patch: { groupId?: string; name?: string; icon?: string; sortOrder?: number; archived?: boolean }
): Promise<Activity | null> {
  const current = await db
    .prepare('SELECT * FROM activities WHERE id = ? AND user_id = ?')
    .bind(activityId, userId)
    .first<ActivityRow>();
  if (!current) return null;

  const nextArchived =
    patch.archived === undefined ? current.archived_at : patch.archived ? new Date().toISOString() : null;
  const nextName = patch.name !== undefined ? patch.name.trim() : current.name;

  await db
    .prepare(
      `UPDATE activities SET group_id = ?, name = ?, icon = ?, sort_order = ?, archived_at = ?
       WHERE id = ? AND user_id = ?`
    )
    .bind(
      patch.groupId ?? current.group_id,
      nextName,
      patch.icon ?? current.icon,
      patch.sortOrder ?? current.sort_order,
      nextArchived,
      activityId,
      userId
    )
    .run();

  // Keep linked activity-based goal titles in sync (Daylio KB: renaming an activity renames its linked goal)
  if (patch.name !== undefined) {
    await db
      .prepare(`UPDATE goals SET title = ?, icon = COALESCE(?, icon) WHERE user_id = ? AND kind = 'activity' AND activity_id = ?`)
      .bind(nextName, patch.icon ?? null, userId, activityId)
      .run();
  }

  const updated = await db.prepare('SELECT * FROM activities WHERE id = ?').bind(activityId).first<ActivityRow>();
  return updated ? mapActivity(updated) : null;
}

export async function deleteActivity(db: D1Database, userId: string, activityId: string): Promise<boolean> {
  const res = await db
    .prepare('DELETE FROM activities WHERE id = ? AND user_id = ?')
    .bind(activityId, userId)
    .run();
  return (res.meta.changes ?? 0) > 0;
}

export async function mergeActivity(
  db: D1Database,
  userId: string,
  sourceActivityId: string,
  targetActivityId: string
): Promise<{ mergedEntries: number }> {
  if (sourceActivityId === targetActivityId) throw new Error('SAME_ACTIVITY');
  const [src, tgt] = await Promise.all([
    db.prepare('SELECT id FROM activities WHERE id = ? AND user_id = ?').bind(sourceActivityId, userId).first(),
    db.prepare('SELECT id FROM activities WHERE id = ? AND user_id = ?').bind(targetActivityId, userId).first(),
  ]);
  if (!src || !tgt) throw new Error('ACTIVITY_NOT_FOUND');

  const countRow = await db
    .prepare('SELECT COUNT(*) AS cnt FROM entry_activities WHERE activity_id = ?')
    .bind(sourceActivityId)
    .first<{ cnt: number }>();

  await db.batch([
    db
      .prepare(
        `INSERT OR IGNORE INTO entry_activities (entry_id, activity_id)
         SELECT entry_id, ? FROM entry_activities WHERE activity_id = ?`
      )
      .bind(targetActivityId, sourceActivityId),
    db.prepare('DELETE FROM entry_activities WHERE activity_id = ?').bind(sourceActivityId),
    db.prepare('UPDATE goals SET activity_id = ? WHERE user_id = ? AND activity_id = ?').bind(targetActivityId, userId, sourceActivityId),
    db.prepare('DELETE FROM activities WHERE id = ? AND user_id = ?').bind(sourceActivityId, userId),
  ]);

  return { mergedEntries: countRow?.cnt ?? 0 };
}
