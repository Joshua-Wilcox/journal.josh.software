import React, { useState } from 'react';
import { Download, Upload, FileText, Database, Trash2, AlertTriangle } from 'lucide-react';
import type { Entry } from '@shared/types';
import { useApp } from '../../context/AppContext';
import { apiFetch } from '../../lib/api';
import { generateJournalPdf } from '../../lib/pdfExport';

type PdfPeriod = '7d' | '30d' | 'last_week' | 'last_month' | 'all';

function resolvePeriodRange(period: PdfPeriod): { from?: string; to?: string; label: string } {
  const now = new Date();
  const to = now.toISOString().slice(0, 10);
  if (period === 'all') return { label: 'All Time' };
  if (period === '7d') {
    const from = new Date(now.getTime() - 7 * 86400000).toISOString().slice(0, 10);
    return { from, to, label: 'Last 7 Days' };
  }
  if (period === '30d') {
    const from = new Date(now.getTime() - 30 * 86400000).toISOString().slice(0, 10);
    return { from, to, label: 'Last 30 Days' };
  }
  if (period === 'last_week') {
    const from = new Date(now.getTime() - 14 * 86400000).toISOString().slice(0, 10);
    const end = new Date(now.getTime() - 7 * 86400000).toISOString().slice(0, 10);
    return { from, to: end, label: 'Last Week' };
  }
  // last_month
  const firstOfThisMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const lastOfPrev = new Date(firstOfThisMonth.getTime() - 86400000);
  const firstOfPrev = new Date(Date.UTC(lastOfPrev.getUTCFullYear(), lastOfPrev.getUTCMonth(), 1));
  return {
    from: firstOfPrev.toISOString().slice(0, 10),
    to: lastOfPrev.toISOString().slice(0, 10),
    label: 'Last Month',
  };
}

export function PortabilitySettings() {
  const { user, settings, moods, activities, refreshBootstrap, logout, showToast } = useApp();
  const [pdfPeriod, setPdfPeriod] = useState<PdfPeriod>('30d');
  const [showCounts, setShowCounts] = useState(true);
  const [includePhotos, setIncludePhotos] = useState(true);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [importResult, setImportResult] = useState<string | null>(null);

  const handleExportPdf = async () => {
    setExportingPdf(true);
    try {
      const range = resolvePeriodRange(pdfPeriod);
      const qs = new URLSearchParams({ limit: '500' });
      if (range.from) qs.set('from', range.from);
      if (range.to) qs.set('to', range.to);
      const { entries } = await apiFetch<{ entries: Entry[] }>(`/api/entries?${qs.toString()}`);
      await generateJournalPdf({
        entries,
        moods,
        activities,
        periodLabel: range.label,
        showCounts,
        includePhotos,
        timeFormat: settings?.timeFormat || '24h',
        displayName: user?.displayName || 'Journal',
      });
      showToast('PDF downloaded');
    } finally {
      setExportingPdf(false);
    }
  };

  const handleImportDaylioCsv = async (file: File | null) => {
    if (!file) return;
    const csv = await file.text();
    const res = await apiFetch<{
      importedCount: number;
      skippedDuplicates: number;
      createdMoods: number;
      createdActivities: number;
    }>('/api/import/daylio-csv', {
      method: 'POST',
      body: JSON.stringify({ csv }),
    });
    setImportResult(
      `Imported ${res.importedCount} entries (${res.skippedDuplicates} duplicates skipped, ${res.createdMoods} moods & ${res.createdActivities} activities added).`
    );
    showToast(`Imported ${res.importedCount} Daylio entries`);
    await refreshBootstrap();
  };

  const handleRestoreBackup = async (file: File | null) => {
    if (!file) return;
    if (!window.confirm('Restoring a backup replaces your current entries, moods, activities, and goals. Continue?')) {
      return;
    }
    const text = await file.text();
    const json = JSON.parse(text);
    const res = await apiFetch<{ entriesRestored: number; moodsRestored: number; goalsRestored: number }>(
      '/api/backup/restore',
      { method: 'POST', body: JSON.stringify(json) }
    );
    showToast(`Backup restored (${res.entriesRestored} entries, ${res.goalsRestored} goals)`);
    await refreshBootstrap();
  };

  const handleClearData = async () => {
    if (
      !window.confirm(
        'Clear ALL entries, photos, goals, and custom moods/activities? Your account and MCP tokens stay intact and default moods/activities will be restored.'
      )
    ) {
      return;
    }
    await apiFetch('/api/account/clear-data', { method: 'POST' });
    showToast('All journal data cleared');
    await refreshBootstrap();
  };

  const handleDeleteAccount = async () => {
    const confirmEmail = window.prompt(
      `This permanently deletes your account and all journal entries/media on Cloudflare D1 & R2. Type "${user?.email}" to confirm:`
    );
    if (confirmEmail !== user?.email) return;
    await apiFetch('/api/account', { method: 'DELETE' });
    await logout();
  };

  return (
    <div className="space-y-5">
      {/* Export PDF (Daylio KB parity: period, show counts, include photos) */}
      <div className="hc-card p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
        <div className="flex items-center gap-2">
          <FileText className="w-4 h-4 text-rose-500" />
          <h3 className="font-bold text-sm">Export PDF</h3>
        </div>
        <p className="text-xs text-slate-500">
          Ideal for sharing with doctors, therapists, or printing your diary.
        </p>

        <div className="grid sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-500 mb-1">Period</label>
            <select
              value={pdfPeriod}
              onChange={(e) => setPdfPeriod(e.target.value as PdfPeriod)}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm"
            >
              <option value="7d">Last 7 Days</option>
              <option value="30d">Last 30 Days</option>
              <option value="last_week">Last Week</option>
              <option value="last_month">Last Month</option>
              <option value="all">All Time</option>
            </select>
          </div>
          <div className="flex flex-col justify-center gap-2 text-xs">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={showCounts}
                onChange={(e) => setShowCounts(e.target.checked)}
                className="accent-emerald-600"
              />
              <span>Show counts table (moods & activities at top)</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={includePhotos}
                onChange={(e) => setIncludePhotos(e.target.checked)}
                className="accent-emerald-600"
              />
              <span>Include photos in PDF</span>
            </label>
          </div>
        </div>

        <button
          type="button"
          disabled={exportingPdf}
          onClick={handleExportPdf}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer"
        >
          <Download className="w-4 h-4" /> {exportingPdf ? 'Generating PDF...' : 'Download PDF'}
        </button>
      </div>

      {/* Daylio CSV Export & Import */}
      <div className="hc-card p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
        <h3 className="font-bold text-sm">Daylio CSV Export & Import</h3>
        <div className="flex flex-wrap gap-2">
          <a
            href="/api/export/csv"
            download
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-semibold"
          >
            <Download className="w-4 h-4" /> Export Daylio CSV
          </a>

          <label className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold cursor-pointer">
            <Upload className="w-4 h-4" /> Import Daylio CSV
            <input
              type="file"
              accept=".csv,text/csv"
              onChange={(e) => handleImportDaylioCsv(e.target.files?.[0] ?? null)}
              className="hidden"
            />
          </label>
        </div>
        {importResult && (
          <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 text-xs font-medium">
            {importResult}
          </div>
        )}
      </div>

      {/* Full Backup & Restore */}
      <div className="hc-card p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
        <div className="flex items-center gap-2">
          <Database className="w-4 h-4 text-emerald-500" />
          <h3 className="font-bold text-sm">Cloud Sync & Full Backup File</h3>
        </div>
        <p className="text-xs text-slate-500">
          Your entries sync automatically in real time to Cloudflare D1 across all your devices. You can also download a complete portable JSON backup anytime.
        </p>
        <div className="flex flex-wrap gap-2">
          <a
            href="/api/backup"
            download
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-semibold"
          >
            <Download className="w-4 h-4" /> Download Backup File (.json)
          </a>

          <label className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold cursor-pointer">
            <Upload className="w-4 h-4" /> Restore Backup File
            <input
              type="file"
              accept=".json,application/json"
              onChange={(e) => handleRestoreBackup(e.target.files?.[0] ?? null)}
              className="hidden"
            />
          </label>
        </div>
      </div>

      {/* Danger Zone: Clear All Data & Delete Account */}
      <div className="hc-card p-4 rounded-2xl bg-rose-50/40 dark:bg-rose-950/20 border border-rose-200 dark:border-rose-900/60 space-y-3">
        <div className="flex items-center gap-2 text-rose-600 dark:text-rose-400">
          <AlertTriangle className="w-4 h-4" />
          <h3 className="font-bold text-sm">Clear Data & Delete Account</h3>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handleClearData}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-rose-300 dark:border-rose-800 text-rose-600 dark:text-rose-400 hover:bg-rose-100/60 dark:hover:bg-rose-950 text-xs font-semibold cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" /> Clear All Data (Start Fresh)
          </button>
          <button
            type="button"
            onClick={handleDeleteAccount}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" /> Delete Account Permanently
          </button>
        </div>
      </div>
    </div>
  );
}
