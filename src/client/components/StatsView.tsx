import React, { useEffect, useMemo, useState } from 'react';
import { Download, Flame, Award, TrendingUp, TrendingDown, X, ChevronLeft, ChevronRight } from 'lucide-react';
import { TIER_ORDER } from '@shared/defaults';
import { getOrderedWeekdays, t } from '@shared/i18n';
import type { AnalyticsSummary, MoodTier, YearInPixelsData } from '@shared/types';
import { useApp } from '../context/AppContext';
import { apiFetch } from '../lib/api';
import { downloadYearInPixelsPng } from '../lib/yearInPixelsPng';
import { DynamicIcon } from './Icon';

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

  // SVG Mood Trend chart geometry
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
    <div className="space-y-6">
      {/* Range Selector */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <h1 className="text-xl font-bold">{t(locale, 'nav.stats')}</h1>
        <div className="inline-flex p-1 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          {([
            ['30d', '30 Days'],
            ['90d', '90 Days'],
            ['year', 'This Year'],
            ['all', 'All Time'],
          ] as const).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setRange(id)}
              className={`px-3 py-1 rounded-lg text-xs font-semibold transition cursor-pointer ${
                range === id
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="hc-card p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="text-xs text-slate-500">Entries</div>
          <div className="text-2xl font-bold mt-1">{summary?.totalEntries ?? 0}</div>
        </div>
        <div className="hc-card p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="text-xs text-slate-500">Average Mood</div>
          <div className="text-2xl font-bold mt-1">{summary?.avgTier ? `${summary.avgTier}/5` : '—'}</div>
        </div>
        <div className="hc-card p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="text-xs text-slate-500 flex items-center gap-1">
            <Flame className="w-3.5 h-3.5 text-amber-500" /> Current Streak
          </div>
          <div className="text-2xl font-bold mt-1">{summary?.currentStreak ?? 0}d</div>
        </div>
        <div className="hc-card p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="text-xs text-slate-500">Longest Streak</div>
          <div className="text-2xl font-bold mt-1">{summary?.longestStreak ?? 0}d</div>
        </div>
      </div>

      {/* Mood Trend Chart */}
      <div className="hc-card rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-3">
        <h2 className="font-bold text-base">{t(locale, 'stats.moodChart')}</h2>
        {trendPoints.length === 0 ? (
          <p className="text-sm text-slate-500 py-8 text-center">Log entries to see your mood line chart.</p>
        ) : (
          <div className="w-full overflow-x-auto">
            <svg viewBox={`0 0 ${chartW} ${chartH}`} className="w-full h-48">
              {TIER_ORDER.map((tier) => {
                const y = padY + ((5 - tier) / 4) * (chartH - padY * 2);
                return (
                  <g key={tier}>
                    <line
                      x1={padX}
                      x2={chartW - padX}
                      y1={y}
                      y2={y}
                      stroke="currentColor"
                      className="text-slate-200 dark:text-slate-800"
                      strokeDasharray="4 4"
                    />
                    <circle cx={10} cy={y} r={4} fill={tierColors[tier]} />
                  </g>
                );
              })}
              {trendPoints.length > 1 && (
                <polyline
                  fill="none"
                  stroke="#10b981"
                  strokeWidth="3"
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
                    r={5}
                    fill={tierColors[pt.primaryTier]}
                    stroke={isDark ? '#0f172a' : '#ffffff'}
                    strokeWidth="2"
                  >
                    <title>{`${pt.date}: ${pt.avgTier}/5 (${pt.entryCount} entries)`}</title>
                  </circle>
                );
              })}
            </svg>
          </div>
        )}
      </div>

      {/* Mood Count (Clickable for Per-Mood Stats!) + Average by Day of Week */}
      <div className="grid md:grid-cols-2 gap-5">
        <div className="hc-card rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-bold text-base">{t(locale, 'stats.moodCount')}</h2>
            <span className="text-[11px] text-slate-500">Tap a mood for detail stats</span>
          </div>
          {!summary?.moodCounts.length ? (
            <p className="text-sm text-slate-500 py-6 text-center">No mood data yet.</p>
          ) : (
            <div className="space-y-2.5">
              {summary.moodCounts.map((m) => (
                <button
                  key={m.moodId}
                  type="button"
                  onClick={() => openMoodDetail(m.moodId)}
                  className="w-full text-left space-y-1 p-2 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800/60 transition cursor-pointer"
                >
                  <div className="flex items-center justify-between text-xs font-semibold">
                    <span className="flex items-center gap-1.5">
                      <span className="text-base">{m.emoji}</span> {m.name}
                    </span>
                    <span className="text-slate-500">
                      {m.count} ({m.percentage}%)
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div
                      style={{ width: `${m.percentage}%`, backgroundColor: tierColors[m.tier] }}
                      className="h-full rounded-full transition-all"
                    />
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="hc-card rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-3">
          <h2 className="font-bold text-base">Average Mood by Weekday</h2>
          <div className="grid grid-cols-7 gap-2 items-end h-44 pt-4">
            {orderedWeekdays.map((wd) => {
              const rec = summary?.dayOfWeekAvg.find((d) => d.day === wd.index);
              const avg = rec?.avgTier || 0;
              const pct = avg ? Math.round((avg / 5) * 100) : 4;
              const color = avg ? tierColors[Math.max(1, Math.min(5, Math.round(avg))) as MoodTier] : '#cbd5e1';
              return (
                <div key={wd.index} className="flex flex-col items-center gap-1.5 h-full justify-end">
                  <span className="text-[10px] font-bold text-slate-500">{avg ? avg.toFixed(1) : '—'}</span>
                  <div className="w-full bg-slate-100 dark:bg-slate-800 rounded-xl h-28 flex items-end overflow-hidden">
                    <div
                      style={{ height: `${pct}%`, backgroundColor: color }}
                      className="w-full rounded-t-xl transition-all"
                    />
                  </div>
                  <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">{wd.short}</span>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Activity-Mood Correlations */}
      <div className="hc-card rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-3">
        <div>
          <h2 className="font-bold text-base">{t(locale, 'stats.correlations')}</h2>
          <p className="text-xs text-slate-500">
            How your average mood shifts when an activity is present vs. absent, plus top co-occurring tags.
          </p>
        </div>
        {!summary?.activityCorrelations.length ? (
          <p className="text-sm text-slate-500 py-6 text-center">Tag activities on entries to unlock correlations.</p>
        ) : (
          <div className="grid sm:grid-cols-2 gap-3">
            {summary.activityCorrelations.slice(0, 12).map((corr) => {
              const positive = corr.moodDelta >= 0;
              return (
                <div
                  key={corr.activityId}
                  className="p-3.5 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <div className="w-8 h-8 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center shrink-0">
                        <DynamicIcon name={corr.icon} className="w-4 h-4 text-emerald-500" />
                      </div>
                      <div className="min-w-0">
                        <div className="font-semibold text-sm truncate">{corr.name}</div>
                        <div className="text-[11px] text-slate-500">
                          {corr.count}x · avg {corr.avgMoodWith}/5
                        </div>
                      </div>
                    </div>
                    <span
                      className={`inline-flex items-center gap-0.5 px-2 py-1 rounded-lg text-xs font-bold ${
                        positive
                          ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                          : 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300'
                      }`}
                    >
                      {positive ? <TrendingUp className="w-3.5 h-3.5" /> : <TrendingDown className="w-3.5 h-3.5" />}
                      {positive ? '+' : ''}
                      {corr.moodDelta.toFixed(2)}
                    </span>
                  </div>
                  {corr.coOccurring.length > 0 && (
                    <div className="text-[11px] text-slate-500 truncate">
                      Often together: {corr.coOccurring.slice(0, 3).map((c) => `${c.name} (${c.count})`).join(', ')}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Year in Pixels + PNG Export */}
      <div className="hc-card rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2">
            <h2 className="font-bold text-base">{t(locale, 'stats.yearInPixels')}</h2>
            <div className="inline-flex items-center gap-1 ml-2">
              <button
                type="button"
                onClick={() => setPixelsYear((y) => y - 1)}
                className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="text-sm font-bold">{pixelsYear}</span>
              <button
                type="button"
                onClick={() => setPixelsYear((y) => y + 1)}
                className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          <button
            type="button"
            disabled={!pixels}
            onClick={() => pixels && downloadYearInPixelsPng(pixels, tierColors, isDark)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-semibold cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" /> Export PNG
          </button>
        </div>

        <div className="overflow-x-auto">
          <div className="inline-block min-w-full">
            <div className="grid grid-cols-[24px_repeat(12,minmax(16px,1fr))] gap-1 items-center mb-1">
              <div />
              {MONTHS_SHORT.map((m, i) => (
                <div key={i} className="text-[10px] font-bold text-center text-slate-400">
                  {m}
                </div>
              ))}
            </div>
            <div className="space-y-1">
              {Array.from({ length: 31 }).map((_, di) => {
                const day = di + 1;
                return (
                  <div key={day} className="grid grid-cols-[24px_repeat(12,minmax(16px,1fr))] gap-1 items-center">
                    <span className="text-[10px] text-slate-400 text-right pr-1">{day}</span>
                    {Array.from({ length: 12 }).map((__, mi) => {
                      const month = mi + 1;
                      const maxDays = new Date(Date.UTC(pixelsYear, month, 0)).getUTCDate();
                      if (day > maxDays) return <div key={mi} className="h-4" />;
                      const iso = `${pixelsYear}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
                      const info = pixels?.days[iso];
                      return (
                        <div
                          key={mi}
                          onMouseEnter={() => setHoveredPixel(info ? `${iso} — avg ${info.avgTier}/5 (${info.count} entries)` : `${iso} — no entries`)}
                          style={{ backgroundColor: info ? tierColors[info.primaryTier] : undefined }}
                          className={`h-4 rounded-sm transition ${
                            info ? '' : 'bg-slate-100 dark:bg-slate-800'
                          }`}
                        />
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
        {hoveredPixel && <div className="text-xs text-slate-500 text-center">{hoveredPixel}</div>}
      </div>

      {/* Achievements */}
      {summary && (
        <div className="hc-card rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-3">
          <h2 className="font-bold text-base flex items-center gap-2">
            <Award className="w-5 h-5 text-amber-500" /> {t(locale, 'stats.achievements')}
          </h2>
          <div className="grid sm:grid-cols-3 gap-3">
            {summary.achievements.map((ach) => (
              <div
                key={ach.id}
                className={`p-3.5 rounded-2xl border ${
                  ach.unlocked
                    ? 'border-amber-300 dark:border-amber-700 bg-amber-50/50 dark:bg-amber-950/20'
                    : 'border-slate-200 dark:border-slate-800 opacity-75'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <div
                    className={`w-9 h-9 rounded-xl flex items-center justify-center ${
                      ach.unlocked ? 'bg-amber-500 text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-400'
                    }`}
                  >
                    <DynamicIcon name={ach.icon} className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="text-xs font-bold">{ach.title}</div>
                    <div className="text-[11px] text-slate-500">{ach.description}</div>
                  </div>
                </div>
                <div className="mt-2.5 h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                  <div
                    style={{ width: `${Math.round((ach.progress / ach.target) * 100)}%` }}
                    className="h-full bg-amber-500 rounded-full"
                  />
                </div>
                <div className="mt-1 text-[10px] font-semibold text-slate-500 text-right">
                  {ach.progress}/{ach.target}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Per-Mood Detail Stats Modal */}
      {moodDetail && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="hc-card w-full max-w-md rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <span className="text-3xl">{moodDetail.mood.emoji}</span>
                <div>
                  <h3 className="font-bold text-lg">{moodDetail.mood.name}</h3>
                  <p className="text-xs text-slate-500">
                    {moodDetail.count} entries ({moodDetail.percentage}% of all logs)
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMoodDetail(null)}
                className="p-2 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>
              <h4 className="text-xs font-bold uppercase text-slate-500 mb-2">Top Activities during {moodDetail.mood.name}</h4>
              {moodDetail.topActivities.length === 0 ? (
                <p className="text-xs text-slate-500">No activities linked to this mood yet.</p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {moodDetail.topActivities.map((a) => (
                    <span
                      key={a.activityId}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-medium"
                    >
                      <DynamicIcon name={a.icon} className="w-3.5 h-3.5 text-emerald-500" />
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
