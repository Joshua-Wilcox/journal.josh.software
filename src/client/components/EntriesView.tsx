import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Search,
  Filter,
  Edit3,
  Trash2,
  Camera,
  Mic,
  Check,
  X,
  Plus,
  Flame,
} from 'lucide-react';
import { TIER_ORDER } from '@shared/defaults';
import { formatDateDisplay, formatTimeDisplay, t } from '@shared/i18n';
import type { Entry, MoodTier } from '@shared/types';
import { useApp } from '../context/AppContext';
import { apiFetch } from '../lib/api';
import { DynamicIcon } from './Icon';

interface EntriesViewProps {
  refreshSignal: number;
  onEditEntry: (entry: Entry) => void;
  onNewEntry: (defaultDate?: string) => void;
}

export function EntriesView({ refreshSignal, onEditEntry, onNewEntry }: EntriesViewProps) {
  const { moods, activities, goals, tierColors, settings, refreshBootstrap, showToast } = useApp();
  const locale = settings?.locale || 'en';
  const timeFormat = settings?.timeFormat || '24h';

  const [entries, setEntries] = useState<Entry[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [showFilters, setShowFilters] = useState(false);
  const [tierFilter, setTierFilter] = useState<MoodTier | null>(null);
  const [activityFilter, setActivityFilter] = useState<string>('');
  const [hasPhotos, setHasPhotos] = useState(false);
  const [hasAudio, setHasAudio] = useState(false);
  const [hasNotes, setHasNotes] = useState(false);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);

  const moodMap = useMemo(() => new Map(moods.map((m) => [m.id, m])), [moods]);
  const actMap = useMemo(() => new Map(activities.map((a) => [a.id, a])), [activities]);
  const activeGoals = useMemo(() => goals.filter((g) => !g.archivedAt), [goals]);

  const loadEntries = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ limit: '150' });
      if (query.trim()) qs.set('q', query.trim());
      if (tierFilter) qs.set('moodTier', String(tierFilter));
      if (activityFilter) qs.set('activityIds', activityFilter);
      if (hasPhotos) qs.set('hasPhotos', 'true');
      if (hasAudio) qs.set('hasAudio', 'true');
      if (hasNotes) qs.set('hasNotes', 'true');
      const res = await apiFetch<{ entries: Entry[] }>(`/api/entries?${qs.toString()}`);
      setEntries(res.entries);
    } finally {
      setLoading(false);
    }
  }, [query, tierFilter, activityFilter, hasPhotos, hasAudio, hasNotes]);

  useEffect(() => {
    const timer = window.setTimeout(loadEntries, 180);
    return () => window.clearTimeout(timer);
  }, [loadEntries, refreshSignal]);

  const handleDelete = async (id: string) => {
    if (!window.confirm('Delete this journal entry permanently?')) return;
    await apiFetch(`/api/entries/${id}`, { method: 'DELETE' });
    showToast('Entry deleted');
    await Promise.all([loadEntries(), refreshBootstrap()]);
  };

  const handleQuickGoalTick = async (goalId: string) => {
    const today = new Date().toISOString().slice(0, 10);
    await apiFetch(`/api/goals/${goalId}/toggle`, {
      method: 'POST',
      body: JSON.stringify({ date: today }),
    });
    await refreshBootstrap();
  };

  const groupedByMonth = useMemo(() => {
    const map = new Map<string, Entry[]>();
    for (const e of entries) {
      const mk = e.entryDate.slice(0, 7);
      const list = map.get(mk) ?? [];
      list.push(e);
      map.set(mk, list);
    }
    return Array.from(map.entries());
  }, [entries]);

  const activeFilterCount =
    (tierFilter ? 1 : 0) + (activityFilter ? 1 : 0) + (hasPhotos ? 1 : 0) + (hasAudio ? 1 : 0) + (hasNotes ? 1 : 0);

  return (
    <div className="space-y-5">
      {/* Top Goals Quick-Tick Strip (Daylio KB: Goals visible on top of Entries tab) */}
      {activeGoals.length > 0 && (
        <div className="hc-card rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4">
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Today&apos;s Goals
            </span>
            <span className="text-xs text-slate-500">
              {activeGoals.filter((g) => g.stats.completedToday).length}/{activeGoals.length} done
            </span>
          </div>
          <div className="flex gap-2.5 overflow-x-auto pb-1">
            {activeGoals.map((goal) => {
              const done = goal.stats.completedToday;
              return (
                <button
                  key={goal.id}
                  type="button"
                  onClick={() => handleQuickGoalTick(goal.id)}
                  style={{
                    borderColor: done ? goal.color : undefined,
                    backgroundColor: done ? `${goal.color}18` : undefined,
                  }}
                  className={`shrink-0 flex items-center gap-2.5 px-3.5 py-2 rounded-xl border transition cursor-pointer ${
                    done ? '' : 'border-slate-200 dark:border-slate-700 hover:border-slate-300'
                  }`}
                >
                  <div
                    style={{ backgroundColor: done ? goal.color : undefined }}
                    className={`w-6 h-6 rounded-full flex items-center justify-center ${
                      done ? 'text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-500'
                    }`}
                  >
                    {done ? <Check className="w-3.5 h-3.5" /> : <DynamicIcon name={goal.icon} className="w-3.5 h-3.5" />}
                  </div>
                  <div className="text-left">
                    <div className="text-xs font-semibold leading-tight">{goal.title}</div>
                    <div className="text-[10px] text-slate-500 flex items-center gap-1">
                      <Flame className="w-3 h-3 text-amber-500" />
                      {goal.stats.currentStreak} streak · Lv {goal.stats.level}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Search & Filter Bar */}
      <div className="space-y-2.5">
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t(locale, 'action.search')}
              className="w-full pl-10 pr-4 py-2.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
          </div>
          <button
            type="button"
            onClick={() => setShowFilters((s) => !s)}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-2xl border text-sm font-medium cursor-pointer ${
              activeFilterCount > 0
                ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-400 text-emerald-700 dark:text-emerald-300'
                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
            }`}
          >
            <Filter className="w-4 h-4" />
            <span className="hidden sm:inline">Filters</span>
            {activeFilterCount > 0 && (
              <span className="px-1.5 py-0.5 rounded-full bg-emerald-600 text-white text-[10px] font-bold">
                {activeFilterCount}
              </span>
            )}
          </button>
        </div>

        {showFilters && (
          <div className="hc-card p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-slate-500 mr-1">Mood tier:</span>
              {TIER_ORDER.map((tier) => (
                <button
                  key={tier}
                  type="button"
                  onClick={() => setTierFilter(tierFilter === tier ? null : tier)}
                  style={{
                    backgroundColor: tierFilter === tier ? tierColors[tier] : undefined,
                  }}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold border cursor-pointer ${
                    tierFilter === tier
                      ? 'text-white border-transparent'
                      : 'border-slate-200 dark:border-slate-700'
                  }`}
                >
                  Level {tier}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={activityFilter}
                onChange={(e) => setActivityFilter(e.target.value)}
                className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
              >
                <option value="">All activities</option>
                {activities.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={() => setHasPhotos((v) => !v)}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-medium border cursor-pointer ${
                  hasPhotos ? 'bg-emerald-600 text-white border-emerald-600' : 'border-slate-200 dark:border-slate-700'
                }`}
              >
                <Camera className="w-3.5 h-3.5" /> With photos
              </button>
              <button
                type="button"
                onClick={() => setHasAudio((v) => !v)}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-medium border cursor-pointer ${
                  hasAudio ? 'bg-emerald-600 text-white border-emerald-600' : 'border-slate-200 dark:border-slate-700'
                }`}
              >
                <Mic className="w-3.5 h-3.5" /> With voice memo
              </button>
              <button
                type="button"
                onClick={() => setHasNotes((v) => !v)}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-medium border cursor-pointer ${
                  hasNotes ? 'bg-emerald-600 text-white border-emerald-600' : 'border-slate-200 dark:border-slate-700'
                }`}
              >
                With notes
              </button>

              {activeFilterCount > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setTierFilter(null);
                    setActivityFilter('');
                    setHasPhotos(false);
                    setHasAudio(false);
                    setHasNotes(false);
                  }}
                  className="text-xs text-rose-500 hover:underline ml-auto cursor-pointer"
                >
                  Clear filters
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Entries Feed */}
      {loading ? (
        <div className="py-12 text-center text-sm text-slate-500">Loading entries...</div>
      ) : entries.length === 0 ? (
        <div className="hc-card rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-10 text-center space-y-3">
          <div className="text-4xl">😄</div>
          <h3 className="text-lg font-bold">No entries yet</h3>
          <p className="text-sm text-slate-500 dark:text-slate-400 max-w-sm mx-auto">
            Capture your day in 5 seconds — pick a mood, tap your activities, and optionally add notes, photos, or a voice memo.
          </p>
          <button
            type="button"
            onClick={() => onNewEntry()}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold shadow-md cursor-pointer"
          >
            <Plus className="w-4 h-4" /> Log First Entry
          </button>
        </div>
      ) : (
        <div className="space-y-6">
          {groupedByMonth.map(([monthKey, monthEntries]) => {
            const [y, m] = monthKey.split('-').map(Number);
            const monthLabel = new Intl.DateTimeFormat(locale, {
              month: 'long',
              year: 'numeric',
              timeZone: 'UTC',
            }).format(new Date(Date.UTC(y, m - 1, 1)));

            return (
              <section key={monthKey} className="space-y-3">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 px-1">
                  {monthLabel} · {monthEntries.length}
                </h3>

                <div className="space-y-3">
                  {monthEntries.map((entry) => {
                    const mood = moodMap.get(entry.moodId);
                    const color = mood ? tierColors[mood.tier] : '#94a3b8';
                    const photos = entry.attachments.filter((a) => a.kind === 'photo');
                    const audios = entry.attachments.filter((a) => a.kind === 'audio');

                    return (
                      <article
                        key={entry.id}
                        className="hc-card rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 p-4 shadow-xs hover:shadow-sm transition"
                      >
                        <div className="flex items-start gap-3.5">
                          <div
                            style={{ backgroundColor: `${color}20`, borderColor: color }}
                            className="w-12 h-12 shrink-0 rounded-2xl border-2 flex items-center justify-center text-2xl"
                          >
                            {mood?.emoji || '😐'}
                          </div>

                          <div className="flex-1 min-w-0 space-y-2">
                            <div className="flex items-start justify-between gap-2">
                              <div>
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span style={{ color }} className="font-bold text-base">
                                    {mood?.name || 'Mood'}
                                  </span>
                                  <span className="text-xs text-slate-500 dark:text-slate-400">
                                    {formatDateDisplay(entry.entryDate, locale)} · {formatTimeDisplay(entry.entryTime, timeFormat)}
                                  </span>
                                </div>
                              </div>
                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => onEditEntry(entry)}
                                  aria-label="Edit entry"
                                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                                >
                                  <Edit3 className="w-4 h-4" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDelete(entry.id)}
                                  aria-label="Delete entry"
                                  className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </div>
                            </div>

                            {/* Activities */}
                            {entry.activityIds.length > 0 && (
                              <div className="flex flex-wrap gap-1.5">
                                {entry.activityIds.map((aid) => {
                                  const act = actMap.get(aid);
                                  if (!act) return null;
                                  return (
                                    <span
                                      key={aid}
                                      className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-medium"
                                    >
                                      <DynamicIcon name={act.icon} className="w-3 h-3 text-emerald-500" />
                                      {act.name}
                                    </span>
                                  );
                                })}
                              </div>
                            )}

                            {/* Note */}
                            {(entry.noteTitle || entry.noteMarkdown) && (
                              <div className="pt-1 space-y-1">
                                {entry.noteTitle && <div className="text-sm font-semibold">{entry.noteTitle}</div>}
                                {entry.noteMarkdown && (
                                  <p className="text-sm text-slate-700 dark:text-slate-300 whitespace-pre-wrap leading-relaxed">
                                    {entry.noteMarkdown}
                                  </p>
                                )}
                              </div>
                            )}

                            {/* Photos */}
                            {photos.length > 0 && (
                              <div className="grid grid-cols-3 sm:grid-cols-4 gap-2 pt-1">
                                {photos.map((photo) => (
                                  <button
                                    key={photo.id}
                                    type="button"
                                    onClick={() => setLightboxUrl(photo.url)}
                                    className="aspect-square rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 cursor-pointer"
                                  >
                                    <img
                                      src={photo.url}
                                      alt={photo.filename}
                                      loading="lazy"
                                      className="w-full h-full object-cover hover:scale-105 transition"
                                    />
                                  </button>
                                ))}
                              </div>
                            )}

                            {/* Voice Memos */}
                            {audios.length > 0 && (
                              <div className="space-y-1.5 pt-1">
                                {audios.map((audio) => (
                                  <div
                                    key={audio.id}
                                    className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 space-y-1"
                                  >
                                    <audio controls src={audio.url} className="w-full h-8" />
                                    {audio.transcript && (
                                      <p className="text-xs text-slate-500 dark:text-slate-400 italic">
                                        &ldquo;{audio.transcript}&rdquo;
                                      </p>
                                    )}
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      )}

      {/* Photo Lightbox */}
      {lightboxUrl && (
        <div
          onClick={() => setLightboxUrl(null)}
          className="fixed inset-0 z-50 bg-black/90 flex items-center justify-center p-4"
        >
          <button
            type="button"
            onClick={() => setLightboxUrl(null)}
            className="absolute top-4 right-4 p-2 rounded-full bg-white/10 text-white cursor-pointer"
          >
            <X className="w-6 h-6" />
          </button>
          <img src={lightboxUrl} alt="Full size" className="max-w-full max-h-[90vh] rounded-2xl object-contain" />
        </div>
      )}
    </div>
  );
}
