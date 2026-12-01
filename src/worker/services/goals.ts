import type { Goal, GoalKind, GoalRepetitionType, GoalStats, GoalWithStats } from '@shared/types';
import { newId } from '../crypto';

interface GoalRow {
  id: string;
  user_id: string;
  title: string;
  icon: string;
  color: string;
  kind: GoalKind;
  activity_id: string | null;
  repetition_type: GoalRepetitionType;
  target_per_period: number;
  days_of_week: string;
  start_date: string;
  reminder_enabled: number;
  reminder_time: string;
  reminder_text: string;
  archived_at: string | null;
  created_at: string;
}

function mapGoal(r: GoalRow): Goal {
  let daysOfWeek = [0, 1, 2, 3, 4, 5, 6];
  try {
    const parsed = JSON.parse(r.days_of_week);
    if (Array.isArray(parsed)) daysOfWeek = parsed;
  } catch {
    // default
  }
  return {
    id: r.id,
    userId: r.user_id,
    title: r.title,
    icon: r.icon,
    color: r.color,
    kind: r.kind,
    activityId: r.activity_id,
    repetitionType: r.repetition_type,
    targetPerPeriod: r.target_per_period,
    daysOfWeek,
    startDate: r.start_date,
    reminderEnabled: Boolean(r.reminder_enabled),
    reminderTime: r.reminder_time,
    reminderText: r.reminder_text,
    archivedAt: r.archived_at,
    createdAt: r.created_at,
  };
}

function addDaysIso(isoDate: string, delta: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + delta));
  return dt.toISOString().slice(0, 10);
}

function dayOfWeekUtc(isoDate: string): number {
  const [y, m, d] = isoDate.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

function levelFromCompletions(total: number): { level: number; nextLevelAt: number } {
  const thresholds = [0, 3, 7, 15, 30, 50, 80, 120, 180, 260, 365];
  let level = 1;
  for (let i = 1; i < thresholds.length; i++) {
    if (total >= thresholds[i]) {
      level = i + 1;
    } else {
      return { level, nextLevelAt: thresholds[i] };
    }
  }
  const extra = Math.floor((total - 365) / 100);
  return { level: thresholds.length + extra, nextLevelAt: 365 + (extra + 1) * 100 };
}

export function computeGoalStats(goal: Goal, completedDatesInput: string[], todayIso: string): GoalStats {
  const uniqueDates = Array.from(new Set(completedDatesInput.filter((d) => d >= goal.startDate))).sort();
  const dateSet = new Set(uniqueDates);
  const totalCompletions = uniqueDates.length;
  const currentMonth = todayIso.slice(0, 7);
  const monthlyCompletions = uniqueDates.filter((d) => d.startsWith(currentMonth)).length;
  const { level, nextLevelAt } = levelFromCompletions(totalCompletions);

  // Compute current & longest streaks based on repetition mode
  let currentStreak = 0;
  let longestStreak = 0;

  if (goal.repetitionType === 'daily') {
    const scheduledDays = new Set(goal.daysOfWeek.length ? goal.daysOfWeek : [0, 1, 2, 3, 4, 5, 6]);
    // Walk from startDate to todayIso
    let cursor = goal.startDate;
    let run = 0;
    let guard = 0;
    while (cursor <= todayIso && guard < 4000) {
      const dow = dayOfWeekUtc(cursor);
      if (dateSet.has(cursor)) {
        run++;
        if (run > longestStreak) longestStreak = run;
      } else if (scheduledDays.has(dow) && cursor < todayIso) {
        run = 0;
      }
      cursor = addDaysIso(cursor, 1);
      guard++;
    }
    currentStreak = run;
  } else if (goal.repetitionType === 'weekly') {
    // Group by ISO week index from epoch Monday
    const weekOf = (iso: string) => {
      const [y, m, d] = iso.split('-').map(Number);
      const t = Date.UTC(y, m - 1, d);
      // 1970-01-05 is Monday
      return Math.floor((t - Date.UTC(1970, 0, 5)) / (7 * 86400000));
    };
    const countsByWeek = new Map<number, number>();
    for (const d of uniqueDates) {
      const w = weekOf(d);
      countsByWeek.set(w, (countsByWeek.get(w) ?? 0) + 1);
    }
    const startW = weekOf(goal.startDate);
    const todayW = weekOf(todayIso);
    let run = 0;
    for (let w = startW; w <= todayW; w++) {
      const c = countsByWeek.get(w) ?? 0;
      if (c >= goal.targetPerPeriod) {
        run++;
        if (run > longestStreak) longestStreak = run;
      } else if (w < todayW) {
        run = 0;
      }
    }
    currentStreak = run;
  } else {
    // monthly
    const countsByMonth = new Map<string, number>();
    for (const d of uniqueDates) {
      const mk = d.slice(0, 7);
      countsByMonth.set(mk, (countsByMonth.get(mk) ?? 0) + 1);
    }
    let [y, m] = goal.startDate.split('-').map(Number);
    const [ty, tm] = todayIso.split('-').map(Number);
    let run = 0;
    let guard = 0;
    while ((y < ty || (y === ty && m <= tm)) && guard < 240) {
      const mk = `${y}-${String(m).padStart(2, '0')}`;
      const c = countsByMonth.get(mk) ?? 0;
      if (c >= goal.targetPerPeriod) {
        run++;
        if (run > longestStreak) longestStreak = run;
      } else if (y < ty || m < tm) {
        run = 0;
      }
      m++;
      if (m > 12) {
        m = 1;
        y++;
      }
      guard++;
    }
    currentStreak = run;
  }

  // Success rate over rolling 7-day and 28-day windows + trend delta vs prior window
  const windowRate = (endIso: string, days: number): number => {
    const startIso = addDaysIso(endIso, -(days - 1));
    let actual = 0;
    let expected = 0;
    if (goal.repetitionType === 'daily') {
      const scheduled = new Set(goal.daysOfWeek.length ? goal.daysOfWeek : [0, 1, 2, 3, 4, 5, 6]);
      for (let i = 0; i < days; i++) {
        const d = addDaysIso(startIso, i);
        if (d < goal.startDate) continue;
        if (scheduled.has(dayOfWeekUtc(d))) expected++;
        if (dateSet.has(d)) actual++;
      }
    } else if (goal.repetitionType === 'weekly') {
      const weeks = days / 7;
      expected = Math.max(1, Math.round(goal.targetPerPeriod * weeks));
      for (let i = 0; i < days; i++) {
        const d = addDaysIso(startIso, i);
        if (d >= goal.startDate && dateSet.has(d)) actual++;
      }
    } else {
      expected = Math.max(1, Math.round((goal.targetPerPeriod * days) / 30));
      for (let i = 0; i < days; i++) {
        const d = addDaysIso(startIso, i);
        if (d >= goal.startDate && dateSet.has(d)) actual++;
      }
    }
    if (expected === 0) return 0;
    return Math.min(100, Math.round((actual / expected) * 100));
  };

  const rate1w = windowRate(todayIso, 7);
  const prev1w = windowRate(addDaysIso(todayIso, -7), 7);
  const rate4w = windowRate(todayIso, 28);
  const prev4w = windowRate(addDaysIso(todayIso, -28), 28);

  return {
    goalId: goal.id,
    level,
    nextLevelAt,
    totalCompletions,
    monthlyCompletions,
    currentStreak,
    longestStreak,
    successRate1w: rate1w,
    successRate1wDelta: rate1w - prev1w,
    successRate4w: rate4w,
    successRate4wDelta: rate4w - prev4w,
    completedDates: uniqueDates,
    completedToday: dateSet.has(todayIso),
  };
}

export async function listGoalsWithStats(
  db: D1Database,
  userId: string,
  includeArchived = true,
  todayIso = new Date().toISOString().slice(0, 10)
): Promise<GoalWithStats[]> {
  const sql = includeArchived
    ? 'SELECT * FROM goals WHERE user_id = ? ORDER BY archived_at IS NOT NULL ASC, created_at ASC'
    : 'SELECT * FROM goals WHERE user_id = ? AND archived_at IS NULL ORDER BY created_at ASC';
  const { results: goalRows } = await db.prepare(sql).bind(userId).all<GoalRow>();
  if (goalRows.length === 0) return [];

  const { results: compRows } = await db
    .prepare('SELECT goal_id, completion_date FROM goal_completions WHERE user_id = ? ORDER BY completion_date ASC')
    .bind(userId)
    .all<{ goal_id: string; completion_date: string }>();

  const compMap = new Map<string, string[]>();
  for (const row of compRows) {
    const list = compMap.get(row.goal_id) ?? [];
    list.push(row.completion_date);
    compMap.set(row.goal_id, list);
  }

  return goalRows.map((row) => {
    const goal = mapGoal(row);
    return {
      ...goal,
      stats: computeGoalStats(goal, compMap.get(goal.id) ?? [], todayIso),
    };
  });
}

export async function createGoal(
  db: D1Database,
  userId: string,
  input: {
    title?: string;
    icon?: string;
    color?: string;
    kind: GoalKind;
    activityId?: string | null;
    repetitionType: GoalRepetitionType;
    targetPerPeriod?: number;
    daysOfWeek?: number[];
    startDate?: string;
    reminderEnabled?: boolean;
    reminderTime?: string;
    reminderText?: string;
  }
): Promise<GoalWithStats> {
  const id = newId();
  const now = new Date().toISOString();
  const startDate = input.startDate || now.slice(0, 10);

  let title = (input.title || '').trim();
  let icon = input.icon || 'target';

  if (input.kind === 'activity') {
    if (!input.activityId) throw new Error('ACTIVITY_REQUIRED');
    const act = await db
      .prepare('SELECT id, name, icon FROM activities WHERE id = ? AND user_id = ?')
      .bind(input.activityId, userId)
      .first<{ id: string; name: string; icon: string }>();
    if (!act) throw new Error('ACTIVITY_NOT_FOUND');
    title = title || act.name;
    icon = input.icon || act.icon;
  }

  if (!title) throw new Error('TITLE_REQUIRED');

  const daysOfWeek = input.daysOfWeek?.length ? input.daysOfWeek : [0, 1, 2, 3, 4, 5, 6];
  const targetPerPeriod =
    input.repetitionType === 'daily' ? 1 : Math.max(1, Math.min(31, input.targetPerPeriod ?? 3));

  await db
    .prepare(
      `INSERT INTO goals (
        id, user_id, title, icon, color, kind, activity_id, repetition_type,
        target_per_period, days_of_week, start_date, reminder_enabled,
        reminder_time, reminder_text, archived_at, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)`
    )
    .bind(
      id,
      userId,
      title,
      icon,
      input.color || '#10b981',
      input.kind,
      input.kind === 'activity' ? input.activityId! : null,
      input.repetitionType,
      targetPerPeriod,
      JSON.stringify(daysOfWeek),
      startDate,
      input.reminderEnabled === false ? 0 : 1,
      input.reminderTime || '20:00',
      input.reminderText || `Time for your goal: ${title}`,
      now
    )
    .run();

  // Backfill historical completions for activity-linked goals when start_date is in the past
  if (input.kind === 'activity' && input.activityId) {
    const { results: histRows } = await db
      .prepare(
        `SELECT DISTINCT e.entry_date, e.id AS entry_id
         FROM entries e
         JOIN entry_activities ea ON ea.entry_id = e.id
         WHERE e.user_id = ? AND ea.activity_id = ? AND e.entry_date >= ?`
      )
      .bind(userId, input.activityId, startDate)
      .all<{ entry_date: string; entry_id: string }>();

    if (histRows.length > 0) {
      const seenDates = new Set<string>();
      const stmts: D1PreparedStatement[] = [];
      for (const h of histRows) {
        if (seenDates.has(h.entry_date)) continue;
        seenDates.add(h.entry_date);
        stmts.push(
          db
            .prepare(
              `INSERT OR IGNORE INTO goal_completions (id, user_id, goal_id, completion_date, source, entry_id, created_at)
               VALUES (?, ?, ?, ?, 'entry', ?, ?)`
            )
            .bind(newId(), userId, id, h.entry_date, h.entry_id, now)
        );
      }
      if (stmts.length > 0) await db.batch(stmts);
    }
  }

  const all = await listGoalsWithStats(db, userId, true);
  return all.find((g) => g.id === id)!;
}

export async function updateGoal(
  db: D1Database,
  userId: string,
  goalId: string,
  patch: {
    title?: string;
    icon?: string;
    color?: string;
    repetitionType?: GoalRepetitionType;
    targetPerPeriod?: number;
    daysOfWeek?: number[];
    startDate?: string;
    reminderEnabled?: boolean;
    reminderTime?: string;
    reminderText?: string;
    archived?: boolean;
  }
): Promise<GoalWithStats | null> {
  const current = await db
    .prepare('SELECT * FROM goals WHERE id = ? AND user_id = ?')
    .bind(goalId, userId)
    .first<GoalRow>();
  if (!current) return null;

  const nextArchived =
    patch.archived === undefined ? current.archived_at : patch.archived ? new Date().toISOString() : null;

  await db
    .prepare(
      `UPDATE goals
       SET title = ?, icon = ?, color = ?, repetition_type = ?, target_per_period = ?,
           days_of_week = ?, start_date = ?, reminder_enabled = ?, reminder_time = ?,
           reminder_text = ?, archived_at = ?
       WHERE id = ? AND user_id = ?`
    )
    .bind(
      patch.title !== undefined ? patch.title.trim() : current.title,
      patch.icon ?? current.icon,
      patch.color ?? current.color,
      patch.repetitionType ?? current.repetition_type,
      patch.targetPerPeriod ?? current.target_per_period,
      patch.daysOfWeek ? JSON.stringify(patch.daysOfWeek) : current.days_of_week,
      patch.startDate ?? current.start_date,
      patch.reminderEnabled !== undefined ? (patch.reminderEnabled ? 1 : 0) : current.reminder_enabled,
      patch.reminderTime ?? current.reminder_time,
      patch.reminderText ?? current.reminder_text,
      nextArchived,
      goalId,
      userId
    )
    .run();

  const all = await listGoalsWithStats(db, userId, true);
  return all.find((g) => g.id === goalId) ?? null;
}

export async function deleteGoal(db: D1Database, userId: string, goalId: string): Promise<boolean> {
  const res = await db
    .prepare('DELETE FROM goals WHERE id = ? AND user_id = ?')
    .bind(goalId, userId)
    .run();
  return (res.meta.changes ?? 0) > 0;
}

export async function toggleGoalCompletion(
  db: D1Database,
  userId: string,
  goalId: string,
  dateIso: string,
  completed?: boolean
): Promise<{ completed: boolean; goal: GoalWithStats }> {
  const goalRow = await db
    .prepare('SELECT id FROM goals WHERE id = ? AND user_id = ?')
    .bind(goalId, userId)
    .first();
  if (!goalRow) throw new Error('GOAL_NOT_FOUND');

  const existing = await db
    .prepare('SELECT id FROM goal_completions WHERE user_id = ? AND goal_id = ? AND completion_date = ?')
    .bind(userId, goalId, dateIso)
    .first<{ id: string }>();

  const shouldBeCompleted = completed !== undefined ? completed : !existing;

  if (shouldBeCompleted && !existing) {
    await db
      .prepare(
        `INSERT INTO goal_completions (id, user_id, goal_id, completion_date, source, entry_id, created_at)
         VALUES (?, ?, ?, ?, 'manual', NULL, ?)`
      )
      .bind(newId(), userId, goalId, dateIso, new Date().toISOString())
      .run();
  } else if (!shouldBeCompleted && existing) {
    await db
      .prepare('DELETE FROM goal_completions WHERE id = ? AND user_id = ?')
      .bind(existing.id, userId)
      .run();
  }

  const all = await listGoalsWithStats(db, userId, true);
  const updated = all.find((g) => g.id === goalId)!;
  return { completed: shouldBeCompleted, goal: updated };
}
