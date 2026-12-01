import type {
  Achievement,
  ActivityCorrelation,
  AnalyticsSummary,
  DailyMoodPoint,
  MoodCountStat,
  MoodTier,
  YearInPixelsData,
} from '@shared/types';

function addDaysIso(isoDate: string, delta: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + delta)).toISOString().slice(0, 10);
}

function dayOfWeekUtc(isoDate: string): number {
  const [y, m, d] = isoDate.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

function computeDateStreaks(sortedUniqueDates: string[], todayIso: string): { current: number; longest: number } {
  if (sortedUniqueDates.length === 0) return { current: 0, longest: 0 };
  let longest = 1;
  let run = 1;
  for (let i = 1; i < sortedUniqueDates.length; i++) {
    if (addDaysIso(sortedUniqueDates[i - 1], 1) === sortedUniqueDates[i]) {
      run++;
      if (run > longest) longest = run;
    } else {
      run = 1;
    }
  }

  const last = sortedUniqueDates[sortedUniqueDates.length - 1];
  const yesterday = addDaysIso(todayIso, -1);
  if (last !== todayIso && last !== yesterday) {
    return { current: 0, longest };
  }

  let current = 1;
  for (let i = sortedUniqueDates.length - 2; i >= 0; i--) {
    if (addDaysIso(sortedUniqueDates[i], 1) === sortedUniqueDates[i + 1]) {
      current++;
    } else {
      break;
    }
  }
  return { current, longest };
}

export async function getAnalyticsSummary(
  db: D1Database,
  userId: string,
  options: { from?: string; to?: string; todayIso?: string } = {}
): Promise<AnalyticsSummary> {
  const todayIso = options.todayIso || new Date().toISOString().slice(0, 10);
  const where = ['e.user_id = ?'];
  const params: unknown[] = [userId];
  if (options.from) {
    where.push('e.entry_date >= ?');
    params.push(options.from);
  }
  if (options.to) {
    where.push('e.entry_date <= ?');
    params.push(options.to);
  }

  const [entriesRes, moodsRes, activitiesRes, eaRes, goalCompCountRow, photoCountRow] = await Promise.all([
    db
      .prepare(
        `SELECT e.id, e.mood_id, e.entry_date, e.entry_time, m.tier
         FROM entries e
         JOIN moods m ON m.id = e.mood_id
         WHERE ${where.join(' AND ')}
         ORDER BY e.entry_date ASC, e.entry_time ASC`
      )
      .bind(...params)
      .all<{ id: string; mood_id: string; entry_date: string; entry_time: string; tier: MoodTier }>(),
    db
      .prepare('SELECT id, tier, name, emoji FROM moods WHERE user_id = ?')
      .bind(userId)
      .all<{ id: string; tier: MoodTier; name: string; emoji: string }>(),
    db
      .prepare('SELECT id, name, icon, group_id FROM activities WHERE user_id = ?')
      .bind(userId)
      .all<{ id: string; name: string; icon: string; group_id: string }>(),
    db
      .prepare(
        `SELECT ea.entry_id, ea.activity_id
         FROM entry_activities ea
         JOIN entries e ON e.id = ea.entry_id
         WHERE ${where.join(' AND ')}`
      )
      .bind(...params)
      .all<{ entry_id: string; activity_id: string }>(),
    db
      .prepare('SELECT COUNT(*) AS cnt FROM goal_completions WHERE user_id = ?')
      .bind(userId)
      .first<{ cnt: number }>(),
    db
      .prepare(`SELECT COUNT(*) AS cnt FROM attachments WHERE user_id = ? AND kind = 'photo'`)
      .bind(userId)
      .first<{ cnt: number }>(),
  ]);

  const entries = entriesRes.results;
  const totalEntries = entries.length;
  const moodMap = new Map(moodsRes.results.map((m) => [m.id, m]));
  const actMap = new Map(activitiesRes.results.map((a) => [a.id, a]));

  const tierCounts: Record<MoodTier, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  const moodCountsMap = new Map<string, number>();
  const byDate = new Map<string, { tiers: number[]; lastMoodId: string; lastTier: MoodTier }>();
  const byDow = new Map<number, { sum: number; count: number }>();

  let tierSum = 0;
  for (const e of entries) {
    tierSum += e.tier;
    tierCounts[e.tier] = (tierCounts[e.tier] ?? 0) + 1;
    moodCountsMap.set(e.mood_id, (moodCountsMap.get(e.mood_id) ?? 0) + 1);

    const dayRec = byDate.get(e.entry_date) ?? { tiers: [], lastMoodId: e.mood_id, lastTier: e.tier };
    dayRec.tiers.push(e.tier);
    dayRec.lastMoodId = e.mood_id;
    dayRec.lastTier = e.tier;
    byDate.set(e.entry_date, dayRec);

    const dow = dayOfWeekUtc(e.entry_date);
    const dowRec = byDow.get(dow) ?? { sum: 0, count: 0 };
    dowRec.sum += e.tier;
    dowRec.count++;
    byDow.set(dow, dowRec);
  }

  const sortedDates = Array.from(byDate.keys()).sort();
  const { current: currentStreak, longest: longestStreak } = computeDateStreaks(sortedDates, todayIso);

  const moodCounts: MoodCountStat[] = Array.from(moodCountsMap.entries())
    .map(([moodId, count]) => {
      const m = moodMap.get(moodId);
      return {
        moodId,
        tier: m?.tier ?? (3 as MoodTier),
        name: m?.name ?? 'Unknown',
        emoji: m?.emoji ?? '😐',
        count,
        percentage: totalEntries ? Math.round((count / totalEntries) * 1000) / 10 : 0,
      };
    })
    .sort((a, b) => b.tier - a.tier || b.count - a.count);

  const dailyTrend: DailyMoodPoint[] = sortedDates.map((date) => {
    const rec = byDate.get(date)!;
    const avgTier = Math.round((rec.tiers.reduce((s, v) => s + v, 0) / rec.tiers.length) * 100) / 100;
    return {
      date,
      avgTier,
      entryCount: rec.tiers.length,
      primaryMoodId: rec.lastMoodId,
      primaryTier: Math.round(avgTier) as MoodTier,
    };
  });

  const dayOfWeekAvg = [0, 1, 2, 3, 4, 5, 6].map((day) => {
    const rec = byDow.get(day);
    return {
      day,
      avgTier: rec && rec.count > 0 ? Math.round((rec.sum / rec.count) * 100) / 100 : 0,
      count: rec?.count ?? 0,
    };
  });

  // Activity-to-Mood Correlations + Co-occurrence
  const entryActivitiesMap = new Map<string, string[]>();
  for (const row of eaRes.results) {
    const arr = entryActivitiesMap.get(row.entry_id) ?? [];
    arr.push(row.activity_id);
    entryActivitiesMap.set(row.entry_id, arr);
  }

  const actStats = new Map<
    string,
    {
      sumTier: number;
      count: number;
      dist: Record<MoodTier, number>;
      dates: Set<string>;
      coMap: Map<string, number>;
    }
  >();

  for (const e of entries) {
    const acts = entryActivitiesMap.get(e.id) ?? [];
    for (const actId of acts) {
      let rec = actStats.get(actId);
      if (!rec) {
        rec = {
          sumTier: 0,
          count: 0,
          dist: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 },
          dates: new Set(),
          coMap: new Map(),
        };
        actStats.set(actId, rec);
      }
      rec.sumTier += e.tier;
      rec.count++;
      rec.dist[e.tier]++;
      rec.dates.add(e.entry_date);
      for (const otherId of acts) {
        if (otherId !== actId) {
          rec.coMap.set(otherId, (rec.coMap.get(otherId) ?? 0) + 1);
        }
      }
    }
  }

  const activityCorrelations: ActivityCorrelation[] = Array.from(actStats.entries())
    .map(([activityId, rec]) => {
      const meta = actMap.get(activityId);
      const avgWith = rec.sumTier / rec.count;
      const withoutCount = totalEntries - rec.count;
      const avgWithout = withoutCount > 0 ? (tierSum - rec.sumTier) / withoutCount : avgWith;
      const sortedActDates = Array.from(rec.dates).sort();
      const { current } = computeDateStreaks(sortedActDates, todayIso);
      const coOccurring = Array.from(rec.coMap.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([otherId, count]) => ({
          activityId: otherId,
          name: actMap.get(otherId)?.name ?? 'Unknown',
          count,
        }));

      return {
        activityId,
        name: meta?.name ?? 'Unknown',
        icon: meta?.icon ?? 'sparkles',
        groupId: meta?.group_id ?? '',
        count: rec.count,
        avgMoodWith: Math.round(avgWith * 100) / 100,
        avgMoodWithout: Math.round(avgWithout * 100) / 100,
        moodDelta: Math.round((avgWith - avgWithout) * 100) / 100,
        moodDistribution: rec.dist,
        currentStreak: current,
        coOccurring,
      };
    })
    .sort((a, b) => b.moodDelta - a.moodDelta || b.count - a.count);

  const totalGoalCompletions = goalCompCountRow?.cnt ?? 0;
  const totalPhotos = photoCountRow?.cnt ?? 0;

  const achievements: Achievement[] = [
    {
      id: 'first-entry',
      title: 'First Memory',
      description: 'Log your very first journal entry',
      icon: 'sparkles',
      unlocked: totalEntries >= 1,
      progress: Math.min(totalEntries, 1),
      target: 1,
    },
    {
      id: 'streak-7',
      title: 'Week Warrior',
      description: 'Reach a 7-day journaling streak',
      icon: 'flame',
      unlocked: longestStreak >= 7,
      progress: Math.min(longestStreak, 7),
      target: 7,
    },
    {
      id: 'streak-30',
      title: 'Monthly Habit',
      description: 'Reach a 30-day journaling streak',
      icon: 'trophy',
      unlocked: longestStreak >= 30,
      progress: Math.min(longestStreak, 30),
      target: 30,
    },
    {
      id: 'entries-50',
      title: 'Chronicle Keeper',
      description: 'Record 50 journal entries',
      icon: 'book-open',
      unlocked: totalEntries >= 50,
      progress: Math.min(totalEntries, 50),
      target: 50,
    },
    {
      id: 'goals-10',
      title: 'Goal Crusher',
      description: 'Complete 10 goal check-ins',
      icon: 'target',
      unlocked: totalGoalCompletions >= 10,
      progress: Math.min(totalGoalCompletions, 10),
      target: 10,
    },
    {
      id: 'photos-10',
      title: 'Visual Storyteller',
      description: 'Attach 10 photos to your entries',
      icon: 'camera',
      unlocked: totalPhotos >= 10,
      progress: Math.min(totalPhotos, 10),
      target: 10,
    },
  ];

  return {
    totalEntries,
    activeDays: sortedDates.length,
    avgTier: totalEntries ? Math.round((tierSum / totalEntries) * 100) / 100 : 0,
    currentStreak,
    longestStreak,
    moodCounts,
    tierCounts,
    dailyTrend,
    dayOfWeekAvg,
    activityCorrelations,
    achievements,
  };
}

export async function getMoodDetailStats(
  db: D1Database,
  userId: string,
  moodId: string,
  options: { from?: string; to?: string } = {}
) {
  const mood = await db
    .prepare('SELECT id, tier, name, emoji FROM moods WHERE id = ? AND user_id = ?')
    .bind(moodId, userId)
    .first<{ id: string; tier: MoodTier; name: string; emoji: string }>();
  if (!mood) return null;

  const where = ['e.user_id = ?', 'e.mood_id = ?'];
  const params: unknown[] = [userId, moodId];
  if (options.from) {
    where.push('e.entry_date >= ?');
    params.push(options.from);
  }
  if (options.to) {
    where.push('e.entry_date <= ?');
    params.push(options.to);
  }

  const [entriesRes, topActsRes, totalAllRow] = await Promise.all([
    db
      .prepare(`SELECT entry_date FROM entries e WHERE ${where.join(' AND ')} ORDER BY entry_date ASC`)
      .bind(...params)
      .all<{ entry_date: string }>(),
    db
      .prepare(
        `SELECT a.id, a.name, a.icon, COUNT(*) AS cnt
         FROM entry_activities ea
         JOIN entries e ON e.id = ea.entry_id
         JOIN activities a ON a.id = ea.activity_id
         WHERE ${where.join(' AND ')}
         GROUP BY a.id, a.name, a.icon
         ORDER BY cnt DESC
         LIMIT 10`
      )
      .bind(...params)
      .all<{ id: string; name: string; icon: string; cnt: number }>(),
    db
      .prepare('SELECT COUNT(*) AS cnt FROM entries WHERE user_id = ?')
      .bind(userId)
      .first<{ cnt: number }>(),
  ]);

  const byMonth = new Map<string, number>();
  for (const row of entriesRes.results) {
    const mk = row.entry_date.slice(0, 7);
    byMonth.set(mk, (byMonth.get(mk) ?? 0) + 1);
  }

  const count = entriesRes.results.length;
  const totalAll = totalAllRow?.cnt ?? 0;
  return {
    mood,
    count,
    percentage: totalAll ? Math.round((count / totalAll) * 1000) / 10 : 0,
    monthlyCounts: Array.from(byMonth.entries()).map(([month, c]) => ({ month, count: c })),
    topActivities: topActsRes.results.map((a) => ({
      activityId: a.id,
      name: a.name,
      icon: a.icon,
      count: a.cnt,
    })),
  };
}

export async function getYearInPixels(
  db: D1Database,
  userId: string,
  year: number
): Promise<YearInPixelsData> {
  const from = `${year}-01-01`;
  const to = `${year}-12-31`;

  const { results } = await db
    .prepare(
      `SELECT e.entry_date, e.mood_id, m.tier
       FROM entries e
       JOIN moods m ON m.id = e.mood_id
       WHERE e.user_id = ? AND e.entry_date >= ? AND e.entry_date <= ?
       ORDER BY e.entry_date ASC, e.entry_time ASC`
    )
    .bind(userId, from, to)
    .all<{ entry_date: string; mood_id: string; tier: MoodTier }>();

  const grouped = new Map<string, { tiers: number[]; lastMoodId: string }>();
  for (const r of results) {
    const g = grouped.get(r.entry_date) ?? { tiers: [], lastMoodId: r.mood_id };
    g.tiers.push(r.tier);
    g.lastMoodId = r.mood_id;
    grouped.set(r.entry_date, g);
  }

  const days: YearInPixelsData['days'] = {};
  const tierCounts: Record<MoodTier, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };

  for (const [date, g] of grouped.entries()) {
    const avgTier = Math.round((g.tiers.reduce((s, v) => s + v, 0) / g.tiers.length) * 100) / 100;
    const primaryTier = Math.max(1, Math.min(5, Math.round(avgTier))) as MoodTier;
    days[date] = {
      avgTier,
      primaryMoodId: g.lastMoodId,
      primaryTier,
      count: g.tiers.length,
    };
    tierCounts[primaryTier]++;
  }

  return { year, days, tierCounts };
}
