import React, { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import { formatDateDisplay, formatTimeDisplay, getOrderedWeekdays } from '@shared/i18n';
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
  const [month, setMonth] = useState(today.getMonth() + 1); // 1..12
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
    <div className="space-y-5">
      <div className="hc-card rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5">
        <div className="flex items-center justify-between mb-4">
          <button
            type="button"
            onClick={() => shiftMonth(-1)}
            className="p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
          <h2 className="text-lg font-bold capitalize">{monthTitle}</h2>
          <button
            type="button"
            onClick={() => shiftMonth(1)}
            className="p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        </div>

        <div className="grid grid-cols-7 gap-1.5 text-center mb-2">
          {weekdays.map((wd) => (
            <div key={wd.index} className="text-[11px] font-bold uppercase text-slate-400 py-1">
              {wd.short}
            </div>
          ))}
        </div>

        <div className="grid grid-cols-7 gap-1.5">
          {Array.from({ length: leadingBlanks }).map((_, i) => (
            <div key={`blank-${i}`} />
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
                style={{
                  backgroundColor: color ? `${color}28` : undefined,
                  borderColor: isSelected ? color || '#10b981' : color ? `${color}66` : undefined,
                }}
                className={`aspect-square rounded-2xl border-2 flex flex-col items-center justify-center transition cursor-pointer ${
                  isSelected
                    ? 'ring-2 ring-emerald-500/40 scale-105'
                    : color
                      ? ''
                      : 'border-transparent hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <span className="text-xs font-semibold">{day}</span>
                {primaryEmoji && <span className="text-base leading-none mt-0.5">{primaryEmoji}</span>}
                {dayEntries.length > 1 && (
                  <span className="text-[9px] font-bold text-slate-500 dark:text-slate-300">
                    +{dayEntries.length - 1}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Selected Day Panel */}
      <div className="hc-card rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="font-bold text-base">{formatDateDisplay(selectedDate, locale)}</h3>
            <p className="text-xs text-slate-500">
              {selectedEntries.length} {selectedEntries.length === 1 ? 'entry' : 'entries'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNewEntry(selectedDate)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" /> Add for Day
          </button>
        </div>

        {selectedEntries.length === 0 ? (
          <p className="text-sm text-slate-500 py-4 text-center">No memories logged for this date.</p>
        ) : (
          <div className="space-y-2.5">
            {selectedEntries.map((entry) => {
              const mood = moodMap.get(entry.moodId);
              const color = mood ? tierColors[mood.tier] : '#94a3b8';
              return (
                <button
                  key={entry.id}
                  type="button"
                  onClick={() => onEditEntry(entry)}
                  className="w-full text-left p-3.5 rounded-2xl border border-slate-200 dark:border-slate-800 hover:border-emerald-400 flex items-start gap-3 transition cursor-pointer"
                >
                  <div
                    style={{ backgroundColor: `${color}22`, borderColor: color }}
                    className="w-10 h-10 rounded-xl border flex items-center justify-center text-xl shrink-0"
                  >
                    {mood?.emoji || '😐'}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between">
                      <span style={{ color }} className="font-bold text-sm">
                        {mood?.name}
                      </span>
                      <span className="text-xs text-slate-500">{formatTimeDisplay(entry.entryTime, timeFormat)}</span>
                    </div>
                    {entry.noteMarkdown && (
                      <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-2 mt-1">
                        {entry.noteMarkdown}
                      </p>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
