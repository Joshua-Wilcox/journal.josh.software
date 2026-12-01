import React, { useMemo, useRef, useState } from 'react';
import {
  X,
  Camera,
  Mic,
  Square,
  Maximize2,
  Minimize2,
  Bold,
  Italic,
  List,
  CheckSquare,
  FileText,
  MoreHorizontal,
  Trash2,
  ChevronDown,
  ChevronRight,
  Clock,
  Calendar,
} from 'lucide-react';
import { TIER_ORDER } from '@shared/defaults';
import { t } from '@shared/i18n';
import type { Entry, MoodTier } from '@shared/types';
import { useApp } from '../context/AppContext';
import { apiFetch } from '../lib/api';
import { enqueueOfflineEntry } from '../lib/offlineQueue';
import { DynamicIcon } from './Icon';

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

  // Media state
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
      showToast('Daylio allows up to 9 photos per entry');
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
      setError('Please select a mood first');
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
        showToast('Saved offline — will sync automatically when online');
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

      // Upload pending photos
      for (const p of pendingPhotos) {
        const fd = new FormData();
        fd.append('file', p.file);
        fd.append('kind', 'photo');
        await apiFetch(`/api/entries/${savedEntry.id}/attachments`, { method: 'POST', body: fd });
      }

      // Upload pending voice memos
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
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-xs p-0 sm:p-4">
      <div
        className={`hc-card w-full ${
          fullNoteMode ? 'sm:max-w-3xl' : 'sm:max-w-xl'
        } max-h-[94vh] flex flex-col bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden`}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 dark:border-slate-800">
          <div>
            <h2 className="text-lg font-bold">
              {existingEntry ? 'Edit Entry' : t(locale, 'entry.howAreYou')}
            </h2>
            <div className="flex items-center gap-3 mt-1 text-xs text-slate-500 dark:text-slate-400">
              <label className="inline-flex items-center gap-1 cursor-pointer">
                <Calendar className="w-3.5 h-3.5" />
                <input
                  type="date"
                  value={entryDate}
                  onChange={(e) => setEntryDate(e.target.value)}
                  className="bg-transparent focus:outline-none font-medium text-slate-700 dark:text-slate-300"
                />
              </label>
              <label className="inline-flex items-center gap-1 cursor-pointer">
                <Clock className="w-3.5 h-3.5" />
                <input
                  type="time"
                  value={entryTime}
                  onChange={(e) => setEntryTime(e.target.value)}
                  className="bg-transparent focus:outline-none font-medium text-slate-700 dark:text-slate-300"
                />
              </label>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-2 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-6">
          {/* Step 1: 5 Mood Tiers + Expandable Custom Sub-Moods */}
          <div>
            <div className="flex items-center justify-between mb-3">
              <span className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Mood
              </span>
              {onOpenMoodEditor && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenMoodEditor();
                  }}
                  className="text-xs font-medium text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer"
                >
                  Edit Moods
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
                  <div key={tier} className="flex flex-col items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setSelectedMoodId(defMood.id)}
                      style={{
                        borderColor: isSelected ? color : undefined,
                        backgroundColor: isSelected ? `${color}22` : undefined,
                      }}
                      className={`w-full py-2.5 px-1 rounded-2xl border-2 flex flex-col items-center gap-1 transition cursor-pointer ${
                        isSelected ? 'scale-105 shadow-sm' : 'border-slate-200 dark:border-slate-800 hover:border-slate-300'
                      }`}
                    >
                      <span className="text-2xl leading-none">{selectedMood?.tier === tier ? selectedMood.emoji : defMood.emoji}</span>
                      <span className="text-[11px] font-semibold truncate max-w-full">
                        {selectedMood?.tier === tier ? selectedMood.name : defMood.name}
                      </span>
                    </button>
                    {customs.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setExpandedTier(expandedTier === tier ? null : tier)}
                        title="Show custom sub-moods"
                        className="px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-500 cursor-pointer"
                      >
                        <MoreHorizontal className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Expandable custom sub-moods for chosen tier */}
            {expandedTier && (customMoodsByTier.get(expandedTier)?.length ?? 0) > 0 && (
              <div className="mt-3 p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 flex flex-wrap gap-2">
                {customMoodsByTier.get(expandedTier)!.map((cm) => {
                  const active = cm.id === selectedMoodId;
                  const color = tierColors[cm.tier];
                  return (
                    <button
                      key={cm.id}
                      type="button"
                      onClick={() => setSelectedMoodId(cm.id)}
                      style={{
                        borderColor: active ? color : undefined,
                        backgroundColor: active ? `${color}25` : undefined,
                      }}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-semibold cursor-pointer ${
                        active ? '' : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900'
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

          {/* Step 2: Grouped Activities */}
          <div>
            <span className="block text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-3">
              {t(locale, 'entry.whatHaveYouBeenUpTo')} ({selectedActivities.length})
            </span>

            <div className="space-y-3">
              {activeGroups.map((group) => {
                const groupActs = activities.filter((a) => a.groupId === group.id && !a.archivedAt);
                if (groupActs.length === 0) return null;
                const isCollapsed = collapsedGroups[group.id] ?? group.isCollapsed;
                return (
                  <div
                    key={group.id}
                    className="rounded-2xl border border-slate-200/80 dark:border-slate-800 p-3 bg-slate-50/60 dark:bg-slate-800/30"
                  >
                    <button
                      type="button"
                      onClick={() => setCollapsedGroups((p) => ({ ...p, [group.id]: !isCollapsed }))}
                      className="w-full flex items-center justify-between text-xs font-bold text-slate-600 dark:text-slate-300 cursor-pointer"
                    >
                      <span>{group.name}</span>
                      {isCollapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                    </button>
                    {!isCollapsed && (
                      <div className="mt-2.5 flex flex-wrap gap-2">
                        {groupActs.map((act) => {
                          const active = selectedActivities.includes(act.id);
                          return (
                            <button
                              key={act.id}
                              type="button"
                              onClick={() => toggleActivity(act.id)}
                              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium border transition cursor-pointer ${
                                active
                                  ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                                  : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-emerald-400'
                              }`}
                            >
                              <DynamicIcon name={act.icon} className="w-3.5 h-3.5" />
                              <span>{act.name}</span>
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

          {/* Step 3: Quick Note / Full Note + Writing Templates */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                {fullNoteMode ? t(locale, 'entry.fullNote') : t(locale, 'entry.quickNote')}
              </span>
              <div className="flex items-center gap-2">
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setShowTemplates((s) => !s)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    {t(locale, 'entry.templates')}
                  </button>
                  {showTemplates && (
                    <div className="absolute right-0 mt-1 w-52 z-20 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-lg py-1">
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
                          className="w-full px-3 py-2 text-left text-xs hover:bg-slate-100 dark:hover:bg-slate-700 flex items-center gap-2 cursor-pointer"
                        >
                          <DynamicIcon name={tpl.icon} className="w-3.5 h-3.5 text-emerald-500" />
                          <span className="font-medium">{tpl.name}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setFullNoteMode((f) => !f)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer"
                >
                  {fullNoteMode ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
                  {fullNoteMode ? 'Compact' : 'Full Note'}
                </button>
              </div>
            </div>

            {fullNoteMode && (
              <>
                <input
                  type="text"
                  value={noteTitle}
                  onChange={(e) => setNoteTitle(e.target.value)}
                  placeholder="Entry title (optional)"
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
                <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
                  <button
                    type="button"
                    onClick={() => applyMarkdownFormat('**', '**')}
                    title="Bold"
                    className="p-1.5 rounded-lg hover:bg-white dark:hover:bg-slate-700 cursor-pointer"
                  >
                    <Bold className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => applyMarkdownFormat('*', '*')}
                    title="Italic"
                    className="p-1.5 rounded-lg hover:bg-white dark:hover:bg-slate-700 cursor-pointer"
                  >
                    <Italic className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => applyMarkdownFormat('\n- ')}
                    title="Bullet list"
                    className="p-1.5 rounded-lg hover:bg-white dark:hover:bg-slate-700 cursor-pointer"
                  >
                    <List className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => applyMarkdownFormat('\n- [ ] ')}
                    title="Checklist"
                    className="p-1.5 rounded-lg hover:bg-white dark:hover:bg-slate-700 cursor-pointer"
                  >
                    <CheckSquare className="w-4 h-4" />
                  </button>
                </div>
              </>
            )}

            <textarea
              ref={noteTextareaRef}
              rows={fullNoteMode ? 7 : 3}
              value={noteMarkdown}
              onChange={(e) => setNoteMarkdown(e.target.value)}
              placeholder="Add a note about your day..."
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
          </div>

          {/* Step 4: Photos (up to 9) & Voice Memos */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-semibold cursor-pointer">
                <Camera className="w-4 h-4 text-emerald-500" />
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
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-semibold cursor-pointer"
                >
                  <Mic className="w-4 h-4 text-sky-500" />
                  {t(locale, 'entry.recordAudio')}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={stopRecording}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-rose-600 text-white text-xs font-semibold animate-pulse cursor-pointer"
                >
                  <Square className="w-3.5 h-3.5 fill-current" />
                  Stop Recording ({recordSeconds}s)
                </button>
              )}
            </div>

            {/* Existing & Pending Photos Grid */}
            {(existingAttachments.some((a) => a.kind === 'photo') || pendingPhotos.length > 0) && (
              <div className="grid grid-cols-3 gap-2">
                {existingAttachments
                  .filter((a) => a.kind === 'photo')
                  .map((photo) => (
                    <div key={photo.id} className="relative aspect-square rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700">
                      <img src={photo.url} alt={photo.filename} className="w-full h-full object-cover" />
                      <button
                        type="button"
                        onClick={() => handleDeleteExistingAttachment(photo.id)}
                        title="Delete photo"
                        className="absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-rose-600 text-white flex items-center justify-center shadow cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                {pendingPhotos.map((p, idx) => (
                  <div key={idx} className="relative aspect-square rounded-xl overflow-hidden border border-emerald-400">
                    <img src={p.previewUrl} alt={p.file.name} className="w-full h-full object-cover" />
                    <button
                      type="button"
                      onClick={() => setPendingPhotos((prev) => prev.filter((_, i) => i !== idx))}
                      className="absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-rose-600 text-white flex items-center justify-center shadow cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {/* Existing & Pending Voice Memos */}
            {existingAttachments
              .filter((a) => a.kind === 'audio')
              .map((audio) => (
                <div
                  key={audio.id}
                  className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <audio controls src={audio.url} className="h-8 flex-1" />
                    <button
                      type="button"
                      onClick={() => handleDeleteExistingAttachment(audio.id)}
                      className="p-1.5 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950 rounded-lg cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                  {audio.transcript && (
                    <p className="text-xs text-slate-600 dark:text-slate-400 italic">
                      Transcript: &ldquo;{audio.transcript}&rdquo;
                    </p>
                  )}
                </div>
              ))}

            {pendingAudios.map((audio, idx) => (
              <div
                key={idx}
                className="p-3 rounded-xl bg-sky-50/70 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-800 space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <audio controls src={audio.url} className="h-8 flex-1" />
                  <button
                    type="button"
                    onClick={() => setPendingAudios((prev) => prev.filter((_, i) => i !== idx))}
                    className="p-1.5 text-rose-500 rounded-lg cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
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
                  placeholder="Optional transcript note (auto-transcribed if Workers AI is enabled)"
                  className="w-full px-2.5 py-1.5 rounded-lg text-xs border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
              </div>
            ))}
          </div>

          {error && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-sm">
              {error}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-end gap-2 bg-slate-50/60 dark:bg-slate-900">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl text-sm font-semibold text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            {t(locale, 'action.cancel')}
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="px-6 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-sm font-semibold shadow-md shadow-emerald-600/20 cursor-pointer"
          >
            {saving ? 'Saving...' : t(locale, 'action.save')}
          </button>
        </div>
      </div>
    </div>
  );
}
