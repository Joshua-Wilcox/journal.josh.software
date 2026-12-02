import React, { useEffect, useMemo, useState } from 'react';
import { formatDateDisplay, formatTimeDisplay, getOrderedWeekdays, t } from '@shared/i18n';
import type { Entry, MoodTier } from '@shared/types';
import { useApp } from '../context/AppContext';
import { apiFetch } from '../lib/api';

interface CalendarViewProps {
  refreshSignal: number;
  onEditEntry: (entry: Entry) => void;
  onNewEntry: (defaultDate?: string) => void;
}

export function CalendarView({ refreshSignal, onEditEntry, onNewEntry }: CalendarViewProps) {
  const { moods, tierColors, settings } = useApp();
  const locale = settings?.locale || 'en';
  const weekStart = settings?.weekStart ?? 1;
  const timeFormat = settings?.timeFormat || '24h';

  const today = new Date();
  const [year, setYear] = useState(today.getFullYear());
  const [month, setMonth] = useState(today.getMonth() + 1);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [selectedDate, setSelectedDate] = useState<string>(
    `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`
  );

  const moodMap = useMemo(() => new Map(moods.map((m) => [m.id, m])), [moods]);

  useEffect(() => {
    const from = `${year}-${String(month).padStart(2, '0')}-01`;
    const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const to = `${year}-${String(month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
    apiFetch<{ entries: Entry[] }>(`/api/entries?from=${from}&to=${to}&limit=500`)
      .then((res) => setEntries(res.entries))
      .catch(() => undefined);
  }, [year, month, refreshSignal]);

  const byDate = useMemo(() => {
    const map = new Map<string, Entry[]>();
    for (const e of entries) {
      const arr = map.get(e.entryDate) ?? [];
      arr.push(e);
      map.set(e.entryDate, arr);
    }
    return map;
  }, [entries]);

  const weekdays = useMemo(() => getOrderedWeekdays(weekStart, locale), [weekStart, locale]);
  const firstDow = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const leadingBlanks = (firstDow - weekStart + 7) % 7;
  const trailingBlanks = (7 - ((leadingBlanks + daysInMonth) % 7)) % 7;

  const monthTitle = new Intl.DateTimeFormat(locale, {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(year, month - 1, 1)));

  const shiftMonth = (delta: number) => {
    let nextM = month + delta;
    let nextY = year;
    if (nextM < 1) {
      nextM = 12;
      nextY--;
    } else if (nextM > 12) {
      nextM = 1;
      nextY++;
    }
    setYear(nextY);
    setMonth(nextM);
  };

  const selectedEntries = byDate.get(selectedDate) ?? [];

  return (
    <div className="space-y-8">
      <div className="flex items-baseline justify-between gap-4 flex-wrap">
        <h1 className="capitalize">{monthTitle}</h1>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => shiftMonth(-1)}
            aria-label="Previous month"
            className="btn-secondary py-1.5 px-3 text-xs"
          >
            Prev
          </button>
          <button
            type="button"
            onClick={() => shiftMonth(1)}
            aria-label="Next month"
            className="btn-secondary py-1.5 px-3 text-xs"
          >
            Next
          </button>
        </div>
      </div>

      {/* Calendar Grid */}
      <div>
        <div className="grid grid-cols-7 pb-2">
          {weekdays.map((wd) => (
            <div key={wd.index} className="meta text-center">
              {wd.short}
            </div>
          ))}
        </div>

        <div className="grid grid-cols-7 border-t border-l border-[var(--border)] hc-border">
          {Array.from({ length: leadingBlanks }).map((_, i) => (
            <div
              key={`blank-${i}`}
              className="aspect-square border-r border-b border-[var(--border)] bg-[var(--bg-subtle)]/40"
            />
          ))}

          {Array.from({ length: daysInMonth }).map((_, i) => {
            const day = i + 1;
            const iso = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
            const dayEntries = byDate.get(iso) ?? [];
            const avgTier =
              dayEntries.length > 0
                ? (Math.round(
                    dayEntries.reduce((s, e) => s + (moodMap.get(e.moodId)?.tier ?? 3), 0) / dayEntries.length
                  ) as MoodTier)
                : null;
            const color = avgTier ? tierColors[avgTier] : undefined;
            const isSelected = iso === selectedDate;
            const primaryEmoji = dayEntries[0] ? moodMap.get(dayEntries[0].moodId)?.emoji : null;

            return (
              <button
                key={iso}
                type="button"
                onClick={() => setSelectedDate(iso)}
                aria-pressed={isSelected}
                className={`relative aspect-square p-1.5 sm:p-2 border-r border-b border-[var(--border)] flex flex-col items-start justify-between text-left transition cursor-pointer ${
                  isSelected
                    ? 'bg-[var(--bg-subtle)] outline-2 -outline-offset-2 outline-[var(--ink)] z-10'
                    : 'bg-[var(--bg-canvas)] hover:bg-[var(--bg-subtle)]'
                }`}
              >
                <div className="w-full flex items-center justify-between">
                  <span className="font-mono text-xs tabular text-[var(--ink)]">{day}</span>
                  {color && (
                    <span
                      style={{ backgroundColor: color }}
                      className="w-2 h-2 rounded-full shrink-0"
                      aria-hidden="true"
                    />
                  )}
                </div>
                <div className="w-full flex items-baseline justify-between">
                  {primaryEmoji ? (
                    <span className="text-sm leading-none">{primaryEmoji}</span>
                  ) : (
                    <span />
                  )}
                  {dayEntries.length > 1 && (
                    <span className="font-mono text-xs text-[var(--ink-secondary)]">+{dayEntries.length - 1}</span>
                  )}
                </div>
              </button>
            );
          })}

          {Array.from({ length: trailingBlanks }).map((_, i) => (
            <div
              key={`trail-${i}`}
              className="aspect-square border-r border-b border-[var(--border)] bg-[var(--bg-subtle)]/40"
            />
          ))}
        </div>
      </div>

      {/* Selected Day Entries */}
      <section className="space-y-4 border-t border-[var(--border)] hc-border pt-6">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-baseline gap-3">
            <h2>{formatDateDisplay(selectedDate, locale)}</h2>
            <span className="meta">{selectedEntries.length}</span>
          </div>
          <button
            type="button"
            onClick={() => onNewEntry(selectedDate)}
            className="btn-secondary py-1.5 px-3 text-xs"
          >
            {t(locale, 'action.newEntry')}
          </button>
        </div>

        {selectedEntries.length === 0 ? (
          <p className="text-sm text-[var(--ink-secondary)]">No entries for this day.</p>
        ) : (
          <div className="divide-y divide-[var(--border)]">
            {selectedEntries.map((entry) => {
              const mood = moodMap.get(entry.moodId);
              const color = mood ? tierColors[mood.tier] : '#737373';
              return (
                <button
                  key={entry.id}
                  type="button"
                  onClick={() => onEditEntry(entry)}
                  className="w-full text-left py-4 hover:bg-[var(--bg-subtle)] px-2 -mx-2 rounded-[4px] transition cursor-pointer space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span
                        style={{ backgroundColor: color }}
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        aria-hidden="true"
                      />
                      <span className="text-base leading-none">{mood?.emoji || '·'}</span>
                      <span className="font-semibold text-sm text-[var(--ink)]">{mood?.name}</span>
                    </div>
                    <span className="meta">{formatTimeDisplay(entry.entryTime, timeFormat)}</span>
                  </div>
                  {entry.noteMarkdown && (
                    <p className="text-sm text-[var(--ink-secondary)] line-clamp-2 max-w-[68ch]">
                      {entry.noteMarkdown}
                    </p>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
