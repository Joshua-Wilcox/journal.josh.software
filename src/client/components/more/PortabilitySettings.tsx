import React, { useState } from 'react';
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

  const handleImportCsv = async (file: File | null) => {
    if (!file) return;
    const csv = await file.text();
    const res = await apiFetch<{
      importedCount: number;
      skippedDuplicates: number;
      createdMoods: number;
      createdActivities: number;
    }>('/api/import/csv', {
      method: 'POST',
      body: JSON.stringify({ csv }),
    });
    setImportResult(
      `Imported ${res.importedCount} entries (${res.skippedDuplicates} duplicates skipped, ${res.createdMoods} moods and ${res.createdActivities} activities added).`
    );
    showToast(`Imported ${res.importedCount} entries`);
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
    showToast(`Restored ${res.entriesRestored} entries, ${res.goalsRestored} goals`);
    await refreshBootstrap();
  };

  const handleClearData = async () => {
    if (!window.confirm('Clear all entries, photos, goals, and custom moods/activities?')) {
      return;
    }
    await apiFetch('/api/account/clear-data', { method: 'POST' });
    showToast('Data cleared');
    await refreshBootstrap();
  };

  const handleDeleteAccount = async () => {
    const confirmEmail = window.prompt(`Type "${user?.email}" to permanently delete your account and data:`);
    if (confirmEmail !== user?.email) return;
    await apiFetch('/api/account', { method: 'DELETE' });
    await logout();
  };

  return (
    <div className="space-y-8">
      {/* Export PDF */}
      <section className="border-t border-[var(--border)] hc-border pt-6 space-y-4">
        <h2>PDF export</h2>
        <div className="grid sm:grid-cols-2 gap-4 items-end">
          <div className="space-y-1.5">
            <label htmlFor="pdf-period" className="block text-xs font-medium text-[var(--ink-secondary)]">
              Period
            </label>
            <select
              id="pdf-period"
              value={pdfPeriod}
              onChange={(e) => setPdfPeriod(e.target.value as PdfPeriod)}
              className="field"
            >
              <option value="7d">Last 7 days</option>
              <option value="30d">Last 30 days</option>
              <option value="last_week">Last week</option>
              <option value="last_month">Last month</option>
              <option value="all">All time</option>
            </select>
          </div>
          <div className="space-y-2 text-sm">
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={showCounts} onChange={(e) => setShowCounts(e.target.checked)} />
              <span>Include summary counts</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={includePhotos} onChange={(e) => setIncludePhotos(e.target.checked)} />
              <span>Include photos</span>
            </label>
          </div>
        </div>
        <button type="button" disabled={exportingPdf} onClick={handleExportPdf} className="btn-primary">
          {exportingPdf ? 'Generating…' : 'Download PDF'}
        </button>
      </section>

      {/* CSV */}
      <section className="border-t border-[var(--border)] hc-border pt-6 space-y-4">
        <h2>CSV</h2>
        <div className="flex flex-wrap gap-2">
          <a href="/api/export/csv" download className="btn-secondary">
            Export CSV
          </a>
          <label className="btn-secondary">
            Import CSV
            <input
              type="file"
              accept=".csv,text/csv"
              onChange={(e) => handleImportCsv(e.target.files?.[0] ?? null)}
              className="hidden"
            />
          </label>
        </div>
        {importResult && <p className="text-sm text-[var(--accent)]">{importResult}</p>}
      </section>

      {/* Backup */}
      <section className="border-t border-[var(--border)] hc-border pt-6 space-y-4">
        <h2>JSON backup</h2>
        <div className="flex flex-wrap gap-2">
          <a href="/api/backup" download className="btn-secondary">
            Download backup
          </a>
          <label className="btn-secondary">
            Restore backup
            <input
              type="file"
              accept=".json,application/json"
              onChange={(e) => handleRestoreBackup(e.target.files?.[0] ?? null)}
              className="hidden"
            />
          </label>
        </div>
      </section>

      {/* Account Data */}
      <section className="border-t border-[var(--border)] hc-border pt-6 space-y-4">
        <h2>Account data</h2>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={handleClearData} className="btn-danger">
            Clear all data
          </button>
          <button type="button" onClick={handleDeleteAccount} className="btn-danger">
            Delete account
          </button>
        </div>
      </section>
    </div>
  );
}
