import React, { useState } from 'react';
import { MOOD_EMOJI_LIBRARY, TIER_ORDER } from '@shared/defaults';
import type { Mood, MoodTier } from '@shared/types';
import { useApp } from '../../context/AppContext';
import { apiFetch } from '../../lib/api';

export function MoodsManager() {
  const { moods, tierColors, refreshBootstrap, showToast } = useApp();
  const [name, setName] = useState('');
  const [emoji, setEmoji] = useState('🙂');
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
    showToast('Mood created');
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
    showToast(m.archivedAt ? 'Mood restored' : 'Mood archived');
    await refreshBootstrap();
  };

  const handleDelete = async (m: Mood) => {
    if (!window.confirm(`Delete "${m.name}"? Entries will move to the default Level ${m.tier} mood.`)) {
      return;
    }
    const res = await apiFetch<{ reassignedCount: number }>(`/api/moods/${m.id}`, { method: 'DELETE' });
    showToast(`Deleted (${res.reassignedCount} reassigned)`);
    await refreshBootstrap();
  };

  const handleReplace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!replaceSource || !replaceTargetId) return;
    const res = await apiFetch<{ replacedCount: number }>(`/api/moods/${replaceSource.id}/replace`, {
      method: 'POST',
      body: JSON.stringify({ targetMoodId: replaceTargetId, afterAction: replaceAfter }),
    });
    showToast(`Merged ${res.replacedCount} entries`);
    setReplaceSource(null);
    await refreshBootstrap();
  };

  return (
    <div className="space-y-8">
      {/* Add Custom Mood */}
      <form onSubmit={handleCreate} className="space-y-3 border-t border-[var(--border)] hc-border pt-6">
        <h2>Add mood</h2>
        <div className="grid sm:grid-cols-[1fr_120px_88px_auto] gap-2">
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Name"
            required
            className="field"
          />
          <select
            aria-label="Mood level"
            value={tier}
            onChange={(e) => setTier(Number(e.target.value) as MoodTier)}
            className="field"
          >
            {TIER_ORDER.map((t) => (
              <option key={t} value={t}>
                Level {t}
              </option>
            ))}
          </select>
          <input
            type="text"
            aria-label="Mood symbol"
            value={emoji}
            onChange={(e) => setEmoji(e.target.value)}
            className="field text-center text-base"
          />
          <button type="submit" className="btn-primary">
            Add
          </button>
        </div>

        <div className="flex flex-wrap gap-1 pt-1">
          {MOOD_EMOJI_LIBRARY.slice(0, 30).map((em) => (
            <button
              key={em}
              type="button"
              onClick={() => setEmoji(em)}
              className={`w-8 h-8 rounded-[4px] text-base flex items-center justify-center cursor-pointer transition ${
                emoji === em
                  ? 'border border-[var(--ink)] bg-[var(--bg-subtle)]'
                  : 'hover:bg-[var(--bg-subtle)]'
              }`}
            >
              {em}
            </button>
          ))}
        </div>
      </form>

      {/* Moods by Level */}
      <div className="space-y-6">
        {TIER_ORDER.map((lvl) => {
          const tierMoods = moods.filter((m) => m.tier === lvl);
          return (
            <section key={lvl} className="border-t border-[var(--border)] hc-border pt-5 space-y-2">
              <div className="flex items-center gap-2">
                <span
                  style={{ backgroundColor: tierColors[lvl] }}
                  className="w-2.5 h-2.5 rounded-full"
                  aria-hidden="true"
                />
                <h2>Level {lvl}</h2>
              </div>

              <div className="divide-y divide-[var(--border)]">
                {tierMoods.map((m) => (
                  <div
                    key={m.id}
                    className={`flex items-center justify-between gap-3 py-3 ${m.archivedAt ? 'opacity-55' : ''}`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="text-lg leading-none">{m.emoji}</span>
                      <span className="text-sm font-medium truncate">{m.name}</span>
                      {m.isDefault && <span className="meta">Default</span>}
                      {m.archivedAt && <span className="meta">Archived</span>}
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <button
                        type="button"
                        onClick={() => setEditing({ ...m })}
                        className="text-xs font-medium text-[var(--ink-secondary)] hover:text-[var(--ink)] cursor-pointer"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setReplaceSource(m);
                          setReplaceTargetId(moods.find((x) => x.id !== m.id && !x.archivedAt)?.id || '');
                        }}
                        className="text-xs font-medium text-[var(--ink-secondary)] hover:text-[var(--ink)] cursor-pointer"
                      >
                        Merge
                      </button>
                      {!m.isDefault && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleArchiveToggle(m)}
                            className="text-xs font-medium text-[var(--ink-secondary)] hover:text-[var(--ink)] cursor-pointer"
                          >
                            {m.archivedAt ? 'Restore' : 'Archive'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(m)}
                            className="text-xs font-medium text-[var(--ink-secondary)] hover:text-[var(--danger)] cursor-pointer"
                          >
                            Delete
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          );
        })}
      </div>

      {/* Edit Mood Modal */}
      {editing && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleUpdate}
            className="w-full max-w-sm rounded-[6px] bg-[var(--bg-canvas)] border border-[var(--border)] hc-border p-6 space-y-4"
          >
            <h2>Edit mood</h2>
            <input
              type="text"
              aria-label="Mood name"
              value={editing.name}
              onChange={(e) => setEditing({ ...editing, name: e.target.value })}
              className="field"
            />
            <div className="flex gap-2">
              <input
                type="text"
                aria-label="Mood symbol"
                value={editing.emoji}
                onChange={(e) => setEditing({ ...editing, emoji: e.target.value })}
                className="field w-24 text-center text-base"
              />
              {!editing.isDefault && (
                <select
                  aria-label="Mood level"
                  value={editing.tier}
                  onChange={(e) => setEditing({ ...editing, tier: Number(e.target.value) as MoodTier })}
                  className="field flex-1"
                >
                  {TIER_ORDER.map((t) => (
                    <option key={t} value={t}>
                      Level {t}
                    </option>
                  ))}
                </select>
              )}
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setEditing(null)} className="btn-ghost">
                Cancel
              </button>
              <button type="submit" className="btn-primary">
                Save
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Merge Mood Modal */}
      {replaceSource && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleReplace}
            className="w-full max-w-sm rounded-[6px] bg-[var(--bg-canvas)] border border-[var(--border)] hc-border p-6 space-y-4"
          >
            <h2>Merge &ldquo;{replaceSource.name}&rdquo;</h2>
            <select
              aria-label="Target mood"
              value={replaceTargetId}
              onChange={(e) => setReplaceTargetId(e.target.value)}
              className="field"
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
                aria-label="After merge action"
                value={replaceAfter}
                onChange={(e) => setReplaceAfter(e.target.value as 'keep' | 'archive' | 'delete')}
                className="field"
              >
                <option value="keep">Keep original</option>
                <option value="archive">Archive original</option>
                <option value="delete">Delete original</option>
              </select>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setReplaceSource(null)} className="btn-ghost">
                Cancel
              </button>
              <button type="submit" className="btn-primary">
                Merge
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
