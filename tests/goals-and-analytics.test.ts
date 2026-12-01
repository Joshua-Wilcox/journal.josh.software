import { describe, expect, it } from 'vitest';
import { dispatchDueReminders } from '@worker/services/reminders';
import { createTestHarness } from './helpers/mockEnv';

describe('Goals, historical backfill, streaks, analytics, correlations, Year in Pixels & Cron reminders', () => {
  it('auto-ticks activity-linked goals, backfills past history, and computes correlations & Year in Pixels', async () => {
    const { req, registerAndGetCookie } = createTestHarness();
    const { cookie } = await registerAndGetCookie('analytics@example.com');
    const boot = (await req('/api/bootstrap', { headers: { Cookie: cookie } }).then((r) => r.json())) as any;

    const rad = boot.moods.find((m: any) => m.tier === 5);
    const bad = boot.moods.find((m: any) => m.tier === 2);
    const exercise = boot.activities.find((a: any) => a.name === 'Exercise');
    const stressed = boot.activities.find((a: any) => a.name === 'Stressed');
    const goodSleep = boot.activities.find((a: any) => a.name === 'Good Sleep');

    // Log 4 days of entries (Exercise + Good Sleep => Rad; Stressed => Bad)
    const fixtures = [
      { date: '2026-11-20', moodId: rad.id, acts: [exercise.id, goodSleep.id] },
      { date: '2026-11-21', moodId: rad.id, acts: [exercise.id, goodSleep.id] },
      { date: '2026-11-22', moodId: rad.id, acts: [exercise.id] },
      { date: '2026-11-23', moodId: bad.id, acts: [stressed.id] },
    ];
    for (const f of fixtures) {
      await req('/api/entries', {
        method: 'POST',
        headers: { Cookie: cookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({ moodId: f.moodId, entryDate: f.date, entryTime: '18:00', activityIds: f.acts }),
      });
    }

    // Create activity-linked goal for Exercise with backdated startDate -> should prefill 3 completions!
    const goalRes = await req('/api/goals', {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        kind: 'activity',
        activityId: exercise.id,
        repetitionType: 'daily',
        startDate: '2026-11-20',
      }),
    });
    expect(goalRes.status).toBe(201);
    const { goal } = (await goalRes.json()) as any;
    expect(goal.stats.totalCompletions).toBe(3);
    expect(goal.stats.longestStreak).toBe(3);
    expect(goal.stats.level).toBe(2); // 3 completions unlocks Level 2

    // Adding a new entry with Exercise auto-ticks the goal on 2026-11-24
    await req('/api/entries', {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        moodId: rad.id,
        entryDate: '2026-11-24',
        entryTime: '19:00',
        activityIds: [exercise.id],
      }),
    });
    const goalsAfter = (await req('/api/goals', { headers: { Cookie: cookie } }).then((r) => r.json() as Promise<any>)).goals;
    const exGoal = goalsAfter.find((g: any) => g.id === goal.id);
    expect(exGoal.stats.totalCompletions).toBe(4);

    // Analytics Summary & Correlations
    const summaryRes = (
      await req('/api/analytics/summary?from=2026-11-01&to=2026-11-30', { headers: { Cookie: cookie } }).then(
        (r) => r.json() as Promise<any>
      )
    ).summary;
    expect(summaryRes.totalEntries).toBe(5);
    expect(summaryRes.longestStreak).toBe(5);

    const exCorr = summaryRes.activityCorrelations.find((c: any) => c.activityId === exercise.id);
    const stCorr = summaryRes.activityCorrelations.find((c: any) => c.activityId === stressed.id);
    expect(exCorr.moodDelta).toBeGreaterThan(2); // Rad (5) vs Bad (2)
    expect(stCorr.moodDelta).toBeLessThan(-2);
    expect(exCorr.coOccurring[0].name).toBe('Good Sleep');

    // Per-mood detail stats
    const moodStats = (
      await req(`/api/analytics/mood/${rad.id}`, { headers: { Cookie: cookie } }).then((r) => r.json() as Promise<any>)
    ).stats;
    expect(moodStats.count).toBe(4);
    expect(moodStats.topActivities[0].name).toBe('Exercise');

    // Year in Pixels
    const pixels = (
      await req('/api/analytics/year-in-pixels?year=2026', { headers: { Cookie: cookie } }).then(
        (r) => r.json() as Promise<any>
      )
    ).pixels;
    expect(pixels.days['2026-11-20'].primaryTier).toBe(5);
    expect(pixels.days['2026-11-23'].primaryTier).toBe(2);
    expect(pixels.tierCounts[5]).toBe(4);
    expect(pixels.tierCounts[2]).toBe(1);
  });

  it('dispatches due daily reminders once per day without duplicates via Cron handler', async () => {
    const { env, req, registerAndGetCookie } = createTestHarness();
    const { cookie } = await registerAndGetCookie('remind@example.com');

    await req('/api/settings', {
      method: 'PATCH',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ reminderEnabled: true, reminderTime: '20:00', timezone: 'UTC' }),
    });
    await req('/api/push/subscriptions', {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        endpoint: 'https://push.example.test/sub-1',
        keys: { p256dh: 'key1', auth: 'auth1' },
      }),
    });

    const at2005 = new Date('2026-12-01T20:05:00.000Z');
    const firstRun = await dispatchDueReminders(env, at2005);
    expect(firstRun.dispatched).toBe(1);

    // Second Cron tick 5 minutes later should NOT double-send
    const secondRun = await dispatchDueReminders(env, new Date('2026-12-01T20:10:00.000Z'));
    expect(secondRun.dispatched).toBe(0);
  });
});
