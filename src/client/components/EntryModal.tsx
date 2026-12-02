import React, { useMemo, useRef, useState } from 'react';
import { X, Bold, Italic, List, CheckSquare } from 'lucide-react';
import { TIER_ORDER } from '@shared/defaults';
import { t } from '@shared/i18n';
import type { Entry, MoodTier } from '@shared/types';
import { useApp } from '../context/AppContext';
import { apiFetch } from '../lib/api';
import { enqueueOfflineEntry } from '../lib/offlineQueue';

interface EntryModalProps {
  existingEntry?: Entry | null;
  defaultDate?: string;
  onClose: () => void;
  onSaved: () => void;
  onOpenMoodEditor?: () => void;
}

export function EntryModal({ existingEntry, defaultDate, onClose, onSaved, onOpenMoodEditor }: EntryModalProps) {
  const { moods, activityGroups, activities, templates, tierColors, settings, isOnline, showToast } = useApp();
  const locale = settings?.locale || 'en';

  const activeMoods = useMemo(() => moods.filter((m) => !m.archivedAt), [moods]);
  const defaultMoodByTier = useMemo(() => {
    const map = new Map<MoodTier, typeof moods[number]>();
    for (const tier of TIER_ORDER) {
      const m = activeMoods.find((x) => x.tier === tier && x.isDefault) || activeMoods.find((x) => x.tier === tier);
      if (m) map.set(tier, m);
    }
    return map;
  }, [activeMoods]);

  const customMoodsByTier = useMemo(() => {
    const map = new Map<MoodTier, typeof moods>();
    for (const tier of TIER_ORDER) {
      map.set(
        tier,
        activeMoods.filter((m) => m.tier === tier && !m.isDefault)
      );
    }
    return map;
  }, [activeMoods]);

  const now = new Date();
  const localDateStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const localTimeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;

  const [selectedMoodId, setSelectedMoodId] = useState<string>(
    existingEntry?.moodId || defaultMoodByTier.get(4)?.id || activeMoods[0]?.id || ''
  );
  const [expandedTier, setExpandedTier] = useState<MoodTier | null>(null);
  const [entryDate, setEntryDate] = useState(existingEntry?.entryDate || defaultDate || localDateStr);
  const [entryTime, setEntryTime] = useState(existingEntry?.entryTime || localTimeStr);
  const [selectedActivities, setSelectedActivities] = useState<string[]>(existingEntry?.activityIds || []);
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [noteTitle, setNoteTitle] = useState(existingEntry?.noteTitle || '');
  const [noteMarkdown, setNoteMarkdown] = useState(existingEntry?.noteMarkdown || '');
  const [templateId, setTemplateId] = useState<string | null>(existingEntry?.templateId || null);
  const [fullNoteMode, setFullNoteMode] = useState(Boolean(existingEntry?.noteMarkdown && existingEntry.noteMarkdown.length > 120));
  const [showTemplates, setShowTemplates] = useState(false);

  const [existingAttachments, setExistingAttachments] = useState(existingEntry?.attachments || []);
  const [pendingPhotos, setPendingPhotos] = useState<Array<{ file: File; previewUrl: string }>>([]);
  const [pendingAudios, setPendingAudios] = useState<Array<{ file: File; url: string; duration: number; transcript: string }>>([]);
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recordTimerRef = useRef<number | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const noteTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selectedMood = moods.find((m) => m.id === selectedMoodId);
  const totalPhotosCount = existingAttachments.filter((a) => a.kind === 'photo').length + pendingPhotos.length;

  const toggleActivity = (id: string) => {
    setSelectedActivities((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const applyMarkdownFormat = (prefix: string, suffix = '') => {
    const ta = noteTextareaRef.current;
    if (!ta) {
      setNoteMarkdown((prev) => prev + prefix + suffix);
      return;
    }
    const start = ta.selectionStart;
    const end = ta.selectionEnd;
    const selected = noteMarkdown.slice(start, end);
    const next = noteMarkdown.slice(0, start) + prefix + selected + suffix + noteMarkdown.slice(end);
    setNoteMarkdown(next);
    window.requestAnimationFrame(() => {
      ta.focus();
      ta.setSelectionRange(start + prefix.length, end + prefix.length);
    });
  };

  const handlePhotoFiles = (files: FileList | null) => {
    if (!files) return;
    const allowed = Math.max(0, 9 - totalPhotosCount);
    const picked = Array.from(files).slice(0, allowed);
    if (files.length > allowed) {
      showToast('Maximum 9 photos per entry');
    }
    setPendingPhotos((prev) => [
      ...prev,
      ...picked.map((file) => ({ file, previewUrl: URL.createObjectURL(file) })),
    ]);
  };

  const startRecording = async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setError('Microphone recording is not supported in this browser.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : 'audio/mp4';
      const recorder = new MediaRecorder(stream, { mimeType });
      chunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      let elapsed = 0;
      recordTimerRef.current = window.setInterval(() => {
        elapsed++;
        setRecordSeconds(elapsed);
      }, 1000);
      recorder.onstop = () => {
        if (recordTimerRef.current) window.clearInterval(recordTimerRef.current);
        stream.getTracks().forEach((tr) => tr.stop());
        const blob = new Blob(chunksRef.current, { type: mimeType });
        const ext = mimeType.includes('webm') ? 'webm' : 'm4a';
        const file = new File([blob], `voice-memo-${Date.now()}.${ext}`, { type: mimeType });
        setPendingAudios((prev) => [...prev, { file, url: URL.createObjectURL(blob), duration: elapsed, transcript: '' }]);
        setRecording(false);
        setRecordSeconds(0);
      };
      recorderRef.current = recorder;
      recorder.start();
      setRecording(true);
    } catch {
      setError('Microphone permission denied.');
    }
  };

  const stopRecording = () => {
    recorderRef.current?.stop();
  };

  const handleDeleteExistingAttachment = async (attId: string) => {
    try {
      await apiFetch(`/api/attachments/${attId}`, { method: 'DELETE' });
      setExistingAttachments((prev) => prev.filter((a) => a.id !== attId));
      showToast('Attachment removed');
    } catch {
      setError('Failed to remove attachment');
    }
  };

  const handleSave = async () => {
    if (!selectedMoodId) {
      setError('Select a mood first.');
      return;
    }
    setSaving(true);
    setError(null);

    const payload = {
      moodId: selectedMoodId,
      entryDate,
      entryTime,
      noteTitle,
      noteMarkdown,
      templateId,
      activityIds: selectedActivities,
    };

    try {
      if (!isOnline && !existingEntry) {
        await enqueueOfflineEntry({
          ...payload,
          clientId: crypto.randomUUID(),
          queuedAt: new Date().toISOString(),
        });
        showToast('Saved offline');
        onSaved();
        onClose();
        return;
      }

      let savedEntry: Entry;
      if (existingEntry) {
        const res = await apiFetch<{ entry: Entry }>(`/api/entries/${existingEntry.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        savedEntry = res.entry;
      } else {
        const res = await apiFetch<{ entry: Entry }>('/api/entries', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        savedEntry = res.entry;
      }

      for (const p of pendingPhotos) {
        const fd = new FormData();
        fd.append('file', p.file);
        fd.append('kind', 'photo');
        await apiFetch(`/api/entries/${savedEntry.id}/attachments`, { method: 'POST', body: fd });
      }

      for (const a of pendingAudios) {
        const fd = new FormData();
        fd.append('file', a.file);
        fd.append('kind', 'audio');
        fd.append('durationSeconds', String(a.duration));
        if (a.transcript) fd.append('transcript', a.transcript);
        await apiFetch(`/api/entries/${savedEntry.id}/attachments`, { method: 'POST', body: fd });
      }

      showToast(existingEntry ? 'Entry updated' : 'Entry saved');
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save entry');
    } finally {
      setSaving(false);
    }
  };

  const activeGroups = activityGroups.filter((g) => !g.archivedAt);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={existingEntry ? 'Edit entry' : t(locale, 'entry.howAreYou')}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4"
    >
      <div
        className={`w-full ${
          fullNoteMode ? 'sm:max-w-2xl' : 'sm:max-w-xl'
        } max-h-[92vh] flex flex-col bg-[var(--bg-canvas)] text-[var(--ink)] rounded-t-[6px] sm:rounded-[6px] border border-[var(--border)] hc-border overflow-hidden`}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4 px-6 py-4 border-b border-[var(--border)]">
          <div className="space-y-2">
            <h2>{existingEntry ? 'Edit entry' : t(locale, 'entry.howAreYou')}</h2>
            <div className="flex items-center gap-3">
              <input
                type="date"
                aria-label="Entry date"
                value={entryDate}
                onChange={(e) => setEntryDate(e.target.value)}
                className="meta bg-transparent border border-[var(--border)] rounded-[4px] px-2 py-1 text-[var(--ink)]"
              />
              <input
                type="time"
                aria-label="Entry time"
                value={entryTime}
                onChange={(e) => setEntryTime(e.target.value)}
                className="meta bg-transparent border border-[var(--border)] rounded-[4px] px-2 py-1 text-[var(--ink)]"
              />
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="btn-ghost p-1.5"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable body */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
          {/* Moods */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold">Mood</span>
              {onOpenMoodEditor && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenMoodEditor();
                  }}
                  className="text-xs font-medium text-[var(--ink-secondary)] hover:text-[var(--ink)] underline underline-offset-2 cursor-pointer"
                >
                  Edit moods
                </button>
              )}
            </div>

            <div className="grid grid-cols-5 gap-2">
              {TIER_ORDER.map((tier) => {
                const defMood = defaultMoodByTier.get(tier);
                if (!defMood) return null;
                const customs = customMoodsByTier.get(tier) || [];
                const isSelected = selectedMood?.tier === tier;
                const color = tierColors[tier];
                return (
                  <div key={tier} className="flex flex-col gap-1">
                    <button
                      type="button"
                      onClick={() => setSelectedMoodId(defMood.id)}
                      className={`w-full py-2.5 px-1 rounded-[4px] border flex flex-col items-center gap-1.5 transition cursor-pointer ${
                        isSelected
                          ? 'border-[var(--ink)] bg-[var(--bg-subtle)]'
                          : 'border-[var(--border)] hover:border-[var(--border-strong)]'
                      }`}
                    >
                      <span
                        style={{ backgroundColor: color }}
                        className="w-2 h-2 rounded-full"
                        aria-hidden="true"
                      />
                      <span className="text-xl leading-none">
                        {selectedMood?.tier === tier ? selectedMood.emoji : defMood.emoji}
                      </span>
                      <span className="text-xs font-medium truncate max-w-full">
                        {selectedMood?.tier === tier ? selectedMood.name : defMood.name}
                      </span>
                    </button>
                    {customs.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setExpandedTier(expandedTier === tier ? null : tier)}
                        className="text-xs text-[var(--ink-secondary)] hover:text-[var(--ink)] py-0.5 cursor-pointer"
                      >
                        {expandedTier === tier ? 'Less' : `+${customs.length}`}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>

            {expandedTier && (customMoodsByTier.get(expandedTier)?.length ?? 0) > 0 && (
              <div className="pt-2 border-t border-[var(--border)] flex flex-wrap gap-2">
                {customMoodsByTier.get(expandedTier)!.map((cm) => {
                  const active = cm.id === selectedMoodId;
                  return (
                    <button
                      key={cm.id}
                      type="button"
                      onClick={() => setSelectedMoodId(cm.id)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-[4px] border text-xs font-medium cursor-pointer transition ${
                        active
                          ? 'border-[var(--ink)] bg-[var(--btn-primary-bg)] text-[var(--btn-primary-fg)]'
                          : 'border-[var(--border)] text-[var(--ink)] hover:border-[var(--border-strong)]'
                      }`}
                    >
                      <span>{cm.emoji}</span>
                      <span>{cm.name}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Activities */}
          <div className="space-y-3 border-t border-[var(--border)] pt-5">
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold">{t(locale, 'entry.whatHaveYouBeenUpTo')}</span>
              {selectedActivities.length > 0 && <span className="meta">{selectedActivities.length}</span>}
            </div>

            <div className="divide-y divide-[var(--border)]">
              {activeGroups.map((group) => {
                const groupActs = activities.filter((a) => a.groupId === group.id && !a.archivedAt);
                if (groupActs.length === 0) return null;
                const isCollapsed = collapsedGroups[group.id] ?? group.isCollapsed;
                return (
                  <div key={group.id} className="py-3 first:pt-0">
                    <button
                      type="button"
                      onClick={() => setCollapsedGroups((p) => ({ ...p, [group.id]: !isCollapsed }))}
                      className="w-full flex items-center justify-between text-xs font-semibold text-[var(--ink-secondary)] hover:text-[var(--ink)] cursor-pointer"
                    >
                      <span>{group.name}</span>
                      <span className="font-mono">{isCollapsed ? '+' : '−'}</span>
                    </button>
                    {!isCollapsed && (
                      <div className="mt-2.5 flex flex-wrap gap-1.5">
                        {groupActs.map((act) => {
                          const active = selectedActivities.includes(act.id);
                          return (
                            <button
                              key={act.id}
                              type="button"
                              onClick={() => toggleActivity(act.id)}
                              className={`px-2.5 py-1 rounded-[4px] text-xs font-medium border transition cursor-pointer ${
                                active
                                  ? 'bg-[var(--btn-primary-bg)] text-[var(--btn-primary-fg)] border-[var(--btn-primary-bg)]'
                                  : 'bg-[var(--bg-canvas)] text-[var(--ink)] border-[var(--border)] hover:border-[var(--border-strong)]'
                              }`}
                            >
                              {act.name}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Note & Templates */}
          <div className="space-y-3 border-t border-[var(--border)] pt-5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-semibold">
                {fullNoteMode ? t(locale, 'entry.fullNote') : t(locale, 'entry.quickNote')}
              </span>
              <div className="flex items-center gap-2">
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setShowTemplates((s) => !s)}
                    className="btn-secondary py-1 px-2.5 text-xs"
                  >
                    {t(locale, 'entry.templates')}
                  </button>
                  {showTemplates && (
                    <div className="absolute right-0 mt-1 w-52 z-20 rounded-[6px] bg-[var(--bg-canvas)] border border-[var(--border)] py-1">
                      {templates.map((tpl) => (
                        <button
                          key={tpl.id}
                          type="button"
                          onClick={() => {
                            setTemplateId(tpl.id);
                            setNoteTitle((prev) => prev || tpl.name);
                            setNoteMarkdown((prev) => (prev ? `${prev}\n\n${tpl.bodyMarkdown}` : tpl.bodyMarkdown));
                            setFullNoteMode(true);
                            setShowTemplates(false);
                          }}
                          className="w-full px-3 py-2 text-left text-xs font-medium text-[var(--ink)] hover:bg-[var(--bg-subtle)] cursor-pointer"
                        >
                          {tpl.name}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setFullNoteMode((f) => !f)}
                  className="btn-secondary py-1 px-2.5 text-xs"
                >
                  {fullNoteMode ? 'Compact' : 'Expand'}
                </button>
              </div>
            </div>

            {fullNoteMode && (
              <>
                <input
                  type="text"
                  value={noteTitle}
                  onChange={(e) => setNoteTitle(e.target.value)}
                  placeholder="Title"
                  className="field font-medium"
                />
                <div className="flex items-center gap-1 border-b border-[var(--border)] pb-2">
                  <button
                    type="button"
                    onClick={() => applyMarkdownFormat('**', '**')}
                    aria-label="Bold"
                    className="btn-ghost p-1.5"
                  >
                    <Bold className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => applyMarkdownFormat('*', '*')}
                    aria-label="Italic"
                    className="btn-ghost p-1.5"
                  >
                    <Italic className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => applyMarkdownFormat('\n- ')}
                    aria-label="Bullet list"
                    className="btn-ghost p-1.5"
                  >
                    <List className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => applyMarkdownFormat('\n- [ ] ')}
                    aria-label="Checklist"
                    className="btn-ghost p-1.5"
                  >
                    <CheckSquare className="w-3.5 h-3.5" />
                  </button>
                </div>
              </>
            )}

            <textarea
              ref={noteTextareaRef}
              rows={fullNoteMode ? 7 : 3}
              value={noteMarkdown}
              onChange={(e) => setNoteMarkdown(e.target.value)}
              placeholder="Write a note…"
              className="field"
            />
          </div>

          {/* Photos & Voice */}
          <div className="space-y-3 border-t border-[var(--border)] pt-5">
            <div className="flex flex-wrap items-center gap-2">
              <label className="btn-secondary py-1.5 px-3 text-xs">
                {t(locale, 'entry.addPhoto')} ({totalPhotosCount}/9)
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  disabled={totalPhotosCount >= 9}
                  onChange={(e) => handlePhotoFiles(e.target.files)}
                  className="hidden"
                />
              </label>

              {!recording ? (
                <button
                  type="button"
                  onClick={startRecording}
                  className="btn-secondary py-1.5 px-3 text-xs"
                >
                  {t(locale, 'entry.recordAudio')}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={stopRecording}
                  className="btn-danger py-1.5 px-3 text-xs"
                >
                  Stop ({recordSeconds}s)
                </button>
              )}
            </div>

            {(existingAttachments.some((a) => a.kind === 'photo') || pendingPhotos.length > 0) && (
              <div className="grid grid-cols-3 gap-2">
                {existingAttachments
                  .filter((a) => a.kind === 'photo')
                  .map((photo) => (
                    <div key={photo.id} className="relative aspect-square rounded-[4px] overflow-hidden border border-[var(--border)]">
                      <img src={photo.url} alt={photo.filename} className="w-full h-full object-cover" />
                      <button
                        type="button"
                        onClick={() => handleDeleteExistingAttachment(photo.id)}
                        aria-label="Delete photo"
                        className="absolute top-1.5 right-1.5 w-6 h-6 rounded-[4px] bg-black/75 text-white flex items-center justify-center cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                {pendingPhotos.map((p, idx) => (
                  <div key={idx} className="relative aspect-square rounded-[4px] overflow-hidden border border-[var(--accent)]">
                    <img src={p.previewUrl} alt={p.file.name} className="w-full h-full object-cover" />
                    <button
                      type="button"
                      onClick={() => setPendingPhotos((prev) => prev.filter((_, i) => i !== idx))}
                      aria-label="Remove photo"
                      className="absolute top-1.5 right-1.5 w-6 h-6 rounded-[4px] bg-black/75 text-white flex items-center justify-center cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {existingAttachments
              .filter((a) => a.kind === 'audio')
              .map((audio) => (
                <div key={audio.id} className="space-y-2 border-t border-[var(--border)] pt-3">
                  <div className="flex items-center justify-between gap-2">
                    <audio controls src={audio.url} className="h-8 flex-1" />
                    <button
                      type="button"
                      onClick={() => handleDeleteExistingAttachment(audio.id)}
                      className="btn-ghost text-xs text-[var(--danger)]"
                    >
                      Remove
                    </button>
                  </div>
                  {audio.transcript && <p className="text-xs text-[var(--ink-secondary)]">{audio.transcript}</p>}
                </div>
              ))}

            {pendingAudios.map((audio, idx) => (
              <div key={idx} className="space-y-2 border-t border-[var(--border)] pt-3">
                <div className="flex items-center justify-between gap-2">
                  <audio controls src={audio.url} className="h-8 flex-1" />
                  <button
                    type="button"
                    onClick={() => setPendingAudios((prev) => prev.filter((_, i) => i !== idx))}
                    className="btn-ghost text-xs text-[var(--danger)]"
                  >
                    Remove
                  </button>
                </div>
                <input
                  type="text"
                  value={audio.transcript}
                  onChange={(e) =>
                    setPendingAudios((prev) =>
                      prev.map((item, i) => (i === idx ? { ...item, transcript: e.target.value } : item))
                    )
                  }
                  placeholder="Transcript (optional)"
                  className="field text-xs"
                />
              </div>
            ))}
          </div>

          {error && (
            <p
              role="alert"
              className="text-sm text-[var(--danger-ink)] bg-[var(--danger-subtle)] border border-[var(--danger)] rounded-[4px] px-3 py-2"
            >
              {error}
            </p>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-[var(--border)] flex items-center justify-end gap-2">
          <button type="button" onClick={onClose} className="btn-ghost">
            {t(locale, 'action.cancel')}
          </button>
          <button type="button" onClick={handleSave} disabled={saving} className="btn-primary px-5">
            {saving ? 'Saving…' : t(locale, 'action.save')}
          </button>
        </div>
      </div>
    </div>
  );
}
