import React, { useMemo, useState } from 'react';
import {
  Plus,
  Check,
  Flame,
  Archive,
  Trash2,
  TrendingUp,
  TrendingDown,
  RotateCcw,
  X,
  Bell,
} from 'lucide-react';
import { GOAL_CHALLENGES } from '@shared/defaults';
import { t } from '@shared/i18n';
import type { GoalKind, GoalRepetitionType } from '@shared/types';
import { useApp } from '../context/AppContext';
import { apiFetch } from '../lib/api';
import { DynamicIcon } from './Icon';

const DAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function GoalsView() {
  const { goals, activities, settings, refreshBootstrap, showToast } = useApp();
  const locale = settings?.locale || 'en';

  const [showArchived, setShowArchived] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const [kind, setKind] = useState<GoalKind>('challenge');
  const [title, setTitle] = useState('');
  const [icon, setIcon] = useState('target');
  const [color, setColor] = useState('#10b981');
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
          activityId: kind === 'activity' ? activityId : null,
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
    showToast(archived ? 'Goal archived (can be restored anytime)' : 'Goal restored');
    await refreshBootstrap();
  };

  const handleDelete = async (goalId: string) => {
    if (!window.confirm('Permanently delete this goal and its stats? Linked activities stay untouched.')) return;
    await apiFetch(`/api/goals/${goalId}`, { method: 'DELETE' });
    showToast('Goal deleted');
    await refreshBootstrap();
  };

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-xl font-bold">{t(locale, 'goals.title')}</h1>
          <p className="text-xs text-slate-500">
            Build habits with challenge goals or link any activity (with optional historical backfill).
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowArchived((s) => !s)}
            className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 text-xs font-semibold cursor-pointer"
          >
            {showArchived ? 'Show Active' : 'Archived'}
          </button>
          <button
            type="button"
            onClick={() => setShowCreate(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold shadow-sm cursor-pointer"
          >
            <Plus className="w-4 h-4" /> {t(locale, 'goals.newGoal')}
          </button>
        </div>
      </div>

      {/* Suggested Challenges Banner when empty */}
      {!showArchived && visibleGoals.length === 0 && (
        <div className="hc-card rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4">
          <h2 className="font-bold text-base">Start a Goal Challenge</h2>
          <div className="grid sm:grid-cols-2 gap-3">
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
                className="text-left p-3.5 rounded-2xl border border-slate-200 dark:border-slate-800 hover:border-emerald-400 flex items-start gap-3 transition cursor-pointer"
              >
                <div
                  style={{ backgroundColor: `${ch.color}20`, color: ch.color }}
                  className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
                >
                  <DynamicIcon name={ch.icon} className="w-5 h-5" />
                </div>
                <div>
                  <div className="font-semibold text-sm">{ch.title}</div>
                  <div className="text-xs text-slate-500 mt-0.5">{ch.description}</div>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Goals List */}
      <div className="space-y-4">
        {visibleGoals.map((goal) => {
          const doneSet = new Set(goal.stats.completedDates);
          return (
            <div
              key={goal.id}
              className="hc-card rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => handleToggleDate(goal.id, new Date().toISOString().slice(0, 10))}
                    style={{
                      backgroundColor: goal.stats.completedToday ? goal.color : `${goal.color}20`,
                      color: goal.stats.completedToday ? '#ffffff' : goal.color,
                    }}
                    className="w-12 h-12 rounded-2xl flex items-center justify-center transition active:scale-95 cursor-pointer"
                  >
                    {goal.stats.completedToday ? (
                      <Check className="w-6 h-6" />
                    ) : (
                      <DynamicIcon name={goal.icon} className="w-6 h-6" />
                    )}
                  </button>
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="font-bold text-base">{goal.title}</h3>
                      <span
                        style={{ backgroundColor: `${goal.color}20`, color: goal.color }}
                        className="px-2 py-0.5 rounded-full text-[11px] font-bold"
                      >
                        Lv {goal.stats.level}
                      </span>
                    </div>
                    <div className="text-xs text-slate-500 flex items-center gap-2 flex-wrap mt-0.5">
                      <span className="capitalize">
                        {goal.repetitionType === 'daily'
                          ? `${goal.daysOfWeek.length === 7 ? 'Every day' : goal.daysOfWeek.map((d) => DAY_LABELS[d]).join(', ')}`
                          : `${goal.targetPerPeriod}x per ${goal.repetitionType === 'weekly' ? 'week' : 'month'}`}
                      </span>
                      {goal.kind === 'activity' && (
                        <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-semibold">
                          Activity-linked
                        </span>
                      )}
                      {goal.reminderEnabled && (
                        <span className="inline-flex items-center gap-0.5 text-[11px]">
                          <Bell className="w-3 h-3" /> {goal.reminderTime}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => handleArchiveToggle(goal.id, !goal.archivedAt)}
                    title={goal.archivedAt ? 'Restore goal' : 'Archive goal'}
                    className="p-2 rounded-xl text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    {goal.archivedAt ? <RotateCcw className="w-4 h-4" /> : <Archive className="w-4 h-4" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(goal.id)}
                    title="Delete goal"
                    className="p-2 rounded-xl text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* 10-Day Interactive Tick Strip */}
              <div className="grid grid-cols-10 gap-1.5">
                {last10Days.map((iso) => {
                  const ticked = doneSet.has(iso);
                  return (
                    <button
                      key={iso}
                      type="button"
                      onClick={() => handleToggleDate(goal.id, iso)}
                      title={iso}
                      style={{
                        backgroundColor: ticked ? goal.color : undefined,
                      }}
                      className={`py-1.5 rounded-xl text-[10px] font-bold border transition cursor-pointer ${
                        ticked
                          ? 'text-white border-transparent'
                          : 'border-slate-200 dark:border-slate-700 text-slate-400 hover:border-slate-400'
                      }`}
                    >
                      {iso.slice(8)}
                    </button>
                  );
                })}
              </div>

              {/* Daylio Goal Stats: Streak, Longest, 1w & 4w Success Rate with Trends, Completions */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-1 text-xs">
                <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60">
                  <div className="text-slate-500">Current / Longest</div>
                  <div className="font-bold text-sm mt-0.5 flex items-center gap-1">
                    <Flame className="w-3.5 h-3.5 text-amber-500" />
                    {goal.stats.currentStreak} / {goal.stats.longestStreak}
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60">
                  <div className="text-slate-500">1-Week Rate</div>
                  <div className="font-bold text-sm mt-0.5 flex items-center gap-1">
                    {goal.stats.successRate1w}%
                    {goal.stats.successRate1wDelta !== 0 && (
                      <span
                        className={`text-[10px] inline-flex items-center ${
                          goal.stats.successRate1wDelta > 0 ? 'text-emerald-600' : 'text-rose-500'
                        }`}
                      >
                        {goal.stats.successRate1wDelta > 0 ? (
                          <TrendingUp className="w-3 h-3" />
                        ) : (
                          <TrendingDown className="w-3 h-3" />
                        )}
                        {goal.stats.successRate1wDelta > 0 ? '+' : ''}
                        {goal.stats.successRate1wDelta}%
                      </span>
                    )}
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60">
                  <div className="text-slate-500">4-Week Rate</div>
                  <div className="font-bold text-sm mt-0.5 flex items-center gap-1">
                    {goal.stats.successRate4w}%
                    {goal.stats.successRate4wDelta !== 0 && (
                      <span
                        className={`text-[10px] ${
                          goal.stats.successRate4wDelta > 0 ? 'text-emerald-600' : 'text-rose-500'
                        }`}
                      >
                        ({goal.stats.successRate4wDelta > 0 ? '+' : ''}
                        {goal.stats.successRate4wDelta}%)
                      </span>
                    )}
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60">
                  <div className="text-slate-500">Completions</div>
                  <div className="font-bold text-sm mt-0.5">
                    {goal.stats.totalCompletions} total · {goal.stats.monthlyCompletions} mo
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Create Goal Modal */}
      {showCreate && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateGoal}
            className="hc-card w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h2 className="font-bold text-lg">Create Goal</h2>
              <button type="button" onClick={() => setShowCreate(false)} className="p-1.5 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => setKind('challenge')}
                className={`py-2 rounded-lg text-xs font-semibold cursor-pointer ${
                  kind === 'challenge' ? 'bg-white dark:bg-slate-700 shadow-xs' : 'text-slate-500'
                }`}
              >
                Challenge Goal
              </button>
              <button
                type="button"
                onClick={() => setKind('activity')}
                className={`py-2 rounded-lg text-xs font-semibold cursor-pointer ${
                  kind === 'activity' ? 'bg-white dark:bg-slate-700 shadow-xs' : 'text-slate-500'
                }`}
              >
                From Your Activities
              </button>
            </div>

            {kind === 'challenge' ? (
              <div>
                <label className="block text-xs font-semibold text-slate-500 mb-1">Goal Title</label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g., Meditate 10 minutes"
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm"
                />
              </div>
            ) : (
              <div>
                <label className="block text-xs font-semibold text-slate-500 mb-1">Linked Activity</label>
                <select
                  value={activityId}
                  onChange={(e) => setActivityId(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm"
                >
                  {activities
                    .filter((a) => !a.archivedAt)
                    .map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                </select>
                <p className="text-[11px] text-slate-500 mt-1">
                  Logging this activity automatically ticks the goal. Backdate the start date to prefill past completions & streaks!
                </p>
              </div>
            )}

            <div className="grid grid-cols-3 gap-2">
              {(['daily', 'weekly', 'monthly'] as const).map((rep) => (
                <button
                  key={rep}
                  type="button"
                  onClick={() => setRepetitionType(rep)}
                  className={`py-2 rounded-xl border text-xs font-semibold capitalize cursor-pointer ${
                    repetitionType === rep
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'border-slate-200 dark:border-slate-700'
                  }`}
                >
                  {rep}
                </button>
              ))}
            </div>

            {repetitionType === 'daily' ? (
              <div>
                <label className="block text-xs font-semibold text-slate-500 mb-1.5">Specific Days</label>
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
                        className={`py-1.5 rounded-lg text-xs font-bold border cursor-pointer ${
                          on
                            ? 'bg-emerald-600 text-white border-emerald-600'
                            : 'border-slate-200 dark:border-slate-700 text-slate-500'
                        }`}
                      >
                        {lbl}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div>
                <label className="block text-xs font-semibold text-slate-500 mb-1">
                  Target times per {repetitionType === 'weekly' ? 'week' : 'month'}
                </label>
                <input
                  type="number"
                  min={1}
                  max={repetitionType === 'weekly' ? 7 : 31}
                  value={targetPerPeriod}
                  onChange={(e) => setTargetPerPeriod(Number(e.target.value))}
                  className="w-28 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm"
                />
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-500 mb-1">Start Date (can backdate)</label>
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-500 mb-1">Accent Color</label>
                <input
                  type="color"
                  value={color}
                  onChange={(e) => setColor(e.target.value)}
                  className="w-full h-10 p-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 cursor-pointer"
                />
              </div>
            </div>

            <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 space-y-2">
              <label className="flex items-center justify-between text-xs font-semibold cursor-pointer">
                <span>Goal Reminder</span>
                <input
                  type="checkbox"
                  checked={reminderEnabled}
                  onChange={(e) => setReminderEnabled(e.target.checked)}
                />
              </label>
              {reminderEnabled && (
                <div className="grid grid-cols-[110px_1fr] gap-2">
                  <input
                    type="time"
                    value={reminderTime}
                    onChange={(e) => setReminderTime(e.target.value)}
                    className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                  />
                  <input
                    type="text"
                    value={reminderText}
                    onChange={(e) => setReminderText(e.target.value)}
                    placeholder="Custom reminder message..."
                    className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                  />
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowCreate(false)} className="px-4 py-2 rounded-xl text-sm font-semibold text-slate-500 cursor-pointer">
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold cursor-pointer"
              >
                {saving ? 'Creating...' : 'Start Goal'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
