import { Hono, type Context } from 'hono';
import type { MoodTier, ScopeName } from '@shared/types';
import type { Env } from '../env';
import { getUserProfile, hasScope, resolveAuth, type AuthContext } from '../auth';
import { getOrigin, isAllowedResource } from '../oauth';
import { createMood, listMoods, replaceMood, updateMood } from '../services/moods';
import {
  createActivity,
  createActivityGroup,
  listActivities,
  listActivityGroups,
  updateActivity,
} from '../services/activities';
import { createTemplate, listTemplates } from '../services/templates';
import { createEntry, deleteEntry, getEntry, listEntries, updateEntry } from '../services/entries';
import { createGoal, listGoalsWithStats, toggleGoalCompletion } from '../services/goals';
import { getAnalyticsSummary, getMoodDetailStats, getYearInPixels } from '../services/analytics';
import { exportEntriesCsv, importEntriesCsv } from '../services/portability';

interface JsonRpcRequest {
  jsonrpc: '2.0';
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

const DEFAULT_PROTOCOL_VERSION = '2025-03-26';
const SUPPORTED_PROTOCOL_VERSIONS = new Set(['2025-11-25', '2025-06-18', '2025-03-26']);

class InsufficientScopeError extends Error {
  requiredScope: ScopeName;
  constructor(requiredScope: ScopeName, message: string) {
    super(message);
    this.requiredScope = requiredScope;
  }
}

interface McpToolAnnotations {
  readOnlyHint?: boolean;
  destructiveHint?: boolean;
  idempotentHint?: boolean;
  openWorldHint?: boolean;
}

interface McpToolDef {
  name: string;
  description: string;
  requiredScope: ScopeName;
  inputSchema: Record<string, unknown>;
  outputSchema?: Record<string, unknown>;
  annotations?: McpToolAnnotations;
  securitySchemes?: Array<{ type: 'oauth2'; scopes: string[] }>;
  _meta?: Record<string, unknown>;
}

const READ_ANNOTATIONS: McpToolAnnotations = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
};

const WRITE_ANNOTATIONS: McpToolAnnotations = {
  readOnlyHint: false,
  destructiveHint: false,
  openWorldHint: false,
};

const DESTRUCTIVE_ANNOTATIONS: McpToolAnnotations = {
  readOnlyHint: false,
  destructiveHint: true,
  openWorldHint: false,
};

const TOOLS: McpToolDef[] = [
  {
    name: 'get_profile',
    description:
      'Return the authenticated Journal user profile represented by this request. The opaque id uniquely identifies the account and remains stable across token refresh and reconnection.',
    requiredScope: 'read',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
    outputSchema: {
      $schema: 'https://json-schema.org/draft/2020-12/schema',
      type: 'object',
      properties: {
        id: {
          type: 'string',
          minLength: 1,
          pattern: '\\S',
          description: 'Stable opaque account identifier.',
        },
        name: {
          type: 'string',
          description: 'Display name for the authenticated user.',
        },
        email: {
          type: 'string',
          description: 'Email address for display.',
        },
      },
      required: ['id'],
      additionalProperties: false,
    },
    annotations: READ_ANNOTATIONS,
    securitySchemes: [{ type: 'oauth2', scopes: ['read'] }],
    _meta: { 'openai/profile': true },
  },
  {
    name: 'list_moods',
    description: 'List all configured moods (5 tiers + custom sub-moods) for the authenticated user.',
    requiredScope: 'read',
    annotations: READ_ANNOTATIONS,
    inputSchema: {
      type: 'object',
      properties: { includeArchived: { type: 'boolean', default: false } },
    },
  },
  {
    name: 'upsert_mood',
    description: 'Create a custom mood under a tier (1=Awful..5=Rad) or update an existing mood.',
    requiredScope: 'write',
    annotations: WRITE_ANNOTATIONS,
    inputSchema: {
      type: 'object',
      properties: {
        moodId: { type: 'string', description: 'Provide to update an existing mood; omit to create new.' },
        tier: { type: 'integer', minimum: 1, maximum: 5 },
        name: { type: 'string' },
        emoji: { type: 'string' },
        archived: { type: 'boolean' },
      },
      required: ['name'],
    },
  },
  {
    name: 'replace_mood',
    description: 'Merge/replace all entries using sourceMoodId into targetMoodId, optionally archiving or deleting the source.',
    requiredScope: 'write',
    annotations: DESTRUCTIVE_ANNOTATIONS,
    inputSchema: {
      type: 'object',
      properties: {
        sourceMoodId: { type: 'string' },
        targetMoodId: { type: 'string' },
        afterAction: { type: 'string', enum: ['keep', 'archive', 'delete'], default: 'keep' },
      },
      required: ['sourceMoodId', 'targetMoodId'],
    },
  },
  {
    name: 'list_activities',
    description: 'List all activity groups and activities/tags for the authenticated user.',
    requiredScope: 'read',
    annotations: READ_ANNOTATIONS,
    inputSchema: {
      type: 'object',
      properties: { includeArchived: { type: 'boolean', default: false } },
    },
  },
  {
    name: 'create_activity_group',
    description: 'Create a new activity group category.',
    requiredScope: 'write',
    annotations: WRITE_ANNOTATIONS,
    inputSchema: {
      type: 'object',
      properties: { name: { type: 'string' } },
      required: ['name'],
    },
  },
  {
    name: 'upsert_activity',
    description: 'Create a new activity in a group, or update an existing activity.',
    requiredScope: 'write',
    annotations: WRITE_ANNOTATIONS,
    inputSchema: {
      type: 'object',
      properties: {
        activityId: { type: 'string' },
        groupId: { type: 'string' },
        name: { type: 'string' },
        icon: { type: 'string' },
        archived: { type: 'boolean' },
      },
      required: ['name'],
    },
  },
  {
    name: 'list_templates',
    description: 'List writing templates available for journal entries.',
    requiredScope: 'read',
    annotations: READ_ANNOTATIONS,
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'create_template',
    description: 'Create a reusable markdown writing template.',
    requiredScope: 'write',
    annotations: WRITE_ANNOTATIONS,
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string' },
        icon: { type: 'string' },
        bodyMarkdown: { type: 'string' },
      },
      required: ['name', 'bodyMarkdown'],
    },
  },
  {
    name: 'log_entry',
    description:
      'Log a new journal entry with mood (by moodId or moodName), activities (by IDs or names), optional date/time, note title, and markdown note.',
    requiredScope: 'write',
    annotations: WRITE_ANNOTATIONS,
    inputSchema: {
      type: 'object',
      properties: {
        moodId: { type: 'string', description: 'Exact mood ID (optional if moodName is provided)' },
        moodName: { type: 'string', description: 'Case-insensitive mood name like "Rad", "Good", "Meh"' },
        activityIds: { type: 'array', items: { type: 'string' } },
        activityNames: { type: 'array', items: { type: 'string' }, description: 'Activity names matched case-insensitively' },
        entryDate: { type: 'string', description: 'Local date YYYY-MM-DD (defaults to today)' },
        entryTime: { type: 'string', description: 'Local time HH:MM 24h (defaults to now)' },
        noteTitle: { type: 'string' },
        noteMarkdown: { type: 'string' },
      },
    },
  },
  {
    name: 'get_entry',
    description: 'Retrieve a single journal entry by ID, including activities and attachment metadata/transcripts.',
    requiredScope: 'read',
    annotations: READ_ANNOTATIONS,
    inputSchema: {
      type: 'object',
      properties: { entryId: { type: 'string' } },
      required: ['entryId'],
    },
  },
  {
    name: 'update_entry',
    description: 'Update mood, activities, date/time, or notes on an existing journal entry.',
    requiredScope: 'write',
    annotations: WRITE_ANNOTATIONS,
    inputSchema: {
      type: 'object',
      properties: {
        entryId: { type: 'string' },
        moodId: { type: 'string' },
        activityIds: { type: 'array', items: { type: 'string' } },
        entryDate: { type: 'string' },
        entryTime: { type: 'string' },
        noteTitle: { type: 'string' },
        noteMarkdown: { type: 'string' },
      },
      required: ['entryId'],
    },
  },
  {
    name: 'delete_entry',
    description: 'Delete a journal entry and any attached media permanently.',
    requiredScope: 'write',
    annotations: DESTRUCTIVE_ANNOTATIONS,
    inputSchema: {
      type: 'object',
      properties: { entryId: { type: 'string' } },
      required: ['entryId'],
    },
  },
  {
    name: 'search_entries',
    description: 'Search and filter journal entries by date range, mood, mood tier, activities, full-text query, or media presence.',
    requiredScope: 'read',
    annotations: READ_ANNOTATIONS,
    inputSchema: {
      type: 'object',
      properties: {
        from: { type: 'string', description: 'Start date YYYY-MM-DD' },
        to: { type: 'string', description: 'End date YYYY-MM-DD' },
        moodId: { type: 'string' },
        moodTier: { type: 'integer', minimum: 1, maximum: 5 },
        activityIds: { type: 'array', items: { type: 'string' } },
        query: { type: 'string', description: 'Full-text search across notes and voice transcripts' },
        hasPhotos: { type: 'boolean' },
        hasAudio: { type: 'boolean' },
        hasNotes: { type: 'boolean' },
        limit: { type: 'integer', default: 50 },
        offset: { type: 'integer', default: 0 },
      },
    },
  },
  {
    name: 'list_goals',
    description: 'List all goals with live stats (level, current/longest streak, 1w & 4w success rates, completions).',
    requiredScope: 'read',
    annotations: READ_ANNOTATIONS,
    inputSchema: {
      type: 'object',
      properties: { includeArchived: { type: 'boolean', default: false } },
    },
  },
  {
    name: 'create_goal',
    description: 'Create a challenge goal or activity-linked habit goal with daily, weekly, or monthly repetition.',
    requiredScope: 'write',
    annotations: WRITE_ANNOTATIONS,
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        icon: { type: 'string' },
        color: { type: 'string' },
        kind: { type: 'string', enum: ['challenge', 'activity'] },
        activityId: { type: 'string' },
        repetitionType: { type: 'string', enum: ['daily', 'weekly', 'monthly'] },
        targetPerPeriod: { type: 'integer', minimum: 1, maximum: 31 },
        daysOfWeek: { type: 'array', items: { type: 'integer', minimum: 0, maximum: 6 } },
        startDate: { type: 'string', description: 'YYYY-MM-DD (can be backdated for activity goals)' },
      },
      required: ['kind', 'repetitionType'],
    },
  },
  {
    name: 'toggle_goal_completion',
    description: 'Mark or unmark a goal as completed on a given date (defaults to today).',
    requiredScope: 'write',
    annotations: WRITE_ANNOTATIONS,
    inputSchema: {
      type: 'object',
      properties: {
        goalId: { type: 'string' },
        date: { type: 'string', description: 'YYYY-MM-DD' },
        completed: { type: 'boolean' },
      },
      required: ['goalId'],
    },
  },
  {
    name: 'get_mood_analytics',
    description:
      'Compute mood trends, mood counts, journaling streaks, day-of-week averages, activity-to-mood correlations, and achievements.',
    requiredScope: 'analytics',
    annotations: READ_ANNOTATIONS,
    inputSchema: {
      type: 'object',
      properties: {
        from: { type: 'string', description: 'Start date YYYY-MM-DD' },
        to: { type: 'string', description: 'End date YYYY-MM-DD' },
      },
    },
  },
  {
    name: 'get_mood_detail_stats',
    description: 'Get dedicated statistics for a single mood (frequency, monthly trend, top co-occurring activities).',
    requiredScope: 'analytics',
    annotations: READ_ANNOTATIONS,
    inputSchema: {
      type: 'object',
      properties: {
        moodId: { type: 'string' },
        from: { type: 'string' },
        to: { type: 'string' },
      },
      required: ['moodId'],
    },
  },
  {
    name: 'get_year_in_pixels',
    description: 'Get the 12x31 Year in Pixels matrix and tier summary for a specific year.',
    requiredScope: 'analytics',
    annotations: READ_ANNOTATIONS,
    inputSchema: {
      type: 'object',
      properties: { year: { type: 'integer' } },
    },
  },
  {
    name: 'export_entries_csv',
    description: 'Export journal entries as CSV.',
    requiredScope: 'read',
    annotations: READ_ANNOTATIONS,
    inputSchema: {
      type: 'object',
      properties: { from: { type: 'string' }, to: { type: 'string' } },
    },
  },
  {
    name: 'import_entries_csv',
    description: 'Import entries from a CSV export string (auto-creates missing moods and activities).',
    requiredScope: 'write',
    annotations: WRITE_ANNOTATIONS,
    inputSchema: {
      type: 'object',
      properties: { csv: { type: 'string' } },
      required: ['csv'],
    },
  },
];

const RESOURCES = [
  {
    uri: 'journal://config/moods',
    name: 'Configured Moods',
    description: 'All moods (5 tiers and custom sub-moods) for mapping check-ins accurately.',
    mimeType: 'application/json',
  },
  {
    uri: 'journal://config/activities',
    name: 'Activity Groups & Activities',
    description: 'Complete catalog of grouped activities and tags.',
    mimeType: 'application/json',
  },
  {
    uri: 'journal://config/templates',
    name: 'Writing Templates',
    description: 'Reusable markdown note templates.',
    mimeType: 'application/json',
  },
  {
    uri: 'journal://goals/active',
    name: 'Active Goals & Streaks',
    description: 'All active habit/challenge goals with live streaks, levels, and success rates.',
    mimeType: 'application/json',
  },
  {
    uri: 'journal://summary/recent',
    name: 'Recent 30-Day Journal Summary',
    description: 'Last 30 days of analytics, mood trends, top correlations, and recent entries.',
    mimeType: 'application/json',
  },
];

const PROMPTS = [
  {
    name: 'evening_checkin',
    description: 'Guided 3-question evening check-in that helps the user reflect and logs a journal entry.',
    arguments: [{ name: 'focus', description: 'Optional area to focus on (e.g., work, energy, gratitude)', required: false }],
  },
  {
    name: 'weekly_reflection',
    description: 'Analyze the past 7 days of moods, activities, notes, and goals to produce an actionable weekly reflection.',
    arguments: [],
  },
  {
    name: 'mood_pattern_deep_dive',
    description: 'Investigate which activities most strongly boost or drain mood over the past 30–90 days.',
    arguments: [{ name: 'days', description: 'Lookback window in days (default 60)', required: false }],
  },
  {
    name: 'goal_coaching',
    description: 'Review active goals, streaks, and success rate trends to suggest practical adjustments.',
    arguments: [],
  },
];

async function executeTool(
  env: Env,
  auth: AuthContext,
  name: string,
  args: Record<string, unknown>
): Promise<unknown> {
  const def = TOOLS.find((t) => t.name === name);
  if (!def) throw new Error(`Unknown tool: ${name}`);
  if (!hasScope(auth, def.requiredScope)) {
    throw new InsufficientScopeError(
      def.requiredScope,
      `Insufficient scope: tool "${name}" requires "${def.requiredScope}" scope.`
    );
  }

  const db = env.DB;
  const userId = auth.userId;

  switch (name) {
    case 'get_profile': {
      const user = await getUserProfile(db, userId);
      if (!user) throw new Error('Authenticated user profile not found');
      return {
        id: user.id,
        ...(user.displayName ? { name: user.displayName } : {}),
        ...(user.email ? { email: user.email } : {}),
      };
    }

    case 'list_moods':
      return { moods: await listMoods(db, userId, Boolean(args.includeArchived)) };

    case 'upsert_mood': {
      if (typeof args.moodId === 'string' && args.moodId) {
        const updated = await updateMood(db, userId, args.moodId, {
          name: typeof args.name === 'string' ? args.name : undefined,
          emoji: typeof args.emoji === 'string' ? args.emoji : undefined,
          tier: typeof args.tier === 'number' ? (args.tier as MoodTier) : undefined,
          archived: typeof args.archived === 'boolean' ? args.archived : undefined,
        });
        if (!updated) throw new Error('Mood not found');
        return { mood: updated };
      }
      return {
        mood: await createMood(db, userId, {
          tier: (typeof args.tier === 'number' ? args.tier : 3) as MoodTier,
          name: String(args.name),
          emoji: typeof args.emoji === 'string' ? args.emoji : '✨',
        }),
      };
    }

    case 'replace_mood':
      return replaceMood(
        db,
        userId,
        String(args.sourceMoodId),
        String(args.targetMoodId),
        (args.afterAction as 'keep' | 'archive' | 'delete') || 'keep'
      );

    case 'list_activities': {
      const inc = Boolean(args.includeArchived);
      const [activityGroups, activities] = await Promise.all([
        listActivityGroups(db, userId, inc),
        listActivities(db, userId, inc),
      ]);
      return { activityGroups, activities };
    }

    case 'create_activity_group':
      return { group: await createActivityGroup(db, userId, { name: String(args.name) }) };

    case 'upsert_activity': {
      if (typeof args.activityId === 'string' && args.activityId) {
        const updated = await updateActivity(db, userId, args.activityId, {
          groupId: typeof args.groupId === 'string' ? args.groupId : undefined,
          name: typeof args.name === 'string' ? args.name : undefined,
          icon: typeof args.icon === 'string' ? args.icon : undefined,
          archived: typeof args.archived === 'boolean' ? args.archived : undefined,
        });
        if (!updated) throw new Error('Activity not found');
        return { activity: updated };
      }
      let groupId = typeof args.groupId === 'string' ? args.groupId : '';
      if (!groupId) {
        const groups = await listActivityGroups(db, userId, false);
        groupId = groups[0]?.id ?? (await createActivityGroup(db, userId, { name: 'General' })).id;
      }
      return {
        activity: await createActivity(db, userId, {
          groupId,
          name: String(args.name),
          icon: typeof args.icon === 'string' ? args.icon : 'sparkles',
        }),
      };
    }

    case 'list_templates':
      return { templates: await listTemplates(db, userId) };

    case 'create_template':
      return {
        template: await createTemplate(db, userId, {
          name: String(args.name),
          icon: typeof args.icon === 'string' ? args.icon : 'file-text',
          bodyMarkdown: String(args.bodyMarkdown ?? ''),
        }),
      };

    case 'log_entry': {
      let moodId = typeof args.moodId === 'string' ? args.moodId : '';
      if (!moodId && typeof args.moodName === 'string') {
        const moods = await listMoods(db, userId, true);
        const match = moods.find((m) => m.name.toLowerCase() === args.moodName!.toString().trim().toLowerCase());
        if (!match) throw new Error(`No mood found matching "${args.moodName}"`);
        moodId = match.id;
      }
      if (!moodId) throw new Error('Either moodId or moodName is required.');

      const resolvedActIds = new Set<string>(Array.isArray(args.activityIds) ? args.activityIds.map(String) : []);
      if (Array.isArray(args.activityNames) && args.activityNames.length > 0) {
        const allActs = await listActivities(db, userId, true);
        const byLower = new Map(allActs.map((a) => [a.name.toLowerCase(), a.id]));
        for (const rawName of args.activityNames) {
          const found = byLower.get(String(rawName).trim().toLowerCase());
          if (found) resolvedActIds.add(found);
        }
      }

      const entry = await createEntry(db, userId, {
        moodId,
        activityIds: Array.from(resolvedActIds),
        entryDate: typeof args.entryDate === 'string' ? args.entryDate : undefined,
        entryTime: typeof args.entryTime === 'string' ? args.entryTime : undefined,
        noteTitle: typeof args.noteTitle === 'string' ? args.noteTitle : undefined,
        noteMarkdown: typeof args.noteMarkdown === 'string' ? args.noteMarkdown : undefined,
      });
      return { entry };
    }

    case 'get_entry': {
      const entry = await getEntry(db, userId, String(args.entryId));
      if (!entry) throw new Error('Entry not found');
      return { entry };
    }

    case 'update_entry': {
      const updated = await updateEntry(db, userId, String(args.entryId), {
        moodId: typeof args.moodId === 'string' ? args.moodId : undefined,
        activityIds: Array.isArray(args.activityIds) ? args.activityIds.map(String) : undefined,
        entryDate: typeof args.entryDate === 'string' ? args.entryDate : undefined,
        entryTime: typeof args.entryTime === 'string' ? args.entryTime : undefined,
        noteTitle: typeof args.noteTitle === 'string' ? args.noteTitle : undefined,
        noteMarkdown: typeof args.noteMarkdown === 'string' ? args.noteMarkdown : undefined,
      });
      if (!updated) throw new Error('Entry not found');
      return { entry: updated };
    }

    case 'delete_entry': {
      const deleted = await deleteEntry(db, env.MEDIA, userId, String(args.entryId));
      return { deleted };
    }

    case 'search_entries':
      return listEntries(db, userId, {
        from: typeof args.from === 'string' ? args.from : undefined,
        to: typeof args.to === 'string' ? args.to : undefined,
        moodId: typeof args.moodId === 'string' ? args.moodId : undefined,
        moodTier: typeof args.moodTier === 'number' ? (args.moodTier as MoodTier) : undefined,
        activityIds: Array.isArray(args.activityIds) ? args.activityIds.map(String) : undefined,
        query: typeof args.query === 'string' ? args.query : undefined,
        hasPhotos: Boolean(args.hasPhotos),
        hasAudio: Boolean(args.hasAudio),
        hasNotes: Boolean(args.hasNotes),
        limit: typeof args.limit === 'number' ? args.limit : 50,
        offset: typeof args.offset === 'number' ? args.offset : 0,
      });

    case 'list_goals':
      return { goals: await listGoalsWithStats(db, userId, Boolean(args.includeArchived)) };

    case 'create_goal':
      return {
        goal: await createGoal(db, userId, {
          title: typeof args.title === 'string' ? args.title : undefined,
          icon: typeof args.icon === 'string' ? args.icon : undefined,
          color: typeof args.color === 'string' ? args.color : undefined,
          kind: args.kind === 'activity' ? 'activity' : 'challenge',
          activityId: typeof args.activityId === 'string' ? args.activityId : undefined,
          repetitionType: (args.repetitionType as 'daily' | 'weekly' | 'monthly') || 'daily',
          targetPerPeriod: typeof args.targetPerPeriod === 'number' ? args.targetPerPeriod : undefined,
          daysOfWeek: Array.isArray(args.daysOfWeek) ? args.daysOfWeek.map(Number) : undefined,
          startDate: typeof args.startDate === 'string' ? args.startDate : undefined,
        }),
      };

    case 'toggle_goal_completion':
      return toggleGoalCompletion(
        db,
        userId,
        String(args.goalId),
        typeof args.date === 'string' ? args.date : new Date().toISOString().slice(0, 10),
        typeof args.completed === 'boolean' ? args.completed : undefined
      );

    case 'get_mood_analytics':
      return {
        summary: await getAnalyticsSummary(db, userId, {
          from: typeof args.from === 'string' ? args.from : undefined,
          to: typeof args.to === 'string' ? args.to : undefined,
        }),
      };

    case 'get_mood_detail_stats': {
      const stats = await getMoodDetailStats(db, userId, String(args.moodId), {
        from: typeof args.from === 'string' ? args.from : undefined,
        to: typeof args.to === 'string' ? args.to : undefined,
      });
      if (!stats) throw new Error('Mood not found');
      return { stats };
    }

    case 'get_year_in_pixels':
      return {
        pixels: await getYearInPixels(
          db,
          userId,
          typeof args.year === 'number' ? args.year : new Date().getUTCFullYear()
        ),
      };

    case 'export_entries_csv':
      return {
        csv: await exportEntriesCsv(db, userId, {
          from: typeof args.from === 'string' ? args.from : undefined,
          to: typeof args.to === 'string' ? args.to : undefined,
        }),
      };

    case 'import_entries_csv':
      return importEntriesCsv(db, userId, String(args.csv ?? ''));

    default:
      throw new Error(`Unhandled tool: ${name}`);
  }
}

async function readResource(env: Env, auth: AuthContext, uri: string): Promise<{ uri: string; mimeType: string; text: string }> {
  if (!hasScope(auth, 'read')) {
    throw new InsufficientScopeError('read', 'Insufficient scope: reading resources requires "read" scope.');
  }
  const db = env.DB;
  const userId = auth.userId;

  switch (uri) {
    case 'journal://config/moods':
      return { uri, mimeType: 'application/json', text: JSON.stringify(await listMoods(db, userId, false), null, 2) };
    case 'journal://config/activities': {
      const [groups, activities] = await Promise.all([
        listActivityGroups(db, userId, false),
        listActivities(db, userId, false),
      ]);
      return { uri, mimeType: 'application/json', text: JSON.stringify({ groups, activities }, null, 2) };
    }
    case 'journal://config/templates':
      return { uri, mimeType: 'application/json', text: JSON.stringify(await listTemplates(db, userId), null, 2) };
    case 'journal://goals/active':
      return { uri, mimeType: 'application/json', text: JSON.stringify(await listGoalsWithStats(db, userId, false), null, 2) };
    case 'journal://summary/recent': {
      const today = new Date();
      const from = new Date(today.getTime() - 30 * 86400000).toISOString().slice(0, 10);
      const [summary, recent] = await Promise.all([
        getAnalyticsSummary(db, userId, { from }),
        listEntries(db, userId, { from, limit: 30 }),
      ]);
      return { uri, mimeType: 'application/json', text: JSON.stringify({ from, summary, recentEntries: recent.entries }, null, 2) };
    }
    default:
      throw new Error(`Unknown resource URI: ${uri}`);
  }
}

function getPromptMessages(name: string, args: Record<string, string> = {}) {
  switch (name) {
    case 'evening_checkin':
      return {
        description: 'Guided evening check-in to capture mood, activities, and a brief note.',
        messages: [
          {
            role: 'user',
            content: {
              type: 'text',
              text: `Guide me through a quick evening check-in${args.focus ? ` focusing on ${args.focus}` : ''}. First read journal://config/moods and journal://config/activities so you know my exact moods and tags. Ask me 2-3 brief questions, then propose and log the entry using log_entry once I confirm.`,
            },
          },
        ],
      };
    case 'weekly_reflection':
      return {
        description: 'Weekly review of moods, activities, and goals.',
        messages: [
          {
            role: 'user',
            content: {
              type: 'text',
              text: 'Review my last 7 days using search_entries, get_mood_analytics, and list_goals. Summarize my mood highs/lows, strongest activity correlations, goal progress, and 2 gentle suggestions for next week.',
            },
          },
        ],
      };
    case 'mood_pattern_deep_dive':
      return {
        description: 'Deep correlation analysis of habits and emotional patterns.',
        messages: [
          {
            role: 'user',
            content: {
              type: 'text',
              text: `Analyze my journal data over the past ${args.days || '60'} days using get_mood_analytics and search_entries. Highlight the top positive and negative activity-to-mood correlations, day-of-week patterns, and recurring themes in my notes.`,
            },
          },
        ],
      };
    case 'goal_coaching':
      return {
        description: 'Habit and goal progress coaching.',
        messages: [
          {
            role: 'user',
            content: {
              type: 'text',
              text: 'Inspect my active goals via list_goals and recent mood trends via get_mood_analytics. Celebrate current streaks and levels, identify any slipping 1-week/4-week success rates, and suggest realistic tweaks.',
            },
          },
        ],
      };
    default:
      throw new Error(`Unknown prompt: ${name}`);
  }
}

async function handleJsonRpc(env: Env, auth: AuthContext, req: JsonRpcRequest) {
  const id = req.id ?? null;

  if (req.method === 'notifications/initialized' || req.method === 'notifications/cancelled') {
    return null; // notification, no response body
  }

  try {
    switch (req.method) {
      case 'initialize': {
        const requestedVersion =
          typeof req.params?.protocolVersion === 'string' ? req.params.protocolVersion : undefined;
        const protocolVersion =
          requestedVersion && SUPPORTED_PROTOCOL_VERSIONS.has(requestedVersion)
            ? requestedVersion
            : DEFAULT_PROTOCOL_VERSION;
        return {
          jsonrpc: '2.0',
          id,
          result: {
            protocolVersion,
            capabilities: {
              tools: { listChanged: false },
              resources: { subscribe: false, listChanged: false },
              prompts: { listChanged: false },
            },
            serverInfo: {
              name: 'journal-josh-software-mcp',
              version: '1.0.0',
            },
          },
        };
      }

      case 'ping':
        return { jsonrpc: '2.0', id, result: {} };

      case 'tools/list':
        return {
          jsonrpc: '2.0',
          id,
          result: {
            tools: TOOLS.filter((t) => hasScope(auth, t.requiredScope)).map((t) => ({
              name: t.name,
              description: t.description,
              inputSchema: t.inputSchema,
              ...(t.outputSchema ? { outputSchema: t.outputSchema } : {}),
              ...(t.annotations ? { annotations: t.annotations } : {}),
              ...(t.securitySchemes ? { securitySchemes: t.securitySchemes } : {}),
              ...(t._meta ? { _meta: t._meta } : {}),
            })),
          },
        };

      case 'tools/call': {
        const params = (req.params || {}) as { name?: string; arguments?: Record<string, unknown> };
        if (!params.name) {
          return { jsonrpc: '2.0', id, error: { code: -32602, message: 'Missing tool name' } };
        }
        try {
          const data = await executeTool(env, auth, params.name, params.arguments || {});
          return {
            jsonrpc: '2.0',
            id,
            result: {
              content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
              structuredContent: data,
            },
          };
        } catch (toolErr) {
          if (toolErr instanceof InsufficientScopeError) {
            throw toolErr;
          }
          return {
            jsonrpc: '2.0',
            id,
            result: {
              isError: true,
              content: [{ type: 'text', text: toolErr instanceof Error ? toolErr.message : 'Tool error' }],
            },
          };
        }
      }

      case 'resources/list':
        return { jsonrpc: '2.0', id, result: { resources: RESOURCES } };

      case 'resources/read': {
        const uri = String((req.params as { uri?: string })?.uri || '');
        const content = await readResource(env, auth, uri);
        return { jsonrpc: '2.0', id, result: { contents: [content] } };
      }

      case 'prompts/list':
        return { jsonrpc: '2.0', id, result: { prompts: PROMPTS } };

      case 'prompts/get': {
        const params = (req.params || {}) as { name?: string; arguments?: Record<string, string> };
        const result = getPromptMessages(String(params.name || ''), params.arguments || {});
        return { jsonrpc: '2.0', id, result };
      }

      default:
        return {
          jsonrpc: '2.0',
          id,
          error: { code: -32601, message: `Method not found: ${req.method}` },
        };
    }
  } catch (err) {
    if (err instanceof InsufficientScopeError) {
      throw err;
    }
    return {
      jsonrpc: '2.0',
      id,
      error: {
        code: -32000,
        message: err instanceof Error ? err.message : 'Internal MCP server error',
      },
    };
  }
}

export function createMcpRouter(): Hono<{ Bindings: Env }> {
  const mcp = new Hono<{ Bindings: Env }>();

  const mcpCorsHeaders = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, Accept, Mcp-Session-Id, MCP-Protocol-Version',
    'Access-Control-Expose-Headers': 'WWW-Authenticate, Mcp-Session-Id, MCP-Protocol-Version',
  };

  const resolveMcpAuth = async (c: Context<{ Bindings: Env }>): Promise<AuthContext | null> => {
    const auth = await resolveAuth(c);
    if (!auth) return null;
    if (auth.authType === 'oauth' && auth.resource) {
      const origin = getOrigin(c.req.url, c.env);
      if (!isAllowedResource(auth.resource, origin)) {
        return null;
      }
    }
    return auth;
  };

  const unauthorizedResponse = (reqUrl: string, env: Env) => {
    const origin = getOrigin(reqUrl, env);
    return new Response(
      JSON.stringify({
        jsonrpc: '2.0',
        error: {
          code: -32001,
          message: 'Authentication required. Provide an OAuth 2.1 Bearer token or Personal API Token (jnl_...).',
        },
        id: null,
      }),
      {
        status: 401,
        headers: {
          ...mcpCorsHeaders,
          'Content-Type': 'application/json',
          'WWW-Authenticate': `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource", scope="read write analytics"`,
        },
      }
    );
  };

  const insufficientScopeResponse = (reqUrl: string, env: Env, err: InsufficientScopeError, id: string | number | null = null) => {
    const origin = getOrigin(reqUrl, env);
    const safeDesc = err.message.replace(/"/g, "'");
    return new Response(
      JSON.stringify({
        jsonrpc: '2.0',
        id,
        error: {
          code: -32003,
          message: err.message,
        },
      }),
      {
        status: 403,
        headers: {
          ...mcpCorsHeaders,
          'Content-Type': 'application/json',
          'WWW-Authenticate': `Bearer error="insufficient_scope", scope="${err.requiredScope}", resource_metadata="${origin}/.well-known/oauth-protected-resource", error_description="${safeDesc}"`,
        },
      }
    );
  };

  mcp.options('/', () => new Response(null, { status: 204, headers: mcpCorsHeaders }));

  // Streamable HTTP GET endpoint (returns 405 for SSE stream requests since server is stateless, or metadata for JSON)
  mcp.get('/', async (c) => {
    const auth = await resolveMcpAuth(c);
    if (!auth) return unauthorizedResponse(c.req.url, c.env);
    const accept = (c.req.header('Accept') || '').toLowerCase();
    if (accept.includes('text/event-stream') && !accept.includes('application/json')) {
      return c.body(null, 405, { ...mcpCorsHeaders, Allow: 'POST, DELETE, OPTIONS' });
    }
    return c.json(
      {
        name: 'journal-josh-software-mcp',
        protocolVersion: DEFAULT_PROTOCOL_VERSION,
        transport: 'streamable-http',
        tools: TOOLS.length,
        resources: RESOURCES.length,
        prompts: PROMPTS.length,
      },
      200,
      mcpCorsHeaders
    );
  });

  mcp.delete('/', async (c) => {
    const auth = await resolveMcpAuth(c);
    if (!auth) return unauthorizedResponse(c.req.url, c.env);
    return c.body(null, 204, mcpCorsHeaders);
  });

  // Primary Streamable HTTP JSON-RPC endpoint (supports single and batched requests)
  mcp.post('/', async (c) => {
    const auth = await resolveMcpAuth(c);
    if (!auth) return unauthorizedResponse(c.req.url, c.env);

    const payload = await c.req.json().catch(() => null);
    if (!payload) {
      return c.json(
        { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } },
        400,
        mcpCorsHeaders
      );
    }

    const reqProto = c.req.header('MCP-Protocol-Version');
    const responseProto = reqProto && SUPPORTED_PROTOCOL_VERSIONS.has(reqProto) ? reqProto : DEFAULT_PROTOCOL_VERSION;
    const responseHeaders = {
      ...mcpCorsHeaders,
      'MCP-Protocol-Version': responseProto,
    };

    try {
      if (Array.isArray(payload)) {
        const responses = (
          await Promise.all(payload.map((item) => handleJsonRpc(c.env, auth, item as JsonRpcRequest)))
        ).filter((r) => r !== null);
        if (responses.length === 0) return c.body(null, 202, responseHeaders);
        return c.json(responses, 200, responseHeaders);
      }

      const response = await handleJsonRpc(c.env, auth, payload as JsonRpcRequest);
      if (response === null) return c.body(null, 202, responseHeaders);
      return c.json(response, 200, responseHeaders);
    } catch (err) {
      if (err instanceof InsufficientScopeError) {
        const reqId = !Array.isArray(payload) && payload && typeof payload === 'object' ? (payload as JsonRpcRequest).id ?? null : null;
        return insufficientScopeResponse(c.req.url, c.env, err, reqId);
      }
      throw err;
    }
  });

  return mcp;
}
