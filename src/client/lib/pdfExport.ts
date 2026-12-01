import type { Activity, Entry, Mood } from '@shared/types';
import { formatTimeDisplay } from '@shared/i18n';

async function fetchImageAsDataUrl(url: string): Promise<string | null> {
  try {
    const res = await fetch(url, { credentials: 'include' });
    if (!res.ok) return null;
    const blob = await res.blob();
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

export async function generateJournalPdf(options: {
  entries: Entry[];
  moods: Mood[];
  activities: Activity[];
  periodLabel: string;
  showCounts: boolean;
  includePhotos: boolean;
  timeFormat: '12h' | '24h';
  displayName: string;
}): Promise<void> {
  const { entries, moods, activities, periodLabel, showCounts, includePhotos, timeFormat, displayName } = options;
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 44;
  const maxWidth = pageWidth - margin * 2;
  let y = margin;

  const moodMap = new Map(moods.map((m) => [m.id, m]));
  const actMap = new Map(activities.map((a) => [a.id, a]));

  const ensureSpace = (needed: number) => {
    if (y + needed > pageHeight - margin) {
      doc.addPage();
      y = margin;
    }
  };

  // Header
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(20);
  doc.setTextColor(15, 23, 42);
  doc.text(`Journal Export — ${displayName}`, margin, y);
  y += 22;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(100, 116, 139);
  doc.text(`Period: ${periodLabel}  |  Entries: ${entries.length}  |  Generated: ${new Date().toISOString().slice(0, 10)}`, margin, y);
  y += 18;
  doc.setDrawColor(226, 232, 240);
  doc.line(margin, y, pageWidth - margin, y);
  y += 18;

  // Optional "Show counts" summary table (Daylio KB feature)
  if (showCounts && entries.length > 0) {
    const moodCounts = new Map<string, number>();
    const actCounts = new Map<string, number>();
    for (const e of entries) {
      moodCounts.set(e.moodId, (moodCounts.get(e.moodId) ?? 0) + 1);
      for (const aid of e.activityIds) {
        actCounts.set(aid, (actCounts.get(aid) ?? 0) + 1);
      }
    }

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.setTextColor(15, 23, 42);
    doc.text('Mood & Activity Counts', margin, y);
    y += 16;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    const moodLines = Array.from(moodCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([id, cnt]) => `${moodMap.get(id)?.name ?? 'Mood'}: ${cnt}`);
    const actLines = Array.from(actCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 24)
      .map(([id, cnt]) => `${actMap.get(id)?.name ?? 'Activity'}: ${cnt}`);

    const moodSummary = doc.splitTextToSize(`Moods: ${moodLines.join('  •  ')}`, maxWidth);
    ensureSpace(moodSummary.length * 14 + 8);
    doc.text(moodSummary, margin, y);
    y += moodSummary.length * 14 + 6;

    if (actLines.length > 0) {
      const actSummary = doc.splitTextToSize(`Activities: ${actLines.join('  •  ')}`, maxWidth);
      ensureSpace(actSummary.length * 14 + 12);
      doc.text(actSummary, margin, y);
      y += actSummary.length * 14 + 12;
    }

    doc.setDrawColor(226, 232, 240);
    doc.line(margin, y, pageWidth - margin, y);
    y += 18;
  }

  // Entries one by one
  for (const entry of entries) {
    const mood = moodMap.get(entry.moodId);
    const actNames = entry.activityIds.map((id) => actMap.get(id)?.name).filter(Boolean).join(', ');
    ensureSpace(64);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(15, 23, 42);
    const headerText = `${entry.entryDate}  ${formatTimeDisplay(entry.entryTime, timeFormat)}  —  ${mood?.name ?? 'Mood'} (Tier ${mood?.tier ?? 3}/5)`;
    doc.text(headerText, margin, y);
    y += 15;

    if (actNames) {
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(9.5);
      doc.setTextColor(71, 85, 105);
      const actWrapped = doc.splitTextToSize(`Activities: ${actNames}`, maxWidth);
      ensureSpace(actWrapped.length * 13);
      doc.text(actWrapped, margin, y);
      y += actWrapped.length * 13 + 3;
    }

    if (entry.noteTitle) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10.5);
      doc.setTextColor(30, 41, 59);
      const titleWrapped = doc.splitTextToSize(entry.noteTitle, maxWidth);
      ensureSpace(titleWrapped.length * 14);
      doc.text(titleWrapped, margin, y);
      y += titleWrapped.length * 14 + 2;
    }

    if (entry.noteMarkdown) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(10);
      doc.setTextColor(51, 65, 85);
      const bodyWrapped = doc.splitTextToSize(entry.noteMarkdown, maxWidth);
      for (const line of bodyWrapped) {
        ensureSpace(14);
        doc.text(line, margin, y);
        y += 13.5;
      }
    }

    const audioWithTranscript = entry.attachments.filter((a) => a.kind === 'audio' && a.transcript);
    for (const audio of audioWithTranscript) {
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(9.5);
      doc.setTextColor(100, 116, 139);
      const trWrapped = doc.splitTextToSize(`Voice memo transcript: "${audio.transcript}"`, maxWidth);
      ensureSpace(trWrapped.length * 13);
      doc.text(trWrapped, margin, y);
      y += trWrapped.length * 13 + 4;
    }

    if (includePhotos) {
      const photos = entry.attachments.filter((a) => a.kind === 'photo');
      if (photos.length > 0) {
        let px = margin;
        const thumbW = 110;
        const thumbH = 82;
        ensureSpace(thumbH + 12);
        for (const photo of photos) {
          const dataUrl = await fetchImageAsDataUrl(photo.url);
          if (!dataUrl) continue;
          if (px + thumbW > pageWidth - margin) {
            px = margin;
            y += thumbH + 8;
            ensureSpace(thumbH + 12);
          }
          try {
            const fmt = photo.mimeType.includes('png') ? 'PNG' : 'JPEG';
            doc.addImage(dataUrl, fmt, px, y, thumbW, thumbH, undefined, 'FAST');
            px += thumbW + 8;
          } catch {
            // Skip unsupported image formats gracefully
          }
        }
        y += thumbH + 10;
      }
    }

    y += 8;
    doc.setDrawColor(241, 245, 249);
    doc.line(margin, y, pageWidth - margin, y);
    y += 14;
  }

  doc.save(`journal-export-${new Date().toISOString().slice(0, 10)}.pdf`);
}
