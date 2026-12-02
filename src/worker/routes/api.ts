import { Hono } from 'hono';
import { z } from 'zod';
import type { BootstrapPayload, MoodTier, ScopeName } from '@shared/types';
import type { Env } from '../env';
import {
  attachSessionCookie,
  clearSessionCookie,
  createApiToken,
  createWebAuthnChallenge,
  getUserProfile,
  hasScope,
  listApiTokens,
  listOAuthConnections,
  listPasskeys,
  loginUser,
  registerUser,
  resolveAuth,
  revokeOAuthConnection,
  savePasskeyCredential,
  setPinLock,
  verifyPinLock,
  type AuthContext,
} from '../auth';
import { getUserSettings, updateUserSettings } from '../services/settings';
import { createMood, deleteMood, listMoods, reorderMoods, replaceMood, updateMood } from '../services/moods';
import {
  createActivity,
  createActivityGroup,
  deleteActivity,
  deleteActivityGroup,
  listActivities,
  listActivityGroups,
  mergeActivity,
  updateActivity,
  updateActivityGroup,
} from '../services/activities';
import { createTemplate, deleteTemplate, listTemplates, updateTemplate } from '../services/templates';
import {
  addAttachment,
  createEntry,
  deleteAttachment,
  deleteEntry,
  getEntry,
  listEntries,
  listGalleryPhotos,
  updateEntry,
} from '../services/entries';
import { createGoal, deleteGoal, listGoalsWithStats, toggleGoalCompletion, updateGoal } from '../services/goals';
import { getAnalyticsSummary, getMoodDetailStats, getYearInPixels } from '../services/analytics';
import {
  clearAllUserData,
  deleteUserAccount,
  exportBackupSnapshot,
  exportEntriesCsv,
  importEntriesCsv,
  restoreBackupSnapshot,
} from '../services/portability';
import { deletePushSubscription, listPushSubscriptions, savePushSubscription } from '../services/reminders';

type ApiVars = { auth: AuthContext };

export function createApiRouter(): Hono<{ Bindings: Env; Variables: ApiVars }> {
  const api = new Hono<{ Bindings: Env; Variables: ApiVars }>();

  api.get('/health', (c) => c.json({ ok: true, service: 'journal.josh.software' }));

  // ---------- Public Auth Routes ----------
  api.post('/auth/register', async (c) => {
    const schema = z.object({
      email: z.string().email().max(200),
      password: z.string().min(8).max(128),
      displayName: z.string().min(1).max(80).optional(),
      timezone: z.string().max(64).optional(),
    });
    const parsed = schema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message || 'Invalid input' }, 400);

    try {
      const { user, sessionToken } = await registerUser(c.env.DB, {
        email: parsed.data.email,
        password: parsed.data.password,
        displayName: parsed.data.displayName || parsed.data.email.split('@')[0],
        timezone: parsed.data.timezone,
      });
      attachSessionCookie(c, sessionToken);
      return c.json({ user }, 201);
    } catch (err) {
      if (err instanceof Error && err.message === 'EMAIL_EXISTS') {
        return c.json({ error: 'An account with this email already exists.' }, 409);
      }
      throw err;
    }
  });

  api.post('/auth/login', async (c) => {
    const schema = z.object({
      email: z.string().email(),
      password: z.string().min(1),
      deviceName: z.string().max(120).optional(),
    });
    const parsed = schema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ error: 'Invalid credentials payload' }, 400);

    const result = await loginUser(c.env.DB, {
      email: parsed.data.email,
      password: parsed.data.password,
      deviceName: parsed.data.deviceName || c.req.header('User-Agent')?.slice(0, 80) || 'Web Browser',
    });
    if (!result) return c.json({ error: 'Invalid email or password.' }, 401);

    attachSessionCookie(c, result.sessionToken);
    return c.json({ user: result.user });
  });

  api.post('/auth/logout', async (c) => {
    const auth = await resolveAuth(c);
    if (auth?.sessionId) {
      await c.env.DB.prepare('DELETE FROM sessions WHERE id = ?').bind(auth.sessionId).run();
    }
    clearSessionCookie(c);
    return c.json({ ok: true });
  });

  // ---------- Protected Middleware ----------
  api.use('*', async (c, next) => {
    const auth = await resolveAuth(c);
    if (!auth) return c.json({ error: 'Unauthorized' }, 401);
    c.set('auth', auth);
    await next();
  });

  const requireScope = (auth: AuthContext, scope: ScopeName) => hasScope(auth, scope);

  api.get('/auth/me', async (c) => {
    const auth = c.get('auth');
    const user = await getUserProfile(c.env.DB, auth.userId);
    if (!user) return c.json({ error: 'User not found' }, 404);
    return c.json({ user });
  });

  api.get('/auth/sessions', async (c) => {
    const auth = c.get('auth');
    const { results } = await c.env.DB.prepare(
      'SELECT id, device_name, created_at, last_seen_at, expires_at FROM sessions WHERE user_id = ? ORDER BY last_seen_at DESC'
    )
      .bind(auth.userId)
      .all<{ id: string; device_name: string; created_at: string; last_seen_at: string; expires_at: string }>();
    return c.json({
      sessions: results.map((s) => ({
        id: s.id,
        deviceName: s.device_name,
        createdAt: s.created_at,
        lastSeenAt: s.last_seen_at,
        expiresAt: s.expires_at,
        isCurrent: s.id === auth.sessionId,
      })),
    });
  });

  api.delete('/auth/sessions/:id', async (c) => {
    const auth = c.get('auth');
    await c.env.DB.prepare('DELETE FROM sessions WHERE id = ? AND user_id = ?')
      .bind(c.req.param('id'), auth.userId)
      .run();
    return c.json({ ok: true });
  });

  // ---------- Bootstrap ----------
  api.get('/bootstrap', async (c) => {
    const auth = c.get('auth');
    if (!requireScope(auth, 'read')) return c.json({ error: 'Forbidden' }, 403);
    const [user, settings, moods, activityGroups, activities, templates, goals] = await Promise.all([
      getUserProfile(c.env.DB, auth.userId),
      getUserSettings(c.env.DB, auth.userId),
      listMoods(c.env.DB, auth.userId, true),
      listActivityGroups(c.env.DB, auth.userId, true),
      listActivities(c.env.DB, auth.userId, true),
      listTemplates(c.env.DB, auth.userId),
      listGoalsWithStats(c.env.DB, auth.userId, true),
    ]);
    if (!user) return c.json({ error: 'User not found' }, 404);
    const payload: BootstrapPayload = {
      user,
      settings,
      moods,
      activityGroups,
      activities,
      templates,
      goals,
      vapidPublicKey: c.env.VAPID_PUBLIC_KEY || null,
    };
    return c.json(payload);
  });

  // ---------- Security: PIN Lock & Passkeys ----------
  api.post('/security/pin', async (c) => {
    const auth = c.get('auth');
    const schema = z.object({
      pin: z.string().regex(/^\d{4,6}$/).nullable(),
      timeoutMinutes: z.number().int().min(0).max(120).optional(),
    });
    const parsed = schema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ error: 'PIN must be 4-6 digits or null to disable' }, 400);
    await setPinLock(c.env.DB, auth.userId, parsed.data.pin, parsed.data.timeoutMinutes ?? 5);
    const user = await getUserProfile(c.env.DB, auth.userId);
    return c.json({ user });
  });

  api.post('/security/pin/verify', async (c) => {
    const auth = c.get('auth');
    const schema = z.object({ pin: z.string().min(1) });
    const parsed = schema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ valid: false }, 400);
    const valid = await verifyPinLock(c.env.DB, auth.userId, parsed.data.pin);
    return c.json({ valid });
  });

  api.get('/security/passkeys', async (c) => {
    const auth = c.get('auth');
    const passkeys = await listPasskeys(c.env.DB, auth.userId);
    return c.json({ passkeys });
  });

  api.post('/security/passkeys/challenge', async (c) => {
    const auth = c.get('auth');
    const schema = z.object({ kind: z.enum(['register', 'unlock']).default('register') });
    const parsed = schema.safeParse(await c.req.json().catch(() => ({})));
    const challenge = await createWebAuthnChallenge(c.env.DB, auth.userId, parsed.success ? parsed.data.kind : 'register');
    const passkeys = await listPasskeys(c.env.DB, auth.userId);
    return c.json({ challenge, passkeys });
  });

  api.post('/security/passkeys/register', async (c) => {
    const auth = c.get('auth');
    const schema = z.object({
      credentialId: z.string().min(1),
      publicKeyB64: z.string().min(1),
      deviceName: z.string().max(100).optional(),
    });
    const parsed = schema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ error: 'Invalid passkey credential' }, 400);
    await savePasskeyCredential(c.env.DB, auth.userId, parsed.data);
    const passkeys = await listPasskeys(c.env.DB, auth.userId);
    return c.json({ passkeys }, 201);
  });

  api.delete('/security/passkeys/:id', async (c) => {
    const auth = c.get('auth');
    await c.env.DB.prepare('DELETE FROM passkeys WHERE id = ? AND user_id = ?')
      .bind(c.req.param('id'), auth.userId)
      .run();
    return c.json({ ok: true });
  });

  // ---------- Scoped API Tokens for Remote MCP ----------
  api.get('/tokens', async (c) => {
    const auth = c.get('auth');
    if (!requireScope(auth, 'admin')) return c.json({ error: 'Forbidden' }, 403);
    const tokens = await listApiTokens(c.env.DB, auth.userId);
    return c.json({ tokens });
  });

  api.post('/tokens', async (c) => {
    const auth = c.get('auth');
    if (!requireScope(auth, 'admin')) return c.json({ error: 'Forbidden' }, 403);
    const schema = z.object({
      name: z.string().min(1).max(80),
      scopes: z.array(z.enum(['read', 'write', 'analytics', 'admin'])).min(1),
      expiresInDays: z.number().int().min(1).max(3650).nullable().optional(),
    });
    const parsed = schema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ error: 'Invalid token parameters' }, 400);
    const created = await createApiToken(
      c.env.DB,
      auth.userId,
      parsed.data.name,
      parsed.data.scopes,
      parsed.data.expiresInDays
    );
    return c.json(created, 201);
  });

  api.delete('/tokens/:id', async (c) => {
    const auth = c.get('auth');
    if (!requireScope(auth, 'admin')) return c.json({ error: 'Forbidden' }, 403);
    await c.env.DB.prepare('DELETE FROM api_tokens WHERE id = ? AND user_id = ?')
      .bind(c.req.param('id'), auth.userId)
      .run();
    return c.json({ ok: true });
  });

  // ---------- Connected OAuth Apps ----------
  api.get('/oauth/connections', async (c) => {
    const auth = c.get('auth');
    if (!requireScope(auth, 'admin')) return c.json({ error: 'Forbidden' }, 403);
    const connections = await listOAuthConnections(c.env.DB, auth.userId);
    return c.json({ connections });
  });

  api.delete('/oauth/connections', async (c) => {
    const auth = c.get('auth');
    if (!requireScope(auth, 'admin')) return c.json({ error: 'Forbidden' }, 403);
    const body = await c.req.json().catch(() => ({}));
    const clientId = c.req.query('clientId') || (typeof body.clientId === 'string' ? body.clientId : '');
    if (!clientId) return c.json({ error: 'clientId is required' }, 400);
    await revokeOAuthConnection(c.env.DB, auth.userId, clientId);
    return c.json({ ok: true });
  });

  // ---------- Settings ----------
  api.get('/settings', async (c) => {
    const auth = c.get('auth');
    const settings = await getUserSettings(c.env.DB, auth.userId);
    return c.json({ settings });
  });

  api.patch('/settings', async (c) => {
    const auth = c.get('auth');
    if (!requireScope(auth, 'write')) return c.json({ error: 'Forbidden' }, 403);
    const schema = z.object({
      themeMode: z.enum(['system', 'light', 'dark']).optional(),
      colorPalette: z.enum(['default', 'pastel', 'ocean', 'warm', 'colorblind', 'high_contrast', 'custom']).optional(),
      customTierColors: z.record(z.string(), z.string()).optional(),
      emojiStyle: z.enum(['classic', 'expressive', 'minimal']).optional(),
      fontSize: z.enum(['sm', 'md', 'lg', 'xl']).optional(),
      highContrast: z.boolean().optional(),
      locale: z.enum(['en', 'es', 'fr', 'de', 'cs']).optional(),
      weekStart: z.union([z.literal(0), z.literal(1), z.literal(6)]).optional(),
      timeFormat: z.enum(['12h', '24h']).optional(),
      timezone: z.string().min(1).max(64).optional(),
      reminderEnabled: z.boolean().optional(),
      reminderTime: z.string().regex(/^\d{2}:\d{2}$/).optional(),
      reminderText: z.string().max(200).optional(),
    });
    const parsed = schema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message || 'Invalid settings' }, 400);
    const settings = await updateUserSettings(c.env.DB, auth.userId, parsed.data);
    return c.json({ settings });
  });

  // ---------- Moods ----------
  api.get('/moods', async (c) => {
    const auth = c.get('auth');
    const moods = await listMoods(c.env.DB, auth.userId, true);
    return c.json({ moods });
  });

  api.post('/moods', async (c) => {
    const auth = c.get('auth');
    if (!requireScope(auth, 'write')) return c.json({ error: 'Forbidden' }, 403);
    const schema = z.object({
      tier: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5)]),
      name: z.string().min(1).max(40),
      emoji: z.string().min(1).max(16),
      sortOrder: z.number().int().optional(),
    });
    const parsed = schema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ error: 'Invalid mood input' }, 400);
    const mood = await createMood(c.env.DB, auth.userId, parsed.data);
    return c.json({ mood }, 201);
  });

  api.post('/moods/reorder', async (c) => {
    const auth = c.get('auth');
    if (!requireScope(auth, 'write')) return c.json({ error: 'Forbidden' }, 403);
    const schema = z.object({
      items: z.array(
        z.object({
          id: z.string(),
          tier: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5)]).optional(),
          sortOrder: z.number().int(),
        })
      ),
    });
    const parsed = schema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ error: 'Invalid reorder payload' }, 400);
    await reorderMoods(c.env.DB, auth.userId, parsed.data.items);
    const moods = await listMoods(c.env.DB, auth.userId, true);
    return c.json({ moods });
  });

  api.patch('/moods/:id', async (c) => {
    const auth = c.get('auth');
    if (!requireScope(auth, 'write')) return c.json({ error: 'Forbidden' }, 403);
    const schema = z.object({
      name: z.string().min(1).max(40).optional(),
      emoji: z.string().min(1).max(16).optional(),
      tier: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5)]).optional(),
      sortOrder: z.number().int().optional(),
      archived: z.boolean().optional(),
    });
    const parsed = schema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ error: 'Invalid mood update' }, 400);
    const mood = await updateMood(c.env.DB, auth.userId, c.req.param('id'), parsed.data);
    if (!mood) return c.json({ error: 'Mood not found' }, 404);
    return c.json({ mood });
  });

  api.delete('/moods/:id', async (c) => {
    const auth = c.get('auth');
    if (!requireScope(auth, 'write')) return c.json({ error: 'Forbidden' }, 403);
    try {
      const result = await deleteMood(c.env.DB, auth.userId, c.req.param('id'));
      return c.json(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to delete mood';
      return c.json({ error: msg }, msg === 'MOOD_NOT_FOUND' ? 404 : 400);
    }
  });

  api.post('/moods/:id/replace', async (c) => {
    const auth = c.get('auth');
    if (!requireScope(auth, 'write')) return c.json({ error: 'Forbidden' }, 403);
    const schema = z.object({
      targetMoodId: z.string().min(1),
      afterAction: z.enum(['keep', 'archive', 'delete']).default('keep'),
    });
    const parsed = schema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ error: 'Invalid replace payload' }, 400);
    try {
      const result = await replaceMood(
        c.env.DB,
        auth.userId,
        c.req.param('id'),
        parsed.data.targetMoodId,
        parsed.data.afterAction
      );
      return c.json(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Replace failed';
      return c.json({ error: msg }, 400);
    }
  });

  // ---------- Activity Groups & Activities ----------
  api.get('/activity-groups', async (c) => {
    const auth = c.get('auth');
    const groups = await listActivityGroups(c.env.DB, auth.userId, true);
    return c.json({ activityGroups: groups });
  });

  api.post('/activity-groups', async (c) => {
    const auth = c.get('auth');
    if (!requireScope(auth, 'write')) return c.json({ error: 'Forbidden' }, 403);
    const schema = z.object({ name: z.string().min(1).max(60), sortOrder: z.number().int().optional() });
    const parsed = schema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ error: 'Invalid group' }, 400);
    const group = await createActivityGroup(c.env.DB, auth.userId, parsed.data);
    return c.json({ group }, 201);
  });

  api.patch('/activity-groups/:id', async (c) => {
    const auth = c.get('auth');
    if (!requireScope(auth, 'write')) return c.json({ error: 'Forbidden' }, 403);
    const schema = z.object({
      name: z.string().min(1).max(60).optional(),
      sortOrder: z.number().int().optional(),
      isCollapsed: z.boolean().optional(),
      archived: z.boolean().optional(),
    });
    const parsed = schema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ error: 'Invalid group update' }, 400);
    const group = await updateActivityGroup(c.env.DB, auth.userId, c.req.param('id'), parsed.data);
    if (!group) return c.json({ error: 'Group not found' }, 404);
    return c.json({ group });
  });

  api.delete('/activity-groups/:id', async (c) => {
    const auth = c.get('auth');
    if (!requireScope(auth, 'write')) return c.json({ error: 'Forbidden' }, 403);
    const ok = await deleteActivityGroup(c.env.DB, auth.userId, c.req.param('id'));
    if (!ok) return c.json({ error: 'Group not found' }, 404);
    return c.json({ ok: true });
  });

  api.get('/activities', async (c) => {
    const auth = c.get('auth');
    const activities = await listActivities(c.env.DB, auth.userId, true);
    return c.json({ activities });
  });

  api.post('/activities', async (c) => {
    const auth = c.get('auth');
    if (!requireScope(auth, 'write')) return c.json({ error: 'Forbidden' }, 403);
    const schema = z.object({
      groupId: z.string().min(1),
      name: z.string().min(1).max(60),
      icon: z.string().min(1).max(40).optional(),
      sortOrder: z.number().int().optional(),
    });
    const parsed = schema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ error: 'Invalid activity' }, 400);
    try {
      const activity = await createActivity(c.env.DB, auth.userId, parsed.data);
      return c.json({ activity }, 201);
    } catch (err) {
      return c.json({ error: err instanceof Error ? err.message : 'Failed' }, 400);
    }
  });

  api.patch('/activities/:id', async (c) => {
    const auth = c.get('auth');
    if (!requireScope(auth, 'write')) return c.json({ error: 'Forbidden' }, 403);
    const schema = z.object({
      groupId: z.string().min(1).optional(),
      name: z.string().min(1).max(60).optional(),
      icon: z.string().min(1).max(40).optional(),
      sortOrder: z.number().int().optional(),
      archived: z.boolean().optional(),
    });
    const parsed = schema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ error: 'Invalid activity update' }, 400);
    const activity = await updateActivity(c.env.DB, auth.userId, c.req.param('id'), parsed.data);
    if (!activity) return c.json({ error: 'Activity not found' }, 404);
    return c.json({ activity });
  });

  api.delete('/activities/:id', async (c) => {
    const auth = c.get('auth');
    if (!requireScope(auth, 'write')) return c.json({ error: 'Forbidden' }, 403);
    const ok = await deleteActivity(c.env.DB, auth.userId, c.req.param('id'));
    if (!ok) return c.json({ error: 'Activity not found' }, 404);
    return c.json({ ok: true });
  });

  api.post('/activities/:id/merge', async (c) => {
    const auth = c.get('auth');
    if (!requireScope(auth, 'write')) return c.json({ error: 'Forbidden' }, 403);
    const schema = z.object({ targetActivityId: z.string().min(1) });
    const parsed = schema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ error: 'Invalid target activity' }, 400);
    try {
      const res = await mergeActivity(c.env.DB, auth.userId, c.req.param('id'), parsed.data.targetActivityId);
      return c.json(res);
    } catch (err) {
      return c.json({ error: err instanceof Error ? err.message : 'Merge failed' }, 400);
    }
  });

  // ---------- Note Templates ----------
  api.get('/templates', async (c) => {
    const auth = c.get('auth');
    const templates = await listTemplates(c.env.DB, auth.userId);
    return c.json({ templates });
  });

  api.post('/templates', async (c) => {
    const auth = c.get('auth');
    if (!requireScope(auth, 'write')) return c.json({ error: 'Forbidden' }, 403);
    const schema = z.object({
      name: z.string().min(1).max(80),
      icon: z.string().max(40).optional(),
      bodyMarkdown: z.string().max(10000),
    });
    const parsed = schema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ error: 'Invalid template' }, 400);
    const template = await createTemplate(c.env.DB, auth.userId, parsed.data);
    return c.json({ template }, 201);
  });

  api.patch('/templates/:id', async (c) => {
    const auth = c.get('auth');
    if (!requireScope(auth, 'write')) return c.json({ error: 'Forbidden' }, 403);
    const schema = z.object({
      name: z.string().min(1).max(80).optional(),
      icon: z.string().max(40).optional(),
      bodyMarkdown: z.string().max(10000).optional(),
      sortOrder: z.number().int().optional(),
    });
    const parsed = schema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ error: 'Invalid template update' }, 400);
    const template = await updateTemplate(c.env.DB, auth.userId, c.req.param('id'), parsed.data);
    if (!template) return c.json({ error: 'Template not found' }, 404);
    return c.json({ template });
  });

  api.delete('/templates/:id', async (c) => {
    const auth = c.get('auth');
    if (!requireScope(auth, 'write')) return c.json({ error: 'Forbidden' }, 403);
    const ok = await deleteTemplate(c.env.DB, auth.userId, c.req.param('id'));
    if (!ok) return c.json({ error: 'Template not found' }, 404);
    return c.json({ ok: true });
  });

  // ---------- Entries & Attachments ----------
  api.get('/entries', async (c) => {
    const auth = c.get('auth');
    if (!requireScope(auth, 'read')) return c.json({ error: 'Forbidden' }, 403);
    const activityParam = c.req.query('activityIds');
    const moodTierRaw = c.req.query('moodTier');
    const moodTier = moodTierRaw ? (Number(moodTierRaw) as MoodTier) : undefined;
    const result = await listEntries(c.env.DB, auth.userId, {
      from: c.req.query('from') || undefined,
      to: c.req.query('to') || undefined,
      moodId: c.req.query('moodId') || undefined,
      moodTier: moodTier && moodTier >= 1 && moodTier <= 5 ? moodTier : undefined,
      activityIds: activityParam ? activityParam.split(',').filter(Boolean) : undefined,
      query: c.req.query('q') || undefined,
      hasPhotos: c.req.query('hasPhotos') === 'true',
      hasAudio: c.req.query('hasAudio') === 'true',
      hasNotes: c.req.query('hasNotes') === 'true',
      limit: c.req.query('limit') ? Number(c.req.query('limit')) : 100,
      offset: c.req.query('offset') ? Number(c.req.query('offset')) : 0,
    });
    return c.json(result);
  });

  api.get('/entries/:id', async (c) => {
    const auth = c.get('auth');
    if (!requireScope(auth, 'read')) return c.json({ error: 'Forbidden' }, 403);
    const entry = await getEntry(c.env.DB, auth.userId, c.req.param('id'));
    if (!entry) return c.json({ error: 'Entry not found' }, 404);
    return c.json({ entry });
  });

  api.post('/entries', async (c) => {
    const auth = c.get('auth');
    if (!requireScope(auth, 'write')) return c.json({ error: 'Forbidden' }, 403);
    const schema = z.object({
      moodId: z.string().min(1),
      entryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      entryTime: z.string().regex(/^\d{2}:\d{2}$/).optional(),
      occurredAt: z.string().optional(),
      noteTitle: z.string().max(200).optional(),
      noteMarkdown: z.string().max(50000).optional(),
      templateId: z.string().nullable().optional(),
      activityIds: z.array(z.string()).max(100).optional(),
      clientId: z.string().max(100).nullable().optional(),
    });
    const parsed = schema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message || 'Invalid entry' }, 400);
    try {
      const entry = await createEntry(c.env.DB, auth.userId, parsed.data);
      return c.json({ entry }, 201);
    } catch (err) {
      return c.json({ error: err instanceof Error ? err.message : 'Failed to create entry' }, 400);
    }
  });

  api.patch('/entries/:id', async (c) => {
    const auth = c.get('auth');
    if (!requireScope(auth, 'write')) return c.json({ error: 'Forbidden' }, 403);
    const schema = z.object({
      moodId: z.string().min(1).optional(),
      entryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      entryTime: z.string().regex(/^\d{2}:\d{2}$/).optional(),
      occurredAt: z.string().optional(),
      noteTitle: z.string().max(200).optional(),
      noteMarkdown: z.string().max(50000).optional(),
      templateId: z.string().nullable().optional(),
      activityIds: z.array(z.string()).max(100).optional(),
    });
    const parsed = schema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ error: 'Invalid entry update' }, 400);
    try {
      const entry = await updateEntry(c.env.DB, auth.userId, c.req.param('id'), parsed.data);
      if (!entry) return c.json({ error: 'Entry not found' }, 404);
      return c.json({ entry });
    } catch (err) {
      return c.json({ error: err instanceof Error ? err.message : 'Update failed' }, 400);
    }
  });

  api.delete('/entries/:id', async (c) => {
    const auth = c.get('auth');
    if (!requireScope(auth, 'write')) return c.json({ error: 'Forbidden' }, 403);
    const ok = await deleteEntry(c.env.DB, c.env.MEDIA, auth.userId, c.req.param('id'));
    if (!ok) return c.json({ error: 'Entry not found' }, 404);
    return c.json({ ok: true });
  });

  api.post('/entries/:id/attachments', async (c) => {
    const auth = c.get('auth');
    if (!requireScope(auth, 'write')) return c.json({ error: 'Forbidden' }, 403);
    const formData = await c.req.formData().catch(() => null);
    if (!formData) return c.json({ error: 'Expected multipart/form-data' }, 400);

    const file = formData.get('file');
    if (!file || !(file instanceof File)) return c.json({ error: 'Missing file' }, 400);
    if (file.size > 15 * 1024 * 1024) return c.json({ error: 'File exceeds 15MB limit' }, 413);

    const kindRaw = String(formData.get('kind') || (file.type.startsWith('audio/') ? 'audio' : 'photo'));
    const kind = kindRaw === 'audio' ? 'audio' : 'photo';
    const durationRaw = formData.get('durationSeconds');
    const transcriptRaw = formData.get('transcript');

    try {
      const attachment = await addAttachment(c.env.DB, c.env.MEDIA, c.env.AI, auth.userId, c.req.param('id'), {
        kind,
        filename: file.name || `${kind}.${kind === 'photo' ? 'jpg' : 'webm'}`,
        mimeType: file.type || (kind === 'photo' ? 'image/jpeg' : 'audio/webm'),
        bytes: await file.arrayBuffer(),
        durationSeconds: durationRaw ? Number(durationRaw) : null,
        transcript: transcriptRaw ? String(transcriptRaw) : undefined,
      });
      return c.json({ attachment }, 201);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Upload failed';
      return c.json({ error: msg }, msg === 'ENTRY_NOT_FOUND' ? 404 : 400);
    }
  });

  api.delete('/attachments/:id', async (c) => {
    const auth = c.get('auth');
    if (!requireScope(auth, 'write')) return c.json({ error: 'Forbidden' }, 403);
    const ok = await deleteAttachment(c.env.DB, c.env.MEDIA, auth.userId, c.req.param('id'));
    if (!ok) return c.json({ error: 'Attachment not found' }, 404);
    return c.json({ ok: true });
  });

  api.get('/gallery', async (c) => {
    const auth = c.get('auth');
    if (!requireScope(auth, 'read')) return c.json({ error: 'Forbidden' }, 403);
    const photos = await listGalleryPhotos(
      c.env.DB,
      auth.userId,
      Number(c.req.query('limit') || 120),
      Number(c.req.query('offset') || 0)
    );
    return c.json({ photos });
  });

  api.get('/media/:key{.+}', async (c) => {
    const auth = c.get('auth');
    if (!requireScope(auth, 'read')) return c.json({ error: 'Forbidden' }, 403);
    const key = decodeURIComponent(c.req.param('key'));
    // Enforce tenant isolation: keys are strictly prefixed with `${userId}/`
    if (!key.startsWith(`${auth.userId}/`)) {
      return c.json({ error: 'Forbidden' }, 403);
    }
    const obj = await c.env.MEDIA.get(key);
    if (!obj) return c.json({ error: 'Media not found' }, 404);
    const headers = new Headers();
    headers.set('Content-Type', obj.httpMetadata?.contentType || 'application/octet-stream');
    headers.set('Cache-Control', 'private, max-age=31536000, immutable');
    return new Response(obj.body, { headers });
  });

  // ---------- Goals ----------
  api.get('/goals', async (c) => {
    const auth = c.get('auth');
    if (!requireScope(auth, 'read')) return c.json({ error: 'Forbidden' }, 403);
    const goals = await listGoalsWithStats(c.env.DB, auth.userId, true);
    return c.json({ goals });
  });

  api.post('/goals', async (c) => {
    const auth = c.get('auth');
    if (!requireScope(auth, 'write')) return c.json({ error: 'Forbidden' }, 403);
    const schema = z.object({
      title: z.string().max(80).optional(),
      icon: z.string().max(40).optional(),
      color: z.string().max(20).optional(),
      kind: z.enum(['challenge', 'activity']),
      activityId: z.string().nullable().optional(),
      repetitionType: z.enum(['daily', 'weekly', 'monthly']),
      targetPerPeriod: z.number().int().min(1).max(31).optional(),
      daysOfWeek: z.array(z.number().int().min(0).max(6)).optional(),
      startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      reminderEnabled: z.boolean().optional(),
      reminderTime: z.string().regex(/^\d{2}:\d{2}$/).optional(),
      reminderText: z.string().max(200).optional(),
    });
    const parsed = schema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ error: 'Invalid goal payload' }, 400);
    try {
      const goal = await createGoal(c.env.DB, auth.userId, parsed.data);
      return c.json({ goal }, 201);
    } catch (err) {
      return c.json({ error: err instanceof Error ? err.message : 'Failed to create goal' }, 400);
    }
  });

  api.patch('/goals/:id', async (c) => {
    const auth = c.get('auth');
    if (!requireScope(auth, 'write')) return c.json({ error: 'Forbidden' }, 403);
    const schema = z.object({
      title: z.string().min(1).max(80).optional(),
      icon: z.string().max(40).optional(),
      color: z.string().max(20).optional(),
      repetitionType: z.enum(['daily', 'weekly', 'monthly']).optional(),
      targetPerPeriod: z.number().int().min(1).max(31).optional(),
      daysOfWeek: z.array(z.number().int().min(0).max(6)).optional(),
      startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      reminderEnabled: z.boolean().optional(),
      reminderTime: z.string().regex(/^\d{2}:\d{2}$/).optional(),
      reminderText: z.string().max(200).optional(),
      archived: z.boolean().optional(),
    });
    const parsed = schema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ error: 'Invalid goal update' }, 400);
    const goal = await updateGoal(c.env.DB, auth.userId, c.req.param('id'), parsed.data);
    if (!goal) return c.json({ error: 'Goal not found' }, 404);
    return c.json({ goal });
  });

  api.delete('/goals/:id', async (c) => {
    const auth = c.get('auth');
    if (!requireScope(auth, 'write')) return c.json({ error: 'Forbidden' }, 403);
    const ok = await deleteGoal(c.env.DB, auth.userId, c.req.param('id'));
    if (!ok) return c.json({ error: 'Goal not found' }, 404);
    return c.json({ ok: true });
  });

  api.post('/goals/:id/toggle', async (c) => {
    const auth = c.get('auth');
    if (!requireScope(auth, 'write')) return c.json({ error: 'Forbidden' }, 403);
    const schema = z.object({
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      completed: z.boolean().optional(),
    });
    const parsed = schema.safeParse(await c.req.json().catch(() => ({})));
    const dateIso = parsed.success && parsed.data.date ? parsed.data.date : new Date().toISOString().slice(0, 10);
    try {
      const result = await toggleGoalCompletion(
        c.env.DB,
        auth.userId,
        c.req.param('id'),
        dateIso,
        parsed.success ? parsed.data.completed : undefined
      );
      return c.json(result);
    } catch (err) {
      return c.json({ error: err instanceof Error ? err.message : 'Toggle failed' }, 404);
    }
  });

  // ---------- Analytics ----------
  api.get('/analytics/summary', async (c) => {
    const auth = c.get('auth');
    if (!requireScope(auth, 'analytics')) return c.json({ error: 'Forbidden' }, 403);
    const summary = await getAnalyticsSummary(c.env.DB, auth.userId, {
      from: c.req.query('from') || undefined,
      to: c.req.query('to') || undefined,
    });
    return c.json({ summary });
  });

  api.get('/analytics/mood/:id', async (c) => {
    const auth = c.get('auth');
    if (!requireScope(auth, 'analytics')) return c.json({ error: 'Forbidden' }, 403);
    const stats = await getMoodDetailStats(c.env.DB, auth.userId, c.req.param('id'), {
      from: c.req.query('from') || undefined,
      to: c.req.query('to') || undefined,
    });
    if (!stats) return c.json({ error: 'Mood not found' }, 404);
    return c.json({ stats });
  });

  api.get('/analytics/year-in-pixels', async (c) => {
    const auth = c.get('auth');
    if (!requireScope(auth, 'analytics')) return c.json({ error: 'Forbidden' }, 403);
    const year = Number(c.req.query('year') || new Date().getUTCFullYear());
    const pixels = await getYearInPixels(c.env.DB, auth.userId, year);
    return c.json({ pixels });
  });

  // ---------- Export, Import, Backup, Clear Data & Delete Account ----------
  api.get('/export/csv', async (c) => {
    const auth = c.get('auth');
    if (!requireScope(auth, 'read')) return c.json({ error: 'Forbidden' }, 403);
    const csv = await exportEntriesCsv(c.env.DB, auth.userId, {
      from: c.req.query('from') || undefined,
      to: c.req.query('to') || undefined,
    });
    return new Response(csv, {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="journal-export-${new Date().toISOString().slice(0, 10)}.csv"`,
      },
    });
  });

  api.post('/import/csv', async (c) => {
    const auth = c.get('auth');
    if (!requireScope(auth, 'write')) return c.json({ error: 'Forbidden' }, 403);
    const body = await c.req.json().catch(() => ({}));
    const csvText = typeof body.csv === 'string' ? body.csv : '';
    if (!csvText.trim()) return c.json({ error: 'CSV content is required' }, 400);
    const summary = await importEntriesCsv(c.env.DB, auth.userId, csvText);
    return c.json(summary);
  });

  api.get('/backup', async (c) => {
    const auth = c.get('auth');
    if (!requireScope(auth, 'read')) return c.json({ error: 'Forbidden' }, 403);
    const snapshot = await exportBackupSnapshot(c.env.DB, auth.userId);
    return new Response(JSON.stringify(snapshot, null, 2), {
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': `attachment; filename="journal-backup-${new Date().toISOString().slice(0, 10)}.json"`,
      },
    });
  });

  api.post('/backup/restore', async (c) => {
    const auth = c.get('auth');
    if (!requireScope(auth, 'admin')) return c.json({ error: 'Forbidden' }, 403);
    const snapshot = await c.req.json().catch(() => null);
    if (!snapshot || snapshot.version !== 1) {
      return c.json({ error: 'Invalid backup JSON file (expected version 1)' }, 400);
    }
    const result = await restoreBackupSnapshot(c.env.DB, c.env.MEDIA, auth.userId, snapshot);
    return c.json(result);
  });

  api.post('/account/clear-data', async (c) => {
    const auth = c.get('auth');
    if (!requireScope(auth, 'admin')) return c.json({ error: 'Forbidden' }, 403);
    await clearAllUserData(c.env.DB, c.env.MEDIA, auth.userId);
    return c.json({ ok: true });
  });

  api.delete('/account', async (c) => {
    const auth = c.get('auth');
    if (!requireScope(auth, 'admin')) return c.json({ error: 'Forbidden' }, 403);
    await deleteUserAccount(c.env.DB, c.env.MEDIA, auth.userId);
    clearSessionCookie(c);
    return c.json({ ok: true });
  });

  // ---------- Web Push Subscriptions ----------
  api.get('/push/subscriptions', async (c) => {
    const auth = c.get('auth');
    const subscriptions = await listPushSubscriptions(c.env.DB, auth.userId);
    return c.json({ subscriptions, vapidPublicKey: c.env.VAPID_PUBLIC_KEY || null });
  });

  api.post('/push/subscriptions', async (c) => {
    const auth = c.get('auth');
    const schema = z.object({
      endpoint: z.string().url(),
      keys: z.object({ p256dh: z.string().min(1), auth: z.string().min(1) }),
    });
    const parsed = schema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ error: 'Invalid push subscription' }, 400);
    await savePushSubscription(c.env.DB, auth.userId, {
      endpoint: parsed.data.endpoint,
      p256dh: parsed.data.keys.p256dh,
      auth: parsed.data.keys.auth,
      userAgent: c.req.header('User-Agent') || '',
    });
    return c.json({ ok: true }, 201);
  });

  api.delete('/push/subscriptions', async (c) => {
    const auth = c.get('auth');
    const body = await c.req.json().catch(() => ({}));
    if (typeof body.endpoint !== 'string') return c.json({ error: 'endpoint required' }, 400);
    await deletePushSubscription(c.env.DB, auth.userId, body.endpoint);
    return c.json({ ok: true });
  });

  return api;
}
