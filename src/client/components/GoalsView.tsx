import React, { useMemo, useState } from 'react';
import { X } from 'lucide-react';
import { GOAL_CHALLENGES } from '@shared/defaults';
import { t } from '@shared/i18n';
import type { GoalKind, GoalRepetitionType } from '@shared/types';
import { useApp } from '../context/AppContext';
import { apiFetch } from '../lib/api';

const DAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function GoalsView() {
  const { goals, activities, settings, refreshBootstrap, showToast } = useApp();
  const locale = settings?.locale || 'en';

  const [showArchived, setShowArchived] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const [kind, setKind] = useState<GoalKind>('challenge');
  const [title, setTitle] = useState('');
  const [icon, setIcon] = useState('target');
  const [color, setColor] = useState('#1b5e3f');
  const [activityId, setActivityId] = useState(activities[0]?.id || '');
  const [repetitionType, setRepetitionType] = useState<GoalRepetitionType>('weekly');
  const [targetPerPeriod, setTargetPerPeriod] = useState(3);
  const [daysOfWeek, setDaysOfWeek] = useState<number[]>([0, 1, 2, 3, 4, 5, 6]);
  const [startDate, setStartDate] = useState(new Date().toISOString().slice(0, 10));
  const [reminderEnabled, setReminderEnabled] = useState(true);
  const [reminderTime, setReminderTime] = useState('20:00');
  const [reminderText, setReminderText] = useState('');
  const [saving, setSaving] = useState(false);

  const visibleGoals = useMemo(
    () => goals.filter((g) => (showArchived ? Boolean(g.archivedAt) : !g.archivedAt)),
    [goals, showArchived]
  );

  const last10Days = useMemo(() => {
    const today = new Date();
    return Array.from({ length: 10 }).map((_, idx) => {
      const dt = new Date(today.getTime() - (9 - idx) * 86400000);
      return dt.toISOString().slice(0, 10);
    });
  }, []);

  const handleToggleDate = async (goalId: string, dateIso: string) => {
    await apiFetch(`/api/goals/${goalId}/toggle`, {
      method: 'POST',
      body: JSON.stringify({ date: dateIso }),
    });
    await refreshBootstrap();
  };

  const handleCreateGoal = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await apiFetch('/api/goals', {
        method: 'POST',
        body: JSON.stringify({
          kind,
          title: kind === 'challenge' ? title : undefined,
          icon,
          color,
          activityId: kind === 'activity' ? activityId || activities[0]?.id : null,
          repetitionType,
          targetPerPeriod,
          daysOfWeek,
          startDate,
          reminderEnabled,
          reminderTime,
          reminderText,
        }),
      });
      showToast('Goal created');
      setShowCreate(false);
      setTitle('');
      await refreshBootstrap();
    } finally {
      setSaving(false);
    }
  };

  const handleArchiveToggle = async (goalId: string, archived: boolean) => {
    await apiFetch(`/api/goals/${goalId}`, {
      method: 'PATCH',
      body: JSON.stringify({ archived }),
    });
    showToast(archived ? 'Goal archived' : 'Goal restored');
    await refreshBootstrap();
  };

  const handleDelete = async (goalId: string) => {
    if (!window.confirm('Delete this goal permanently?')) return;
    await apiFetch(`/api/goals/${goalId}`, { method: 'DELETE' });
    showToast('Goal deleted');
    await refreshBootstrap();
  };

  return (
    <div className="space-y-8">
      <div className="flex items-baseline justify-between flex-wrap gap-4">
        <h1>{t(locale, 'goals.title')}</h1>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowArchived((s) => !s)}
            className="btn-secondary py-1.5 px-3 text-xs"
          >
            {showArchived ? 'Active' : 'Archived'}
          </button>
          <button
            type="button"
            onClick={() => setShowCreate(true)}
            className="btn-primary py-1.5 px-3 text-xs"
          >
            {t(locale, 'goals.newGoal')}
          </button>
        </div>
      </div>

      {/* Suggested Challenges when empty */}
      {!showArchived && visibleGoals.length === 0 && (
        <section className="space-y-3 border-t border-[var(--border)] hc-border pt-6">
          <h2>Suggestions</h2>
          <div className="divide-y divide-[var(--border)]">
            {GOAL_CHALLENGES.map((ch) => (
              <button
                key={ch.title}
                type="button"
                onClick={() => {
                  setKind('challenge');
                  setTitle(ch.title);
                  setIcon(ch.icon);
                  setColor(ch.color);
                  setRepetitionType(ch.repetitionType);
                  setTargetPerPeriod(ch.targetPerPeriod);
                  setShowCreate(true);
                }}
                className="w-full text-left py-3.5 px-2 -mx-2 rounded-[4px] hover:bg-[var(--bg-subtle)] flex items-baseline justify-between gap-4 transition cursor-pointer"
              >
                <div>
                  <div className="font-medium text-sm text-[var(--ink)]">{ch.title}</div>
                  <div className="text-xs text-[var(--ink-secondary)] mt-0.5">{ch.description}</div>
                </div>
                <span className="meta shrink-0">
                  {ch.repetitionType === 'daily' ? 'Daily' : `${ch.targetPerPeriod}x/${ch.repetitionType === 'weekly' ? 'wk' : 'mo'}`}
                </span>
              </button>
            ))}
          </div>
        </section>
      )}

      {showArchived && visibleGoals.length === 0 && (
        <p className="text-sm text-[var(--ink-secondary)] border-t border-[var(--border)] pt-6">
          No archived goals.
        </p>
      )}

      {/* Goals List */}
      {visibleGoals.length > 0 && (
        <div className="divide-y divide-[var(--border)] border-t border-[var(--border)] hc-border">
          {visibleGoals.map((goal) => {
            const doneSet = new Set(goal.stats.completedDates);
            return (
              <section key={goal.id} className="py-6 space-y-4">
                <div className="flex items-start justify-between gap-4">
                  <div className="flex items-start gap-3">
                    <button
                      type="button"
                      onClick={() => handleToggleDate(goal.id, new Date().toISOString().slice(0, 10))}
                      aria-label={goal.stats.completedToday ? `Uncheck ${goal.title}` : `Check ${goal.title}`}
                      style={{
                        backgroundColor: goal.stats.completedToday ? goal.color : undefined,
                        borderColor: goal.stats.completedToday ? goal.color : undefined,
                      }}
                      className={`mt-0.5 w-7 h-7 rounded-[4px] border flex items-center justify-center font-mono text-sm transition cursor-pointer shrink-0 ${
                        goal.stats.completedToday
                          ? 'text-white'
                          : 'border-[var(--border-strong)] text-transparent hover:bg-[var(--bg-subtle)]'
                      }`}
                    >
                      ✓
                    </button>
                    <div className="space-y-1">
                      <div className="flex items-baseline gap-2.5 flex-wrap">
                        <h2>{goal.title}</h2>
                        <span className="meta">Lv {goal.stats.level}</span>
                      </div>
                      <div className="meta flex items-center gap-2 flex-wrap">
                        <span>
                          {goal.repetitionType === 'daily'
                            ? goal.daysOfWeek.length === 7
                              ? 'Daily'
                              : goal.daysOfWeek.map((d) => DAY_LABELS[d]).join(', ')
                            : `${goal.targetPerPeriod}x / ${goal.repetitionType === 'weekly' ? 'week' : 'month'}`}
                        </span>
                        {goal.kind === 'activity' && <span>· Activity</span>}
                        {goal.reminderEnabled && <span>· {goal.reminderTime}</span>}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleArchiveToggle(goal.id, !goal.archivedAt)}
                      className="text-xs font-medium text-[var(--ink-secondary)] hover:text-[var(--ink)] cursor-pointer"
                    >
                      {goal.archivedAt ? 'Restore' : 'Archive'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(goal.id)}
                      className="text-xs font-medium text-[var(--ink-secondary)] hover:text-[var(--danger)] cursor-pointer"
                    >
                      Delete
                    </button>
                  </div>
                </div>

                {/* 10-Day Tick Strip */}
                <div className="grid grid-cols-10 gap-1.5">
                  {last10Days.map((iso) => {
                    const ticked = doneSet.has(iso);
                    return (
                      <button
                        key={iso}
                        type="button"
                        onClick={() => handleToggleDate(goal.id, iso)}
                        title={iso}
                        style={{ backgroundColor: ticked ? goal.color : undefined }}
                        className={`py-1.5 rounded-[4px] font-mono text-xs tabular border transition cursor-pointer ${
                          ticked
                            ? 'text-white border-white/25'
                            : 'border-[var(--border)] text-[var(--ink-secondary)] hover:border-[var(--border-strong)]'
                        }`}
                      >
                        {iso.slice(8)}
                      </button>
                    );
                  })}
                </div>

                {/* Inline Stats Strip */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-2 border-t border-[var(--border)]">
                  <div>
                    <div className="meta">Streak</div>
                    <div className="font-mono text-sm font-medium tabular mt-0.5">
                      {goal.stats.currentStreak} / {goal.stats.longestStreak}
                    </div>
                  </div>
                  <div>
                    <div className="meta">1-week</div>
                    <div className="font-mono text-sm font-medium tabular mt-0.5">
                      {goal.stats.successRate1w}%
                      {goal.stats.successRate1wDelta !== 0 && (
                        <span
                          className={`ml-1.5 text-xs ${
                            goal.stats.successRate1wDelta > 0 ? 'text-[var(--accent)]' : 'text-[var(--danger)]'
                          }`}
                        >
                          {goal.stats.successRate1wDelta > 0 ? '+' : ''}
                          {goal.stats.successRate1wDelta}%
                        </span>
                      )}
                    </div>
                  </div>
                  <div>
                    <div className="meta">4-week</div>
                    <div className="font-mono text-sm font-medium tabular mt-0.5">
                      {goal.stats.successRate4w}%
                      {goal.stats.successRate4wDelta !== 0 && (
                        <span
                          className={`ml-1.5 text-xs ${
                            goal.stats.successRate4wDelta > 0 ? 'text-[var(--accent)]' : 'text-[var(--danger)]'
                          }`}
                        >
                          {goal.stats.successRate4wDelta > 0 ? '+' : ''}
                          {goal.stats.successRate4wDelta}%
                        </span>
                      )}
                    </div>
                  </div>
                  <div>
                    <div className="meta">Completions</div>
                    <div className="font-mono text-sm font-medium tabular mt-0.5">
                      {goal.stats.totalCompletions} · {goal.stats.monthlyCompletions} mo
                    </div>
                  </div>
                </div>
              </section>
            );
          })}
        </div>
      )}

      {/* Create Goal Modal */}
      {showCreate && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Create goal"
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
        >
          <form
            onSubmit={handleCreateGoal}
            className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-[6px] bg-[var(--bg-canvas)] border border-[var(--border)] hc-border p-6 space-y-5"
          >
            <div className="flex items-center justify-between">
              <h2>New goal</h2>
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                aria-label="Close"
                className="btn-ghost p-1.5"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex gap-6 border-b border-[var(--border)]">
              <button
                type="button"
                onClick={() => setKind('challenge')}
                className={`pb-2 text-sm font-medium border-b-2 -mb-px cursor-pointer ${
                  kind === 'challenge'
                    ? 'border-[var(--ink)] text-[var(--ink)]'
                    : 'border-transparent text-[var(--ink-secondary)]'
                }`}
              >
                Challenge
              </button>
              <button
                type="button"
                onClick={() => setKind('activity')}
                className={`pb-2 text-sm font-medium border-b-2 -mb-px cursor-pointer ${
                  kind === 'activity'
                    ? 'border-[var(--ink)] text-[var(--ink)]'
                    : 'border-transparent text-[var(--ink-secondary)]'
                }`}
              >
                Activity
              </button>
            </div>

            {kind === 'challenge' ? (
              <div className="space-y-1.5">
                <label htmlFor="goal-title" className="block text-sm font-medium">
                  Title
                </label>
                <input
                  id="goal-title"
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Meditate 10 minutes"
                  className="field"
                />
              </div>
            ) : (
              <div className="space-y-1.5">
                <label htmlFor="goal-activity" className="block text-sm font-medium">
                  Activity
                </label>
                <select
                  id="goal-activity"
                  value={activityId}
                  onChange={(e) => setActivityId(e.target.value)}
                  className="field"
                >
                  {activities
                    .filter((a) => !a.archivedAt)
                    .map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                </select>
              </div>
            )}

            <div className="space-y-2">
              <span className="block text-sm font-medium">Frequency</span>
              <div className="grid grid-cols-3 gap-2">
                {(['daily', 'weekly', 'monthly'] as const).map((rep) => (
                  <button
                    key={rep}
                    type="button"
                    onClick={() => setRepetitionType(rep)}
                    className={`py-2 rounded-[4px] border text-xs font-medium capitalize cursor-pointer ${
                      repetitionType === rep
                        ? 'bg-[var(--btn-primary-bg)] text-[var(--btn-primary-fg)] border-[var(--btn-primary-bg)]'
                        : 'border-[var(--border)] text-[var(--ink)]'
                    }`}
                  >
                    {rep}
                  </button>
                ))}
              </div>
            </div>

            {repetitionType === 'daily' ? (
              <div className="space-y-1.5">
                <span className="block text-sm font-medium">Days</span>
                <div className="grid grid-cols-7 gap-1">
                  {DAY_LABELS.map((lbl, idx) => {
                    const on = daysOfWeek.includes(idx);
                    return (
                      <button
                        key={lbl}
                        type="button"
                        onClick={() =>
                          setDaysOfWeek((prev) =>
                            prev.includes(idx)
                              ? prev.length > 1
                                ? prev.filter((d) => d !== idx)
                                : prev
                              : [...prev, idx].sort()
                          )
                        }
                        className={`py-1.5 rounded-[4px] text-xs font-medium border cursor-pointer ${
                          on
                            ? 'bg-[var(--btn-primary-bg)] text-[var(--btn-primary-fg)] border-[var(--btn-primary-bg)]'
                            : 'border-[var(--border)] text-[var(--ink-secondary)]'
                        }`}
                      >
                        {lbl}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="space-y-1.5">
                <label htmlFor="goal-target" className="block text-sm font-medium">
                  Times per {repetitionType === 'weekly' ? 'week' : 'month'}
                </label>
                <input
                  id="goal-target"
                  type="number"
                  min={1}
                  max={repetitionType === 'weekly' ? 7 : 31}
                  value={targetPerPeriod}
                  onChange={(e) => setTargetPerPeriod(Number(e.target.value))}
                  className="field w-28"
                />
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label htmlFor="goal-start" className="block text-sm font-medium">
                  Start date
                </label>
                <input
                  id="goal-start"
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="field"
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="goal-color" className="block text-sm font-medium">
                  Color
                </label>
                <input
                  id="goal-color"
                  type="color"
                  value={color}
                  onChange={(e) => setColor(e.target.value)}
                  className="w-full h-[38px] p-1 rounded-[4px] border border-[var(--border)] bg-[var(--bg-canvas)] cursor-pointer"
                />
              </div>
            </div>

            <div className="border-t border-[var(--border)] pt-4 space-y-3">
              <label className="flex items-center justify-between text-sm font-medium cursor-pointer">
                <span>Reminder</span>
                <input
                  type="checkbox"
                  checked={reminderEnabled}
                  onChange={(e) => setReminderEnabled(e.target.checked)}
                />
              </label>
              {reminderEnabled && (
                <div className="grid grid-cols-[120px_1fr] gap-2">
                  <input
                    type="time"
                    aria-label="Reminder time"
                    value={reminderTime}
                    onChange={(e) => setReminderTime(e.target.value)}
                    className="field text-xs"
                  />
                  <input
                    type="text"
                    aria-label="Reminder message"
                    value={reminderText}
                    onChange={(e) => setReminderText(e.target.value)}
                    placeholder="Message"
                    className="field text-xs"
                  />
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border)]">
              <button type="button" onClick={() => setShowCreate(false)} className="btn-ghost">
                Cancel
              </button>
              <button type="submit" disabled={saving} className="btn-primary">
                {saving ? 'Creating…' : 'Create'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
