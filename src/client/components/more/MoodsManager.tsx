import React, { useState } from 'react';
import { Plus, Archive, Trash2, ArrowRightLeft, RotateCcw } from 'lucide-react';
import { MOOD_EMOJI_LIBRARY, TIER_ORDER } from '@shared/defaults';
import type { Mood, MoodTier } from '@shared/types';
import { useApp } from '../../context/AppContext';
import { apiFetch } from '../../lib/api';

export function MoodsManager() {
  const { moods, tierColors, refreshBootstrap, showToast } = useApp();
  const [name, setName] = useState('');
  const [emoji, setEmoji] = useState('✨');
  const [tier, setTier] = useState<MoodTier>(4);
  const [editing, setEditing] = useState<Mood | null>(null);
  const [replaceSource, setReplaceSource] = useState<Mood | null>(null);
  const [replaceTargetId, setReplaceTargetId] = useState('');
  const [replaceAfter, setReplaceAfter] = useState<'keep' | 'archive' | 'delete'>('archive');

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    await apiFetch('/api/moods', {
      method: 'POST',
      body: JSON.stringify({ tier, name: name.trim(), emoji }),
    });
    setName('');
    showToast('Custom mood created');
    await refreshBootstrap();
  };

  const handleUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    await apiFetch(`/api/moods/${editing.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ name: editing.name, emoji: editing.emoji, tier: editing.tier }),
    });
    setEditing(null);
    showToast('Mood updated');
    await refreshBootstrap();
  };

  const handleArchiveToggle = async (m: Mood) => {
    await apiFetch(`/api/moods/${m.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ archived: !m.archivedAt }),
    });
    showToast(m.archivedAt ? 'Mood restored' : 'Mood archived (kept on past entries)');
    await refreshBootstrap();
  };

  const handleDelete = async (m: Mood) => {
    if (!window.confirm(`Delete "${m.name}"? Past entries with this mood will be reassigned to the default mood in Level ${m.tier}.`)) {
      return;
    }
    const res = await apiFetch<{ reassignedCount: number }>(`/api/moods/${m.id}`, { method: 'DELETE' });
    showToast(`Deleted mood (${res.reassignedCount} entries reassigned)`);
    await refreshBootstrap();
  };

  const handleReplace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!replaceSource || !replaceTargetId) return;
    const res = await apiFetch<{ replacedCount: number }>(`/api/moods/${replaceSource.id}/replace`, {
      method: 'POST',
      body: JSON.stringify({ targetMoodId: replaceTargetId, afterAction: replaceAfter }),
    });
    showToast(`Replaced ${res.replacedCount} entries`);
    setReplaceSource(null);
    await refreshBootstrap();
  };

  return (
    <div className="space-y-5">
      {/* Add Custom Mood */}
      <form
        onSubmit={handleCreate}
        className="hc-card p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3"
      >
        <h3 className="font-bold text-sm">Add Custom Mood</h3>
        <div className="grid sm:grid-cols-[1fr_130px_110px_auto] gap-2">
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g., Grateful, Anxious, Energized"
            required
            className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm"
          />
          <select
            value={tier}
            onChange={(e) => setTier(Number(e.target.value) as MoodTier)}
            className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm"
          >
            {TIER_ORDER.map((t) => (
              <option key={t} value={t}>
                Level {t}
              </option>
            ))}
          </select>
          <input
            type="text"
            value={emoji}
            onChange={(e) => setEmoji(e.target.value)}
            className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-center text-lg"
          />
          <button
            type="submit"
            className="inline-flex items-center justify-center gap-1 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold cursor-pointer"
          >
            <Plus className="w-4 h-4" /> Add
          </button>
        </div>

        <div className="flex flex-wrap gap-1.5 pt-1">
          {MOOD_EMOJI_LIBRARY.slice(0, 30).map((em) => (
            <button
              key={em}
              type="button"
              onClick={() => setEmoji(em)}
              className={`w-8 h-8 rounded-lg text-lg flex items-center justify-center cursor-pointer ${
                emoji === em ? 'bg-emerald-100 dark:bg-emerald-900 ring-2 ring-emerald-500' : 'hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              {em}
            </button>
          ))}
        </div>
      </form>

      {/* Moods grouped by 5 Tiers */}
      <div className="space-y-3">
        {TIER_ORDER.map((lvl) => {
          const tierMoods = moods.filter((m) => m.tier === lvl);
          return (
            <div
              key={lvl}
              className="hc-card rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-2.5"
            >
              <div className="flex items-center gap-2">
                <span style={{ backgroundColor: tierColors[lvl] }} className="w-3 h-3 rounded-full" />
                <span className="text-xs font-bold uppercase tracking-wide text-slate-500">Level {lvl} Category</span>
              </div>

              <div className="space-y-2">
                {tierMoods.map((m) => (
                  <div
                    key={m.id}
                    className={`flex items-center justify-between gap-2 p-2.5 rounded-xl border ${
                      m.archivedAt
                        ? 'border-dashed border-slate-300 dark:border-slate-700 opacity-60'
                        : 'border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40'
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <span className="text-2xl">{m.emoji}</span>
                      <div>
                        <div className="font-semibold text-sm flex items-center gap-1.5">
                          {m.name}
                          {m.isDefault && (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300">
                              Default
                            </span>
                          )}
                          {m.archivedAt && (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-100 dark:bg-amber-900 text-amber-700 dark:text-amber-300">
                              Archived
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setEditing({ ...m })}
                        className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 cursor-pointer"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setReplaceSource(m);
                          setReplaceTargetId(moods.find((x) => x.id !== m.id && !x.archivedAt)?.id || '');
                        }}
                        title="Replace / Merge entries into another mood"
                        className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <ArrowRightLeft className="w-4 h-4" />
                      </button>
                      {!m.isDefault && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleArchiveToggle(m)}
                            title={m.archivedAt ? 'Restore' : 'Archive'}
                            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            {m.archivedAt ? <RotateCcw className="w-4 h-4" /> : <Archive className="w-4 h-4" />}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(m)}
                            title="Delete"
                            className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>

      {/* Edit Mood Modal */}
      {editing && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleUpdate}
            className="hc-card w-full max-w-sm rounded-2xl bg-white dark:bg-slate-900 p-5 space-y-3 border border-slate-200 dark:border-slate-800"
          >
            <h3 className="font-bold">Edit Mood</h3>
            <input
              type="text"
              value={editing.name}
              onChange={(e) => setEditing({ ...editing, name: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm"
            />
            <div className="flex gap-2">
              <input
                type="text"
                value={editing.emoji}
                onChange={(e) => setEditing({ ...editing, emoji: e.target.value })}
                className="w-24 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-center text-lg"
              />
              {!editing.isDefault && (
                <select
                  value={editing.tier}
                  onChange={(e) => setEditing({ ...editing, tier: Number(e.target.value) as MoodTier })}
                  className="flex-1 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm"
                >
                  {TIER_ORDER.map((t) => (
                    <option key={t} value={t}>
                      Move to Level {t}
                    </option>
                  ))}
                </select>
              )}
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setEditing(null)} className="px-3 py-1.5 text-xs font-semibold text-slate-500 cursor-pointer">
                Cancel
              </button>
              <button type="submit" className="px-4 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-semibold cursor-pointer">
                Save
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Replace / Merge Mood Modal */}
      {replaceSource && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleReplace}
            className="hc-card w-full max-w-sm rounded-2xl bg-white dark:bg-slate-900 p-5 space-y-3 border border-slate-200 dark:border-slate-800"
          >
            <h3 className="font-bold">Replace Mood &ldquo;{replaceSource.name}&rdquo;</h3>
            <p className="text-xs text-slate-500">
              All entries currently using {replaceSource.emoji} {replaceSource.name} will be merged into the chosen mood.
            </p>
            <select
              value={replaceTargetId}
              onChange={(e) => setReplaceTargetId(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm"
            >
              {moods
                .filter((m) => m.id !== replaceSource.id)
                .map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.emoji} {m.name} (Level {m.tier})
                  </option>
                ))}
            </select>
            {!replaceSource.isDefault && (
              <select
                value={replaceAfter}
                onChange={(e) => setReplaceAfter(e.target.value as 'keep' | 'archive' | 'delete')}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm"
              >
                <option value="keep">Keep original mood</option>
                <option value="archive">Archive original mood</option>
                <option value="delete">Delete original mood</option>
              </select>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setReplaceSource(null)} className="px-3 py-1.5 text-xs font-semibold text-slate-500 cursor-pointer">
                Cancel
              </button>
              <button type="submit" className="px-4 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-semibold cursor-pointer">
                Merge Entries
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
