import { parseEntriesCsv, serializeEntriesCsv, type JournalCsvRow } from '@shared/csv';
import type { BackupSnapshot, MoodTier } from '@shared/types';
import { newId } from '../crypto';
import { listActivities, listActivityGroups } from './activities';
import { listEntries } from './entries';
import { listMoods } from './moods';
import { seedNewUserData } from './seed';
import { getUserSettings, updateUserSettings } from './settings';
import { listTemplates } from './templates';

const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export async function exportEntriesCsv(
  db: D1Database,
  userId: string,
  options: { from?: string; to?: string } = {}
): Promise<string> {
  const [moods, activities, { entries }] = await Promise.all([
    listMoods(db, userId, true),
    listActivities(db, userId, true),
    listEntries(db, userId, { from: options.from, to: options.to, limit: 50000 }),
  ]);

  const moodMap = new Map(moods.map((m) => [m.id, m.name]));
  const actMap = new Map(activities.map((a) => [a.id, a.name]));

  const rows: JournalCsvRow[] = entries.map((e) => {
    const [y, m, d] = e.entryDate.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    return {
      fullDate: e.entryDate,
      date: `${MONTH_SHORT[(m || 1) - 1]} ${d}`,
      weekday: WEEKDAY_NAMES[dt.getUTCDay()] ?? '',
      time: e.entryTime,
      mood: moodMap.get(e.moodId) ?? 'Meh',
      activities: e.activityIds.map((id) => actMap.get(id)).filter((v): v is string => Boolean(v)),
      noteTitle: e.noteTitle,
      note: e.noteMarkdown,
    };
  });

  return serializeEntriesCsv(rows);
}

function inferTierFromMoodName(name: string): MoodTier {
  const lower = name.toLowerCase();
  if (/(rad|amazing|awesome|fantastic|ecstatic|great|super|bliss)/.test(lower)) return 5;
  if (/(good|happy|calm|content|relaxed|grateful|productive|nice|fine)/.test(lower)) return 4;
  if (/(meh|okay|ok|neutral|average|so-so|tired|bored)/.test(lower)) return 3;
  if (/(bad|sad|anxious|stressed|down|angry|frustrated|upset|low)/.test(lower)) return 2;
  if (/(awful|terrible|horrible|depressed|miserable|worst|cry|panic)/.test(lower)) return 1;
  return 3;
}

export async function importEntriesCsv(
  db: D1Database,
  userId: string,
  csvText: string
): Promise<{
  importedCount: number;
  skippedDuplicates: number;
  createdMoods: number;
  createdActivities: number;
}> {
  const rows = parseEntriesCsv(csvText);
  if (rows.length === 0) {
    return { importedCount: 0, skippedDuplicates: 0, createdMoods: 0, createdActivities: 0 };
  }

  const [existingMoods, existingGroups, existingActs, existingEntriesRes] = await Promise.all([
    listMoods(db, userId, true),
    listActivityGroups(db, userId, true),
    listActivities(db, userId, true),
    db
      .prepare('SELECT entry_date, entry_time, note_markdown FROM entries WHERE user_id = ?')
      .bind(userId)
      .all<{ entry_date: string; entry_time: string; note_markdown: string }>(),
  ]);

  const moodByName = new Map(existingMoods.map((m) => [m.name.toLowerCase(), m.id]));
  const actByName = new Map(existingActs.map((a) => [a.name.toLowerCase(), a.id]));
  const existingKeys = new Set(
    existingEntriesRes.results.map((e) => `${e.entry_date}|${e.entry_time}|${e.note_markdown.slice(0, 80)}`)
  );

  let importGroupId = existingGroups.find((g) => g.name.toLowerCase() === 'imported')?.id ?? existingGroups[0]?.id;
  const now = new Date().toISOString();
  const setupStmts: D1PreparedStatement[] = [];

  if (!importGroupId) {
    importGroupId = newId();
    setupStmts.push(
      db
        .prepare(
          `INSERT INTO activity_groups (id, user_id, name, sort_order, is_collapsed, archived_at, created_at)
           VALUES (?, ?, 'Imported', 99, 0, NULL, ?)`
        )
        .bind(importGroupId, userId, now)
    );
  }

  let createdMoods = 0;
  let createdActivities = 0;
  const emojiByTier: Record<MoodTier, string> = { 5: '😄', 4: '🙂', 3: '😐', 2: '🙁', 1: '😣' };

  for (const row of rows) {
    const moodKey = row.mood.toLowerCase();
    if (!moodByName.has(moodKey)) {
      const id = newId();
      const tier = inferTierFromMoodName(row.mood);
      moodByName.set(moodKey, id);
      createdMoods++;
      setupStmts.push(
        db
          .prepare(
            `INSERT INTO moods (id, user_id, tier, name, emoji, is_default, sort_order, archived_at, created_at)
             VALUES (?, ?, ?, ?, ?, 0, 50, NULL, ?)`
          )
          .bind(id, userId, tier, row.mood, emojiByTier[tier], now)
      );
    }

    for (const actName of row.activities) {
      const actKey = actName.toLowerCase();
      if (!actByName.has(actKey)) {
        const id = newId();
        actByName.set(actKey, id);
        createdActivities++;
        setupStmts.push(
          db
            .prepare(
              `INSERT INTO activities (id, user_id, group_id, name, icon, sort_order, archived_at, created_at)
               VALUES (?, ?, ?, ?, 'sparkles', 50, NULL, ?)`
            )
            .bind(id, userId, importGroupId, actName, now)
        );
      }
    }
  }

  if (setupStmts.length > 0) {
    await db.batch(setupStmts);
  }

  let importedCount = 0;
  let skippedDuplicates = 0;
  const entryStmts: D1PreparedStatement[] = [];

  for (const row of rows) {
    const dedupeKey = `${row.fullDate}|${row.time}|${row.note.slice(0, 80)}`;
    if (existingKeys.has(dedupeKey)) {
      skippedDuplicates++;
      continue;
    }
    existingKeys.add(dedupeKey);

    const entryId = newId();
    const moodId = moodByName.get(row.mood.toLowerCase())!;
    const occurredAt = `${row.fullDate}T${row.time}:00.000Z`;
    entryStmts.push(
      db
        .prepare(
          `INSERT INTO entries (
            id, user_id, mood_id, occurred_at, entry_date, entry_time,
            note_title, note_markdown, template_id, client_id, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?)`
        )
        .bind(entryId, userId, moodId, occurredAt, row.fullDate, row.time, row.noteTitle, row.note, now, now)
    );

    const seenActIds = new Set<string>();
    for (const actName of row.activities) {
      const actId = actByName.get(actName.toLowerCase());
      if (actId && !seenActIds.has(actId)) {
        seenActIds.add(actId);
        entryStmts.push(
          db.prepare('INSERT OR IGNORE INTO entry_activities (entry_id, activity_id) VALUES (?, ?)').bind(entryId, actId)
        );
      }
    }
    importedCount++;
  }

  // Batch in chunks of 100 statements for D1 safety
  for (let i = 0; i < entryStmts.length; i += 100) {
    await db.batch(entryStmts.slice(i, i + 100));
  }

  return { importedCount, skippedDuplicates, createdMoods, createdActivities };
}

export async function exportBackupSnapshot(db: D1Database, userId: string): Promise<BackupSnapshot> {
  const [settings, moods, activityGroups, activities, templates, { entries }, goalsRes, compsRes] =
    await Promise.all([
      getUserSettings(db, userId),
      listMoods(db, userId, true),
      listActivityGroups(db, userId, true),
      listActivities(db, userId, true),
      listTemplates(db, userId),
      listEntries(db, userId, { limit: 50000 }),
      db.prepare('SELECT * FROM goals WHERE user_id = ?').bind(userId).all<{
        id: string;
        title: string;
        icon: string;
        color: string;
        kind: 'challenge' | 'activity';
        activity_id: string | null;
        repetition_type: 'daily' | 'weekly' | 'monthly';
        target_per_period: number;
        days_of_week: string;
        start_date: string;
        reminder_enabled: number;
        reminder_time: string;
        reminder_text: string;
        archived_at: string | null;
        created_at: string;
      }>(),
      db
        .prepare('SELECT goal_id, completion_date, source, entry_id FROM goal_completions WHERE user_id = ?')
        .bind(userId)
        .all<{ goal_id: string; completion_date: string; source: 'manual' | 'entry'; entry_id: string | null }>(),
    ]);

  const { userId: _u, updatedAt: _up, ...cleanSettings } = settings;

  return {
    version: 1,
    exportedAt: new Date().toISOString(),
    app: 'journal.josh.software',
    settings: cleanSettings,
    moods: moods.map(({ userId: _m, ...rest }) => rest),
    activityGroups: activityGroups.map(({ userId: _g, ...rest }) => rest),
    activities: activities.map(({ userId: _a, ...rest }) => rest),
    templates: templates.map(({ userId: _t, ...rest }) => rest),
    entries: entries.map((e) => ({
      id: e.id,
      moodId: e.moodId,
      occurredAt: e.occurredAt,
      entryDate: e.entryDate,
      entryTime: e.entryTime,
      noteTitle: e.noteTitle,
      noteMarkdown: e.noteMarkdown,
      templateId: e.templateId,
      activityIds: e.activityIds,
      createdAt: e.createdAt,
      updatedAt: e.updatedAt,
    })),
    goals: goalsRes.results.map((g) => ({
      id: g.id,
      title: g.title,
      icon: g.icon,
      color: g.color,
      kind: g.kind,
      activityId: g.activity_id,
      repetitionType: g.repetition_type,
      targetPerPeriod: g.target_per_period,
      daysOfWeek: JSON.parse(g.days_of_week || '[0,1,2,3,4,5,6]'),
      startDate: g.start_date,
      reminderEnabled: Boolean(g.reminder_enabled),
      reminderTime: g.reminder_time,
      reminderText: g.reminder_text,
      archivedAt: g.archived_at,
      createdAt: g.created_at,
    })),
    goalCompletions: compsRes.results.map((c) => ({
      goalId: c.goal_id,
      completionDate: c.completion_date,
      source: c.source,
      entryId: c.entry_id,
    })),
  };
}

async function purgeUserJournalTables(db: D1Database, media: R2Bucket, userId: string): Promise<void> {
  const { results: atts } = await db
    .prepare('SELECT storage_key FROM attachments WHERE user_id = ?')
    .bind(userId)
    .all<{ storage_key: string }>();

  for (const a of atts) {
    await media.delete(a.storage_key).catch(() => undefined);
  }

  await db.batch([
    db.prepare('DELETE FROM goal_completions WHERE user_id = ?').bind(userId),
    db.prepare('DELETE FROM goals WHERE user_id = ?').bind(userId),
    db.prepare('DELETE FROM attachments WHERE user_id = ?').bind(userId),
    db.prepare('DELETE FROM entries WHERE user_id = ?').bind(userId),
    db.prepare('DELETE FROM note_templates WHERE user_id = ?').bind(userId),
    db.prepare('DELETE FROM activities WHERE user_id = ?').bind(userId),
    db.prepare('DELETE FROM activity_groups WHERE user_id = ?').bind(userId),
    db.prepare('DELETE FROM moods WHERE user_id = ?').bind(userId),
    db.prepare('DELETE FROM reminder_logs WHERE user_id = ?').bind(userId),
  ]);
}

export async function restoreBackupSnapshot(
  db: D1Database,
  media: R2Bucket,
  userId: string,
  snapshot: BackupSnapshot
): Promise<{ entriesRestored: number; moodsRestored: number; goalsRestored: number }> {
  if (snapshot.version !== 1) throw new Error('UNSUPPORTED_BACKUP_VERSION');

  await purgeUserJournalTables(db, media, userId);

  if (snapshot.settings) {
    await updateUserSettings(db, userId, snapshot.settings);
  }

  // Remap IDs cleanly so cross-user restores never collide on primary keys
  const moodIdMap = new Map<string, string>();
  const groupIdMap = new Map<string, string>();
  const actIdMap = new Map<string, string>();
  const tplIdMap = new Map<string, string>();
  const entryIdMap = new Map<string, string>();
  const goalIdMap = new Map<string, string>();

  const stmts: D1PreparedStatement[] = [];

  for (const m of snapshot.moods ?? []) {
    const id = newId();
    moodIdMap.set(m.id, id);
    stmts.push(
      db
        .prepare(
          `INSERT INTO moods (id, user_id, tier, name, emoji, is_default, sort_order, archived_at, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(id, userId, m.tier, m.name, m.emoji, m.isDefault ? 1 : 0, m.sortOrder, m.archivedAt, m.createdAt)
    );
  }

  for (const g of snapshot.activityGroups ?? []) {
    const id = newId();
    groupIdMap.set(g.id, id);
    stmts.push(
      db
        .prepare(
          `INSERT INTO activity_groups (id, user_id, name, sort_order, is_collapsed, archived_at, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(id, userId, g.name, g.sortOrder, g.isCollapsed ? 1 : 0, g.archivedAt, g.createdAt)
    );
  }

  for (const a of snapshot.activities ?? []) {
    const groupId = groupIdMap.get(a.groupId);
    if (!groupId) continue;
    const id = newId();
    actIdMap.set(a.id, id);
    stmts.push(
      db
        .prepare(
          `INSERT INTO activities (id, user_id, group_id, name, icon, sort_order, archived_at, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(id, userId, groupId, a.name, a.icon, a.sortOrder, a.archivedAt, a.createdAt)
    );
  }

  for (const t of snapshot.templates ?? []) {
    const id = newId();
    tplIdMap.set(t.id, id);
    stmts.push(
      db
        .prepare(
          `INSERT INTO note_templates (id, user_id, name, icon, body_markdown, is_builtin, sort_order, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(id, userId, t.name, t.icon, t.bodyMarkdown, t.isBuiltin ? 1 : 0, t.sortOrder, t.createdAt)
    );
  }

  for (const e of snapshot.entries ?? []) {
    const moodId = moodIdMap.get(e.moodId);
    if (!moodId) continue;
    const id = newId();
    entryIdMap.set(e.id, id);
    stmts.push(
      db
        .prepare(
          `INSERT INTO entries (
            id, user_id, mood_id, occurred_at, entry_date, entry_time,
            note_title, note_markdown, template_id, client_id, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`
        )
        .bind(
          id,
          userId,
          moodId,
          e.occurredAt,
          e.entryDate,
          e.entryTime,
          e.noteTitle,
          e.noteMarkdown,
          e.templateId ? tplIdMap.get(e.templateId) ?? null : null,
          e.createdAt,
          e.updatedAt
        )
    );

    for (const oldActId of e.activityIds ?? []) {
      const mappedAct = actIdMap.get(oldActId);
      if (mappedAct) {
        stmts.push(
          db.prepare('INSERT OR IGNORE INTO entry_activities (entry_id, activity_id) VALUES (?, ?)').bind(id, mappedAct)
        );
      }
    }
  }

  for (const g of snapshot.goals ?? []) {
    const id = newId();
    goalIdMap.set(g.id, id);
    stmts.push(
      db
        .prepare(
          `INSERT INTO goals (
            id, user_id, title, icon, color, kind, activity_id, repetition_type,
            target_per_period, days_of_week, start_date, reminder_enabled,
            reminder_time, reminder_text, archived_at, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          id,
          userId,
          g.title,
          g.icon,
          g.color,
          g.kind,
          g.activityId ? actIdMap.get(g.activityId) ?? null : null,
          g.repetitionType,
          g.targetPerPeriod,
          JSON.stringify(g.daysOfWeek),
          g.startDate,
          g.reminderEnabled ? 1 : 0,
          g.reminderTime,
          g.reminderText,
          g.archivedAt,
          g.createdAt
        )
    );
  }

  const now = new Date().toISOString();
  for (const c of snapshot.goalCompletions ?? []) {
    const goalId = goalIdMap.get(c.goalId);
    if (!goalId) continue;
    stmts.push(
      db
        .prepare(
          `INSERT OR IGNORE INTO goal_completions (id, user_id, goal_id, completion_date, source, entry_id, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          newId(),
          userId,
          goalId,
          c.completionDate,
          c.source,
          c.entryId ? entryIdMap.get(c.entryId) ?? null : null,
          now
        )
    );
  }

  for (let i = 0; i < stmts.length; i += 100) {
    await db.batch(stmts.slice(i, i + 100));
  }

  return {
    entriesRestored: entryIdMap.size,
    moodsRestored: moodIdMap.size,
    goalsRestored: goalIdMap.size,
  };
}

export async function clearAllUserData(db: D1Database, media: R2Bucket, userId: string): Promise<void> {
  const settings = await getUserSettings(db, userId);
  await purgeUserJournalTables(db, media, userId);
  await seedNewUserData(db, userId, settings.timezone);
}

export async function deleteUserAccount(db: D1Database, media: R2Bucket, userId: string): Promise<void> {
  await purgeUserJournalTables(db, media, userId);
  await db.prepare('DELETE FROM users WHERE id = ?').bind(userId).run();
}
