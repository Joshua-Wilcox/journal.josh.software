import React, { useEffect, useMemo, useState } from 'react';
import { X } from 'lucide-react';
import { TIER_ORDER } from '@shared/defaults';
import { getOrderedWeekdays, t } from '@shared/i18n';
import type { AnalyticsSummary, MoodTier, YearInPixelsData } from '@shared/types';
import { useApp } from '../context/AppContext';
import { apiFetch } from '../lib/api';
import { downloadYearInPixelsPng } from '../lib/yearInPixelsPng';

interface MoodDetailStats {
  mood: { id: string; tier: MoodTier; name: string; emoji: string };
  count: number;
  percentage: number;
  monthlyCounts: Array<{ month: string; count: number }>;
  topActivities: Array<{ activityId: string; name: string; icon: string; count: number }>;
}

const MONTHS_SHORT = ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'];

export function StatsView({ refreshSignal }: { refreshSignal: number }) {
  const { tierColors, settings, isDark } = useApp();
  const locale = settings?.locale || 'en';
  const weekStart = settings?.weekStart ?? 1;

  const [range, setRange] = useState<'30d' | '90d' | 'year' | 'all'>('30d');
  const [summary, setSummary] = useState<AnalyticsSummary | null>(null);
  const [pixelsYear, setPixelsYear] = useState(new Date().getFullYear());
  const [pixels, setPixels] = useState<YearInPixelsData | null>(null);
  const [moodDetail, setMoodDetail] = useState<MoodDetailStats | null>(null);
  const [hoveredPixel, setHoveredPixel] = useState<string | null>(null);

  const dateFilter = useMemo(() => {
    const today = new Date();
    const to = today.toISOString().slice(0, 10);
    if (range === 'all') return {};
    if (range === 'year') return { from: `${today.getFullYear()}-01-01`, to };
    const days = range === '30d' ? 30 : 90;
    const from = new Date(today.getTime() - days * 86400000).toISOString().slice(0, 10);
    return { from, to };
  }, [range]);

  useEffect(() => {
    const qs = new URLSearchParams();
    if (dateFilter.from) qs.set('from', dateFilter.from);
    if (dateFilter.to) qs.set('to', dateFilter.to);
    apiFetch<{ summary: AnalyticsSummary }>(`/api/analytics/summary?${qs.toString()}`)
      .then((res) => setSummary(res.summary))
      .catch(() => undefined);
  }, [dateFilter, refreshSignal]);

  useEffect(() => {
    apiFetch<{ pixels: YearInPixelsData }>(`/api/analytics/year-in-pixels?year=${pixelsYear}`)
      .then((res) => setPixels(res.pixels))
      .catch(() => undefined);
  }, [pixelsYear, refreshSignal]);

  const openMoodDetail = async (moodId: string) => {
    const qs = new URLSearchParams();
    if (dateFilter.from) qs.set('from', dateFilter.from);
    if (dateFilter.to) qs.set('to', dateFilter.to);
    const res = await apiFetch<{ stats: MoodDetailStats }>(`/api/analytics/mood/${moodId}?${qs.toString()}`);
    setMoodDetail(res.stats);
  };

  const orderedWeekdays = useMemo(() => getOrderedWeekdays(weekStart, locale), [weekStart, locale]);

  const trendPoints = summary?.dailyTrend.slice(-45) ?? [];
  const chartW = 600;
  const chartH = 180;
  const padX = 24;
  const padY = 18;
  const polylinePoints = trendPoints
    .map((pt, i) => {
      const x =
        trendPoints.length === 1
          ? chartW / 2
          : padX + (i / (trendPoints.length - 1)) * (chartW - padX * 2);
      const y = padY + ((5 - pt.avgTier) / 4) * (chartH - padY * 2);
      return `${x},${y}`;
    })
    .join(' ');

  return (
    <div className="space-y-10">
      {/* Header & Range Selector */}
      <div className="flex items-baseline justify-between flex-wrap gap-4">
        <h1>{t(locale, 'nav.stats')}</h1>
        <div className="inline-flex border border-[var(--border)] rounded-[4px] overflow-hidden">
          {([
            ['30d', '30d'],
            ['90d', '90d'],
            ['year', 'Year'],
            ['all', 'All'],
          ] as const).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setRange(id)}
              className={`px-3 py-1.5 text-xs font-medium border-r last:border-r-0 border-[var(--border)] transition cursor-pointer ${
                range === id
                  ? 'bg-[var(--btn-primary-bg)] text-[var(--btn-primary-fg)]'
                  : 'bg-[var(--bg-canvas)] text-[var(--ink-secondary)] hover:text-[var(--ink)]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 border-y border-[var(--border)] hc-border">
        <div className="py-4 pr-4 border-b sm:border-b-0 border-r border-[var(--border)]">
          <div className="meta">Entries</div>
          <div className="font-mono text-2xl font-medium tabular mt-1">{summary?.totalEntries ?? 0}</div>
        </div>
        <div className="py-4 px-4 border-b sm:border-b-0 sm:border-r border-[var(--border)]">
          <div className="meta">Average</div>
          <div className="font-mono text-2xl font-medium tabular mt-1">
            {summary?.avgTier ? `${summary.avgTier}/5` : '—'}
          </div>
        </div>
        <div className="py-4 pr-4 sm:px-4 border-r border-[var(--border)]">
          <div className="meta">Streak</div>
          <div className="font-mono text-2xl font-medium tabular mt-1">{summary?.currentStreak ?? 0}d</div>
        </div>
        <div className="py-4 pl-4">
          <div className="meta">Longest</div>
          <div className="font-mono text-2xl font-medium tabular mt-1">{summary?.longestStreak ?? 0}d</div>
        </div>
      </div>

      {/* Mood Trend Chart */}
      <section className="space-y-4">
        <h2>{t(locale, 'stats.moodChart')}</h2>
        {trendPoints.length === 0 ? (
          <p className="text-sm text-[var(--ink-secondary)]">No data in this range.</p>
        ) : (
          <div className="w-full overflow-x-auto">
            <svg viewBox={`0 0 ${chartW} ${chartH}`} className="w-full h-48" role="img" aria-label="Mood chart">
              {TIER_ORDER.map((tier) => {
                const y = padY + ((5 - tier) / 4) * (chartH - padY * 2);
                return (
                  <g key={tier}>
                    <line
                      x1={padX}
                      x2={chartW - padX}
                      y1={y}
                      y2={y}
                      stroke="var(--border)"
                      strokeDasharray="3 3"
                    />
                    <circle cx={10} cy={y} r={3.5} fill={tierColors[tier]} />
                  </g>
                );
              })}
              {trendPoints.length > 1 && (
                <polyline
                  fill="none"
                  stroke="var(--ink)"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  points={polylinePoints}
                />
              )}
              {trendPoints.map((pt, i) => {
                const x =
                  trendPoints.length === 1
                    ? chartW / 2
                    : padX + (i / (trendPoints.length - 1)) * (chartW - padX * 2);
                const y = padY + ((5 - pt.avgTier) / 4) * (chartH - padY * 2);
                return (
                  <circle
                    key={pt.date}
                    cx={x}
                    cy={y}
                    r={4.5}
                    fill={tierColors[pt.primaryTier]}
                    stroke="var(--bg-canvas)"
                    strokeWidth="2"
                  >
                    <title>{`${pt.date}: ${pt.avgTier}/5 (${pt.entryCount})`}</title>
                  </circle>
                );
              })}
            </svg>
          </div>
        )}
      </section>

      {/* Mood Count & Weekday Averages */}
      <div className="grid md:grid-cols-2 gap-10 border-t border-[var(--border)] hc-border pt-8">
        <section className="space-y-4">
          <h2>{t(locale, 'stats.moodCount')}</h2>
          {!summary?.moodCounts.length ? (
            <p className="text-sm text-[var(--ink-secondary)]">No data.</p>
          ) : (
            <div className="space-y-2">
              {summary.moodCounts.map((m) => (
                <button
                  key={m.moodId}
                  type="button"
                  onClick={() => openMoodDetail(m.moodId)}
                  className="w-full text-left space-y-1.5 py-2 px-2 -mx-2 rounded-[4px] hover:bg-[var(--bg-subtle)] transition cursor-pointer"
                >
                  <div className="flex items-center justify-between text-sm">
                    <span className="flex items-center gap-2 font-medium">
                      <span
                        style={{ backgroundColor: tierColors[m.tier] }}
                        className="w-2 h-2 rounded-full shrink-0"
                        aria-hidden="true"
                      />
                      <span>{m.emoji}</span>
                      <span>{m.name}</span>
                    </span>
                    <span className="meta">
                      {m.count} ({m.percentage}%)
                    </span>
                  </div>
                  <div className="h-1.5 rounded-[2px] bg-[var(--bg-subtle)] overflow-hidden">
                    <div
                      style={{ width: `${m.percentage}%`, backgroundColor: tierColors[m.tier] }}
                      className="h-full rounded-[2px]"
                    />
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>

        <section className="space-y-4">
          <h2>By weekday</h2>
          <div className="grid grid-cols-7 gap-2 items-end h-44 pt-2">
            {orderedWeekdays.map((wd) => {
              const rec = summary?.dayOfWeekAvg.find((d) => d.day === wd.index);
              const avg = rec?.avgTier || 0;
              const pct = avg ? Math.round((avg / 5) * 100) : 4;
              const color = avg ? tierColors[Math.max(1, Math.min(5, Math.round(avg))) as MoodTier] : 'var(--border)';
              return (
                <div key={wd.index} className="flex flex-col items-center gap-1.5 h-full justify-end">
                  <span className="meta">{avg ? avg.toFixed(1) : '—'}</span>
                  <div className="w-full bg-[var(--bg-subtle)] rounded-[2px] h-28 flex items-end overflow-hidden">
                    <div
                      style={{ height: `${pct}%`, backgroundColor: color }}
                      className="w-full rounded-t-[2px]"
                    />
                  </div>
                  <span className="text-xs font-medium text-[var(--ink-secondary)]">{wd.short}</span>
                </div>
              );
            })}
          </div>
        </section>
      </div>

      {/* Activity Correlations */}
      <section className="space-y-4 border-t border-[var(--border)] hc-border pt-8">
        <h2>{t(locale, 'stats.correlations')}</h2>
        {!summary?.activityCorrelations.length ? (
          <p className="text-sm text-[var(--ink-secondary)]">No activity data.</p>
        ) : (
          <div className="grid sm:grid-cols-2 gap-x-8">
            {summary.activityCorrelations.slice(0, 12).map((corr) => {
              const positive = corr.moodDelta >= 0;
              return (
                <div key={corr.activityId} className="py-3.5 border-b border-[var(--border)] space-y-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="font-medium text-sm truncate">{corr.name}</span>
                    <span
                      className={`font-mono text-xs font-medium tabular shrink-0 ${
                        positive ? 'text-[var(--accent)]' : 'text-[var(--danger)]'
                      }`}
                    >
                      {positive ? '+' : ''}
                      {corr.moodDelta.toFixed(2)}
                    </span>
                  </div>
                  <div className="meta">
                    {corr.count}x · avg {corr.avgMoodWith}/5
                  </div>
                  {corr.coOccurring.length > 0 && (
                    <div className="text-xs text-[var(--ink-secondary)] truncate">
                      With: {corr.coOccurring.slice(0, 3).map((c) => `${c.name} (${c.count})`).join(', ')}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Year in Pixels */}
      <section className="space-y-4 border-t border-[var(--border)] hc-border pt-8">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div className="flex items-center gap-3">
            <h2>{t(locale, 'stats.yearInPixels')}</h2>
            <div className="inline-flex items-center gap-2">
              <button
                type="button"
                onClick={() => setPixelsYear((y) => y - 1)}
                aria-label="Previous year"
                className="btn-ghost py-1 px-2 text-xs"
              >
                Prev
              </button>
              <span className="font-mono text-sm font-medium tabular">{pixelsYear}</span>
              <button
                type="button"
                onClick={() => setPixelsYear((y) => y + 1)}
                aria-label="Next year"
                className="btn-ghost py-1 px-2 text-xs"
              >
                Next
              </button>
            </div>
          </div>

          <button
            type="button"
            disabled={!pixels}
            onClick={() => pixels && downloadYearInPixelsPng(pixels, tierColors, isDark)}
            className="btn-secondary py-1.5 px-3 text-xs"
          >
            Export PNG
          </button>
        </div>

        <div className="overflow-x-auto">
          <div className="inline-block min-w-full">
            <div className="grid grid-cols-[28px_repeat(12,minmax(16px,1fr))] gap-1 items-center mb-1.5">
              <div />
              {MONTHS_SHORT.map((m, i) => (
                <div key={i} className="meta text-center">
                  {m}
                </div>
              ))}
            </div>
            <div className="space-y-1">
              {Array.from({ length: 31 }).map((_, di) => {
                const day = di + 1;
                return (
                  <div key={day} className="grid grid-cols-[28px_repeat(12,minmax(16px,1fr))] gap-1 items-center">
                    <span className="meta text-right pr-1.5">{day}</span>
                    {Array.from({ length: 12 }).map((__, mi) => {
                      const month = mi + 1;
                      const maxDays = new Date(Date.UTC(pixelsYear, month, 0)).getUTCDate();
                      if (day > maxDays) return <div key={mi} className="h-4" />;
                      const iso = `${pixelsYear}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
                      const info = pixels?.days[iso];
                      return (
                        <div
                          key={mi}
                          onMouseEnter={() =>
                            setHoveredPixel(
                              info ? `${iso} · ${info.avgTier}/5 (${info.count})` : `${iso} · no entries`
                            )
                          }
                          style={{ backgroundColor: info ? tierColors[info.primaryTier] : undefined }}
                          className={`h-4 rounded-[2px] ${info ? '' : 'bg-[var(--bg-subtle)]'}`}
                        />
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
        {hoveredPixel && <div className="meta">{hoveredPixel}</div>}
      </section>

      {/* Achievements */}
      {summary && (
        <section className="space-y-4 border-t border-[var(--border)] hc-border pt-8">
          <h2>{t(locale, 'stats.achievements')}</h2>
          <div className="grid sm:grid-cols-3 gap-x-6 gap-y-5">
            {summary.achievements.map((ach) => (
              <div key={ach.id} className="border-t border-[var(--border)] pt-3 space-y-2">
                <div className="flex items-baseline justify-between gap-2">
                  <h3 className={ach.unlocked ? 'text-[var(--ink)]' : 'text-[var(--ink-secondary)]'}>
                    {ach.title}
                  </h3>
                  <span className="meta">
                    {ach.progress}/{ach.target}
                  </span>
                </div>
                <p className="text-xs text-[var(--ink-secondary)]">{ach.description}</p>
                <div className="h-1 rounded-[2px] bg-[var(--bg-subtle)] overflow-hidden">
                  <div
                    style={{ width: `${Math.min(100, Math.round((ach.progress / ach.target) * 100))}%` }}
                    className={`h-full ${ach.unlocked ? 'bg-[var(--accent)]' : 'bg-[var(--ink-secondary)]'}`}
                  />
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Per-Mood Detail Stats Modal */}
      {moodDetail && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={moodDetail.mood.name}
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
        >
          <div className="w-full max-w-md rounded-[6px] bg-[var(--bg-canvas)] border border-[var(--border)] hc-border p-6 space-y-5">
            <div className="flex items-start justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="text-xl">{moodDetail.mood.emoji}</span>
                  <h2>{moodDetail.mood.name}</h2>
                </div>
                <p className="meta">
                  {moodDetail.count} entries ({moodDetail.percentage}%)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMoodDetail(null)}
                aria-label="Close"
                className="btn-ghost p-1.5"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2.5 border-t border-[var(--border)] pt-4">
              <h3>Top activities</h3>
              {moodDetail.topActivities.length === 0 ? (
                <p className="text-sm text-[var(--ink-secondary)]">No linked activities.</p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {moodDetail.topActivities.map((a) => (
                    <span
                      key={a.activityId}
                      className="px-2.5 py-1 rounded-[4px] bg-[var(--bg-subtle)] text-xs font-medium text-[var(--ink)]"
                    >
                      {a.name} ({a.count})
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
