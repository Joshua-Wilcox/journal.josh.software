import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { X } from 'lucide-react';
import { TIER_ORDER } from '@shared/defaults';
import { formatDateDisplay, formatTimeDisplay, t } from '@shared/i18n';
import type { Entry, MoodTier } from '@shared/types';
import { useApp } from '../context/AppContext';
import { apiFetch } from '../lib/api';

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
    if (!window.confirm('Delete this entry permanently?')) return;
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
    <div className="space-y-8">
      <div className="flex items-baseline justify-between gap-4">
        <h1>{t(locale, 'nav.entries')}</h1>
        {entries.length > 0 && <span className="meta">{entries.length}</span>}
      </div>

      {/* Today's Goals Quick-Tick Strip */}
      {activeGoals.length > 0 && (
        <section aria-label="Today's goals" className="border-y border-[var(--border)] hc-border py-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">Today</h2>
            <span className="meta">
              {activeGoals.filter((g) => g.stats.completedToday).length}/{activeGoals.length}
            </span>
          </div>
          <div className="flex flex-wrap gap-2">
            {activeGoals.map((goal) => {
              const done = goal.stats.completedToday;
              return (
                <button
                  key={goal.id}
                  type="button"
                  onClick={() => handleQuickGoalTick(goal.id)}
                  className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-[4px] border text-sm transition cursor-pointer ${
                    done
                      ? 'border-[var(--accent)] bg-[var(--accent-subtle)] text-[var(--accent-ink)]'
                      : 'border-[var(--border)] bg-[var(--bg-canvas)] text-[var(--ink)] hover:border-[var(--border-strong)]'
                  }`}
                >
                  <span
                    style={{ backgroundColor: done ? goal.color : undefined }}
                    className={`w-4 h-4 rounded-[2px] border flex items-center justify-center text-xs font-mono leading-none ${
                      done
                        ? 'border-transparent text-white'
                        : 'border-[var(--border-strong)] text-transparent'
                    }`}
                    aria-hidden="true"
                  >
                    ✓
                  </span>
                  <span className="font-medium">{goal.title}</span>
                  <span className="meta">
                    {goal.stats.currentStreak}d · Lv {goal.stats.level}
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Search & Filters */}
      <div className="space-y-3">
        <div className="flex items-center gap-2">
          <input
            type="search"
            aria-label={t(locale, 'action.search')}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t(locale, 'action.search')}
            className="field flex-1"
          />
          <button
            type="button"
            onClick={() => setShowFilters((s) => !s)}
            aria-expanded={showFilters}
            className={activeFilterCount > 0 ? 'btn-primary shrink-0' : 'btn-secondary shrink-0'}
          >
            Filters{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}
          </button>
        </div>

        {showFilters && (
          <div className="border-y border-[var(--border)] hc-border py-4 space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="meta mr-1">Level</span>
              {TIER_ORDER.map((tier) => {
                const active = tierFilter === tier;
                return (
                  <button
                    key={tier}
                    type="button"
                    onClick={() => setTierFilter(active ? null : tier)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[4px] border text-xs font-medium cursor-pointer transition ${
                      active
                        ? 'border-[var(--ink)] bg-[var(--btn-primary-bg)] text-[var(--btn-primary-fg)]'
                        : 'border-[var(--border)] text-[var(--ink)] hover:border-[var(--border-strong)]'
                    }`}
                  >
                    <span
                      style={{ backgroundColor: tierColors[tier] }}
                      className="w-2 h-2 rounded-full shrink-0"
                      aria-hidden="true"
                    />
                    {tier}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Filter by activity"
                value={activityFilter}
                onChange={(e) => setActivityFilter(e.target.value)}
                className="field w-auto min-w-[160px]"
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
                className={`px-3 py-1.5 rounded-[4px] border text-xs font-medium cursor-pointer transition ${
                  hasPhotos
                    ? 'border-[var(--ink)] bg-[var(--btn-primary-bg)] text-[var(--btn-primary-fg)]'
                    : 'border-[var(--border)] text-[var(--ink)] hover:border-[var(--border-strong)]'
                }`}
              >
                Photos
              </button>
              <button
                type="button"
                onClick={() => setHasAudio((v) => !v)}
                className={`px-3 py-1.5 rounded-[4px] border text-xs font-medium cursor-pointer transition ${
                  hasAudio
                    ? 'border-[var(--ink)] bg-[var(--btn-primary-bg)] text-[var(--btn-primary-fg)]'
                    : 'border-[var(--border)] text-[var(--ink)] hover:border-[var(--border-strong)]'
                }`}
              >
                Voice
              </button>
              <button
                type="button"
                onClick={() => setHasNotes((v) => !v)}
                className={`px-3 py-1.5 rounded-[4px] border text-xs font-medium cursor-pointer transition ${
                  hasNotes
                    ? 'border-[var(--ink)] bg-[var(--btn-primary-bg)] text-[var(--btn-primary-fg)]'
                    : 'border-[var(--border)] text-[var(--ink)] hover:border-[var(--border-strong)]'
                }`}
              >
                Notes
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
                  className="btn-ghost text-xs ml-auto text-[var(--danger)]"
                >
                  Clear
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Entries Feed */}
      {loading ? (
        <p className="text-sm text-[var(--ink-secondary)] py-8">Loading…</p>
      ) : entries.length === 0 ? (
        <div className="border-t border-[var(--border)] pt-8 space-y-4">
          <p className="text-sm text-[var(--ink-secondary)]">No entries yet.</p>
          <button type="button" onClick={() => onNewEntry()} className="btn-primary">
            {t(locale, 'action.newEntry')}
          </button>
        </div>
      ) : (
        <div className="space-y-10">
          {groupedByMonth.map(([monthKey, monthEntries]) => {
            const [y, m] = monthKey.split('-').map(Number);
            const monthLabel = new Intl.DateTimeFormat(locale, {
              month: 'long',
              year: 'numeric',
              timeZone: 'UTC',
            }).format(new Date(Date.UTC(y, m - 1, 1)));

            return (
              <section key={monthKey} className="space-y-2">
                <div className="flex items-baseline justify-between border-b border-[var(--border)] hc-border pb-2">
                  <h2 className="capitalize">{monthLabel}</h2>
                  <span className="meta">{monthEntries.length}</span>
                </div>

                <div className="divide-y divide-[var(--border)]">
                  {monthEntries.map((entry) => {
                    const mood = moodMap.get(entry.moodId);
                    const color = mood ? tierColors[mood.tier] : '#737373';
                    const photos = entry.attachments.filter((a) => a.kind === 'photo');
                    const audios = entry.attachments.filter((a) => a.kind === 'audio');

                    return (
                      <article key={entry.id} className="py-5 space-y-3">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0 space-y-0.5">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span
                                style={{ backgroundColor: color }}
                                className="w-2.5 h-2.5 rounded-full shrink-0"
                                aria-hidden="true"
                              />
                              <span className="text-base leading-none" aria-hidden="true">
                                {mood?.emoji || '·'}
                              </span>
                              <span className="font-semibold text-[15px] text-[var(--ink)]">
                                {mood?.name || 'Mood'}
                              </span>
                              <span className="meta hidden sm:inline">
                                {formatDateDisplay(entry.entryDate, locale)} · {formatTimeDisplay(entry.entryTime, timeFormat)}
                              </span>
                            </div>
                            <div className="meta sm:hidden">
                              {formatDateDisplay(entry.entryDate, locale)} · {formatTimeDisplay(entry.entryTime, timeFormat)}
                            </div>
                          </div>

                          <div className="flex items-center gap-3 shrink-0 pt-0.5">
                            <button
                              type="button"
                              onClick={() => onEditEntry(entry)}
                              className="text-xs font-medium text-[var(--ink-secondary)] hover:text-[var(--ink)] cursor-pointer"
                            >
                              {t(locale, 'action.edit')}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDelete(entry.id)}
                              className="text-xs font-medium text-[var(--ink-secondary)] hover:text-[var(--danger)] cursor-pointer"
                            >
                              {t(locale, 'action.delete')}
                            </button>
                          </div>
                        </div>

                        {entry.activityIds.length > 0 && (
                          <div className="flex flex-wrap gap-1.5">
                            {entry.activityIds.map((aid) => {
                              const act = actMap.get(aid);
                              if (!act) return null;
                              return (
                                <span
                                  key={aid}
                                  className="px-2 py-0.5 rounded-[4px] bg-[var(--bg-subtle)] text-[var(--ink-secondary)] text-xs font-medium"
                                >
                                  {act.name}
                                </span>
                              );
                            })}
                          </div>
                        )}

                        {(entry.noteTitle || entry.noteMarkdown) && (
                          <div className="space-y-1.5 max-w-[68ch]">
                            {entry.noteTitle && <h3>{entry.noteTitle}</h3>}
                            {entry.noteMarkdown && (
                              <p className="text-[15px] text-[var(--ink)] whitespace-pre-wrap leading-[1.6]">
                                {entry.noteMarkdown}
                              </p>
                            )}
                          </div>
                        )}

                        {photos.length > 0 && (
                          <div className="grid grid-cols-3 sm:grid-cols-4 gap-2 pt-1">
                            {photos.map((photo) => (
                              <button
                                key={photo.id}
                                type="button"
                                onClick={() => setLightboxUrl(photo.url)}
                                className="aspect-square rounded-[4px] overflow-hidden border border-[var(--border)] cursor-pointer"
                              >
                                <img
                                  src={photo.url}
                                  alt={photo.filename}
                                  loading="lazy"
                                  className="w-full h-full object-cover"
                                />
                              </button>
                            ))}
                          </div>
                        )}

                        {audios.length > 0 && (
                          <div className="space-y-2 pt-1">
                            {audios.map((audio) => (
                              <div key={audio.id} className="space-y-1">
                                <audio controls src={audio.url} className="w-full max-w-md h-8" />
                                {audio.transcript && (
                                  <p className="text-xs text-[var(--ink-secondary)] max-w-[68ch]">
                                    {audio.transcript}
                                  </p>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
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
          className="fixed inset-0 z-50 bg-black/90 flex items-center justify-center p-6"
        >
          <button
            type="button"
            onClick={() => setLightboxUrl(null)}
            aria-label="Close image"
            className="absolute top-4 right-4 p-2 rounded-[4px] bg-white/15 text-white hover:bg-white/25 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
          <img src={lightboxUrl} alt="Full size" className="max-w-full max-h-[90vh] rounded-[4px] object-contain" />
        </div>
      )}
    </div>
  );
}
