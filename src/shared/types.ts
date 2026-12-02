export type MoodTier = 1 | 2 | 3 | 4 | 5;
export type ThemeMode = 'system' | 'light' | 'dark';
export type ColorPaletteId =
  | 'default'
  | 'pastel'
  | 'ocean'
  | 'warm'
  | 'colorblind'
  | 'high_contrast'
  | 'custom';
export type EmojiStyle = 'classic' | 'expressive' | 'minimal';
export type FontSize = 'sm' | 'md' | 'lg' | 'xl';
export type LocaleCode = 'en' | 'es' | 'fr' | 'de' | 'cs';
export type TimeFormat = '12h' | '24h';
export type WeekStart = 0 | 1 | 6;
export type ScopeName = 'read' | 'write' | 'analytics' | 'admin';

export interface UserProfile {
  id: string;
  email: string;
  displayName: string;
  hasPinLock: boolean;
  pinLockTimeoutMinutes: number;
  hasPasskey: boolean;
  createdAt: string;
}

export interface UserSettings {
  userId: string;
  themeMode: ThemeMode;
  colorPalette: ColorPaletteId;
  customTierColors: Partial<Record<MoodTier, string>>;
  emojiStyle: EmojiStyle;
  fontSize: FontSize;
  highContrast: boolean;
  locale: LocaleCode;
  weekStart: WeekStart;
  timeFormat: TimeFormat;
  timezone: string;
  reminderEnabled: boolean;
  reminderTime: string;
  reminderText: string;
  updatedAt: string;
}

export interface Mood {
  id: string;
  userId: string;
  tier: MoodTier;
  name: string;
  emoji: string;
  isDefault: boolean;
  sortOrder: number;
  archivedAt: string | null;
  createdAt: string;
}

export interface ActivityGroup {
  id: string;
  userId: string;
  name: string;
  sortOrder: number;
  isCollapsed: boolean;
  archivedAt: string | null;
  createdAt: string;
}

export interface Activity {
  id: string;
  userId: string;
  groupId: string;
  name: string;
  icon: string;
  sortOrder: number;
  archivedAt: string | null;
  createdAt: string;
}

export interface NoteTemplate {
  id: string;
  userId: string;
  name: string;
  icon: string;
  bodyMarkdown: string;
  isBuiltin: boolean;
  sortOrder: number;
  createdAt: string;
}

export interface Attachment {
  id: string;
  userId: string;
  entryId: string;
  kind: 'photo' | 'audio';
  storageKey: string;
  url: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  durationSeconds: number | null;
  transcript: string;
  sortOrder: number;
  createdAt: string;
}

export interface Entry {
  id: string;
  userId: string;
  moodId: string;
  occurredAt: string;
  entryDate: string; // YYYY-MM-DD
  entryTime: string; // HH:MM
  noteTitle: string;
  noteMarkdown: string;
  templateId: string | null;
  clientId: string | null;
  activityIds: string[];
  attachments: Attachment[];
  createdAt: string;
  updatedAt: string;
}

export type GoalKind = 'challenge' | 'activity';
export type GoalRepetitionType = 'daily' | 'weekly' | 'monthly';

export interface Goal {
  id: string;
  userId: string;
  title: string;
  icon: string;
  color: string;
  kind: GoalKind;
  activityId: string | null;
  repetitionType: GoalRepetitionType;
  targetPerPeriod: number;
  daysOfWeek: number[]; // 0=Sun..6=Sat
  startDate: string;
  reminderEnabled: boolean;
  reminderTime: string;
  reminderText: string;
  archivedAt: string | null;
  createdAt: string;
}

export interface GoalStats {
  goalId: string;
  level: number;
  nextLevelAt: number;
  totalCompletions: number;
  monthlyCompletions: number;
  currentStreak: number;
  longestStreak: number;
  successRate1w: number;
  successRate1wDelta: number;
  successRate4w: number;
  successRate4wDelta: number;
  completedDates: string[];
  completedToday: boolean;
}

export interface GoalWithStats extends Goal {
  stats: GoalStats;
}

export interface ApiTokenInfo {
  id: string;
  name: string;
  tokenPrefix: string;
  scopes: ScopeName[];
  lastUsedAt: string | null;
  expiresAt: string | null;
  createdAt: string;
}

export interface OAuthConnectionInfo {
  clientId: string;
  clientName: string;
  clientUri: string | null;
  scopes: ScopeName[];
  connectedAt: string;
  lastUsedAt: string | null;
  expiresAt: string;
  isCimd: boolean;
}

export interface Achievement {
  id: string;
  title: string;
  description: string;
  icon: string;
  unlocked: boolean;
  progress: number;
  target: number;
}

export interface MoodCountStat {
  moodId: string;
  tier: MoodTier;
  name: string;
  emoji: string;
  count: number;
  percentage: number;
}

export interface DailyMoodPoint {
  date: string;
  avgTier: number;
  entryCount: number;
  primaryMoodId: string;
  primaryTier: MoodTier;
}

export interface ActivityCorrelation {
  activityId: string;
  name: string;
  icon: string;
  groupId: string;
  count: number;
  avgMoodWith: number;
  avgMoodWithout: number;
  moodDelta: number;
  moodDistribution: Record<MoodTier, number>;
  currentStreak: number;
  coOccurring: Array<{ activityId: string; name: string; count: number }>;
}

export interface AnalyticsSummary {
  totalEntries: number;
  activeDays: number;
  avgTier: number;
  currentStreak: number;
  longestStreak: number;
  moodCounts: MoodCountStat[];
  tierCounts: Record<MoodTier, number>;
  dailyTrend: DailyMoodPoint[];
  dayOfWeekAvg: Array<{ day: number; avgTier: number; count: number }>;
  activityCorrelations: ActivityCorrelation[];
  achievements: Achievement[];
}

export interface YearInPixelsData {
  year: number;
  days: Record<string, { avgTier: number; primaryMoodId: string; primaryTier: MoodTier; count: number }>;
  tierCounts: Record<MoodTier, number>;
}

export interface GalleryPhoto extends Attachment {
  entryDate: string;
  entryTime: string;
  moodId: string;
  noteTitle: string;
}

export interface BootstrapPayload {
  user: UserProfile;
  settings: UserSettings;
  moods: Mood[];
  activityGroups: ActivityGroup[];
  activities: Activity[];
  templates: NoteTemplate[];
  goals: GoalWithStats[];
  vapidPublicKey: string | null;
}

export interface BackupSnapshot {
  version: 1;
  exportedAt: string;
  app: 'journal.josh.software';
  settings: Omit<UserSettings, 'userId' | 'updatedAt'>;
  moods: Array<Omit<Mood, 'userId'>>;
  activityGroups: Array<Omit<ActivityGroup, 'userId'>>;
  activities: Array<Omit<Activity, 'userId'>>;
  templates: Array<Omit<NoteTemplate, 'userId'>>;
  entries: Array<{
    id: string;
    moodId: string;
    occurredAt: string;
    entryDate: string;
    entryTime: string;
    noteTitle: string;
    noteMarkdown: string;
    templateId: string | null;
    activityIds: string[];
    createdAt: string;
    updatedAt: string;
  }>;
  goals: Array<Omit<Goal, 'userId'>>;
  goalCompletions: Array<{
    goalId: string;
    completionDate: string;
    source: 'manual' | 'entry';
    entryId: string | null;
  }>;
}
