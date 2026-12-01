import type {
  ColorPaletteId,
  EmojiStyle,
  FontSize,
  LocaleCode,
  MoodTier,
  ThemeMode,
  TimeFormat,
  UserSettings,
  WeekStart,
} from '@shared/types';

interface SettingsRow {
  user_id: string;
  theme_mode: ThemeMode;
  color_palette: ColorPaletteId;
  custom_tier_colors: string;
  emoji_style: EmojiStyle;
  font_size: FontSize;
  high_contrast: number;
  locale: LocaleCode;
  week_start: WeekStart;
  time_format: TimeFormat;
  timezone: string;
  reminder_enabled: number;
  reminder_time: string;
  reminder_text: string;
  updated_at: string;
}

function mapSettings(row: SettingsRow): UserSettings {
  let customColors: Partial<Record<MoodTier, string>> = {};
  try {
    customColors = JSON.parse(row.custom_tier_colors || '{}');
  } catch {
    customColors = {};
  }
  return {
    userId: row.user_id,
    themeMode: row.theme_mode,
    colorPalette: row.color_palette,
    customTierColors: customColors,
    emojiStyle: row.emoji_style,
    fontSize: row.font_size,
    highContrast: Boolean(row.high_contrast),
    locale: row.locale,
    weekStart: row.week_start,
    timeFormat: row.time_format,
    timezone: row.timezone,
    reminderEnabled: Boolean(row.reminder_enabled),
    reminderTime: row.reminder_time,
    reminderText: row.reminder_text,
    updatedAt: row.updated_at,
  };
}

export async function getUserSettings(db: D1Database, userId: string): Promise<UserSettings> {
  const row = await db
    .prepare('SELECT * FROM user_settings WHERE user_id = ?')
    .bind(userId)
    .first<SettingsRow>();
  if (row) return mapSettings(row);

  const now = new Date().toISOString();
  await db
    .prepare(
      `INSERT OR IGNORE INTO user_settings (user_id, updated_at) VALUES (?, ?)`
    )
    .bind(userId, now)
    .run();

  const created = await db
    .prepare('SELECT * FROM user_settings WHERE user_id = ?')
    .bind(userId)
    .first<SettingsRow>();
  return mapSettings(created!);
}

export async function updateUserSettings(
  db: D1Database,
  userId: string,
  patch: Partial<Omit<UserSettings, 'userId' | 'updatedAt'>>
): Promise<UserSettings> {
  const current = await getUserSettings(db, userId);
  const next: UserSettings = {
    ...current,
    ...patch,
    customTierColors: patch.customTierColors ?? current.customTierColors,
    updatedAt: new Date().toISOString(),
  };

  await db
    .prepare(
      `UPDATE user_settings
       SET theme_mode = ?, color_palette = ?, custom_tier_colors = ?, emoji_style = ?,
           font_size = ?, high_contrast = ?, locale = ?, week_start = ?, time_format = ?,
           timezone = ?, reminder_enabled = ?, reminder_time = ?, reminder_text = ?, updated_at = ?
       WHERE user_id = ?`
    )
    .bind(
      next.themeMode,
      next.colorPalette,
      JSON.stringify(next.customTierColors),
      next.emojiStyle,
      next.fontSize,
      next.highContrast ? 1 : 0,
      next.locale,
      next.weekStart,
      next.timeFormat,
      next.timezone,
      next.reminderEnabled ? 1 : 0,
      next.reminderTime,
      next.reminderText,
      next.updatedAt,
      userId
    )
    .run();

  return next;
}
