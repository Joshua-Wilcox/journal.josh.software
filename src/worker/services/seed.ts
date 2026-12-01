import { DEFAULT_ACTIVITY_GROUPS, DEFAULT_MOODS, DEFAULT_TEMPLATES } from '@shared/defaults';
import { newId } from '../crypto';

export async function seedNewUserData(db: D1Database, userId: string, timezone = 'UTC'): Promise<void> {
  const now = new Date().toISOString();
  const statements: D1PreparedStatement[] = [];

  statements.push(
    db
      .prepare(
        `INSERT OR IGNORE INTO user_settings (
          user_id, theme_mode, color_palette, custom_tier_colors, emoji_style,
          font_size, high_contrast, locale, week_start, time_format, timezone,
          reminder_enabled, reminder_time, reminder_text, updated_at
        ) VALUES (?, 'system', 'default', '{}', 'classic', 'md', 0, 'en', 1, '24h', ?, 0, '20:00', 'How was your day? Take 5 seconds to check in.', ?)`
      )
      .bind(userId, timezone, now)
  );

  for (let i = 0; i < DEFAULT_MOODS.length; i++) {
    const mood = DEFAULT_MOODS[i];
    statements.push(
      db
        .prepare(
          `INSERT INTO moods (id, user_id, tier, name, emoji, is_default, sort_order, archived_at, created_at)
           VALUES (?, ?, ?, ?, ?, 1, ?, NULL, ?)`
        )
        .bind(newId(), userId, mood.tier, mood.name, mood.emoji, i, now)
    );
  }

  for (let gi = 0; gi < DEFAULT_ACTIVITY_GROUPS.length; gi++) {
    const group = DEFAULT_ACTIVITY_GROUPS[gi];
    const groupId = newId();
    statements.push(
      db
        .prepare(
          `INSERT INTO activity_groups (id, user_id, name, sort_order, is_collapsed, archived_at, created_at)
           VALUES (?, ?, ?, ?, 0, NULL, ?)`
        )
        .bind(groupId, userId, group.name, gi, now)
    );

    for (let ai = 0; ai < group.activities.length; ai++) {
      const act = group.activities[ai];
      statements.push(
        db
          .prepare(
            `INSERT INTO activities (id, user_id, group_id, name, icon, sort_order, archived_at, created_at)
             VALUES (?, ?, ?, ?, ?, ?, NULL, ?)`
          )
          .bind(newId(), userId, groupId, act.name, act.icon, ai, now)
      );
    }
  }

  for (let ti = 0; ti < DEFAULT_TEMPLATES.length; ti++) {
    const tpl = DEFAULT_TEMPLATES[ti];
    statements.push(
      db
        .prepare(
          `INSERT INTO note_templates (id, user_id, name, icon, body_markdown, is_builtin, sort_order, created_at)
           VALUES (?, ?, ?, ?, ?, 1, ?, ?)`
        )
        .bind(newId(), userId, tpl.name, tpl.icon, tpl.bodyMarkdown, ti, now)
    );
  }

  await db.batch(statements);
}
