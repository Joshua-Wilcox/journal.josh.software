import { describe, expect, it } from 'vitest';
import { createTestHarness } from './helpers/mockEnv';

describe('Moods & Activities Daylio KB behaviors', () => {
  it('supports custom moods, tier move, archive, delete-reassign-to-default, and replace/merge', async () => {
    const { req, reqJson, registerAndGetCookie } = createTestHarness();
    const { cookie } = await registerAndGetCookie('moods@example.com');

    const boot = await reqJson('/api/bootstrap', { headers: { Cookie: cookie } });
    const defaultTier4 = boot.moods.find((m: any) => m.tier === 4 && m.isDefault);
    const defaultTier5 = boot.moods.find((m: any) => m.tier === 5 && m.isDefault);

    // Create two custom moods under tier 4
    const { mood: custom1 } = await reqJson('/api/moods', {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ tier: 4, name: 'Grateful', emoji: '🙏' }),
    });

    const { mood: custom2 } = await reqJson('/api/moods', {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ tier: 4, name: 'Energized', emoji: '⚡' }),
    });

    // Log entries with both custom moods
    const { entry: e1 } = await reqJson('/api/entries', {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ moodId: custom1.id, entryDate: '2026-11-01', entryTime: '10:00' }),
    });

    const { entry: e2 } = await reqJson('/api/entries', {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ moodId: custom2.id, entryDate: '2026-11-02', entryTime: '11:00' }),
    });

    // Cannot delete default mood
    const delDef = await req(`/api/moods/${defaultTier4.id}`, { method: 'DELETE', headers: { Cookie: cookie } });
    expect(delDef.status).toBe(400);

    // Deleting custom1 reassigns e1 to defaultTier4 (Daylio KB behavior)
    const delCustom1 = await req(`/api/moods/${custom1.id}`, { method: 'DELETE', headers: { Cookie: cookie } });
    expect(delCustom1.status).toBe(200);
    expect(((await delCustom1.json()) as any).reassignedCount).toBe(1);

    const { entry: e1After } = await reqJson(`/api/entries/${e1.id}`, { headers: { Cookie: cookie } });
    expect(e1After.moodId).toBe(defaultTier4.id);

    // Replace custom2 with defaultTier5 and archive custom2
    const repRes = await req(`/api/moods/${custom2.id}/replace`, {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ targetMoodId: defaultTier5.id, afterAction: 'archive' }),
    });
    expect(repRes.status).toBe(200);
    expect(((await repRes.json()) as any).replacedCount).toBe(1);

    const { entry: e2After } = await reqJson(`/api/entries/${e2.id}`, { headers: { Cookie: cookie } });
    expect(e2After.moodId).toBe(defaultTier5.id);

    const { moods: moodsAfter } = await reqJson('/api/moods', { headers: { Cookie: cookie } });
    const archivedC2 = moodsAfter.find((m: any) => m.id === custom2.id);
    expect(archivedC2.archivedAt).toBeTruthy();
  });

  it('syncs linked goal title when renaming an activity and merges activities cleanly', async () => {
    const { req, reqJson, registerAndGetCookie } = createTestHarness();
    const { cookie } = await registerAndGetCookie('acts@example.com');
    const boot = await reqJson('/api/bootstrap', { headers: { Cookie: cookie } });

    const groupId = boot.activityGroups[0].id;
    const { activity: actA } = await reqJson('/api/activities', {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ groupId, name: 'Morning Run', icon: 'flame' }),
    });

    const { activity: actB } = await reqJson('/api/activities', {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ groupId, name: 'Trail Jog', icon: 'footprints' }),
    });

    // Create an activity-linked goal for actA
    const { goal } = await reqJson('/api/goals', {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind: 'activity', activityId: actA.id, repetitionType: 'weekly', targetPerPeriod: 3 }),
    });
    expect(goal.title).toBe('Morning Run');

    // Rename actA -> linked goal title updates automatically
    await req(`/api/activities/${actA.id}`, {
      method: 'PATCH',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: '5K Running' }),
    });
    const { goals: goalsAfter } = await reqJson('/api/goals', { headers: { Cookie: cookie } });
    expect(goalsAfter.find((g: any) => g.id === goal.id).title).toBe('5K Running');

    // Log entry with actB, merge actB into actA
    const { entry } = await reqJson('/api/entries', {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ moodId: boot.moods[0].id, activityIds: [actB.id] }),
    });

    const mergeRes = await req(`/api/activities/${actB.id}/merge`, {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ targetActivityId: actA.id }),
    });
    expect(mergeRes.status).toBe(200);

    const { entry: entryAfter } = await reqJson(`/api/entries/${entry.id}`, { headers: { Cookie: cookie } });
    expect(entryAfter.activityIds).toEqual([actA.id]);
  });
});
