export interface JournalCsvRow {
  fullDate: string; // YYYY-MM-DD
  date: string;
  weekday: string;
  time: string; // HH:MM
  mood: string;
  activities: string[];
  noteTitle: string;
  note: string;
}

function escapeCsvCell(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

export function serializeEntriesCsv(rows: JournalCsvRow[]): string {
  const header = 'full_date,date,weekday,time,mood,activities,note_title,note';
  const lines = rows.map((r) =>
    [
      r.fullDate,
      r.date,
      r.weekday,
      r.time,
      r.mood,
      r.activities.join(' | '),
      r.noteTitle,
      r.note,
    ]
      .map((cell) => escapeCsvCell(cell ?? ''))
      .join(',')
  );
  return [header, ...lines].join('\n');
}

/**
 * RFC 4180 compliant CSV parser supporting multi-line quoted notes and escaped quotes.
 */
export function parseCsvMatrix(csvText: string): string[][] {
  const clean = csvText.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r') {
      if (clean[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((cell) => cell.trim() !== ''));
}

function normalizeTimeTo24h(rawTime: string): string {
  const trimmed = rawTime.trim();
  const ampmMatch = /^(\d{1,2}):(\d{2})\s*(AM|PM)$/i.exec(trimmed);
  if (ampmMatch) {
    let h = Number(ampmMatch[1]);
    const m = ampmMatch[2];
    const meridian = ampmMatch[3].toUpperCase();
    if (meridian === 'PM' && h < 12) h += 12;
    if (meridian === 'AM' && h === 12) h = 0;
    return `${String(h).padStart(2, '0')}:${m}`;
  }
  const h24Match = /^(\d{1,2}):(\d{2})/.exec(trimmed);
  if (h24Match) {
    return `${String(Number(h24Match[1])).padStart(2, '0')}:${h24Match[2]}`;
  }
  return '12:00';
}

export function parseEntriesCsv(csvText: string): JournalCsvRow[] {
  const matrix = parseCsvMatrix(csvText);
  if (matrix.length < 2) return [];

  const headers = matrix[0].map((h) => h.trim().toLowerCase());
  const idx = (name: string, fallback: number) => {
    const pos = headers.indexOf(name);
    return pos >= 0 ? pos : fallback;
  };

  const fullDateIdx = idx('full_date', 0);
  const dateIdx = idx('date', 1);
  const weekdayIdx = idx('weekday', 2);
  const timeIdx = idx('time', 3);
  const moodIdx = idx('mood', 4);
  const activitiesIdx = idx('activities', 5);
  const noteTitleIdx = headers.includes('note_title') ? headers.indexOf('note_title') : -1;
  const noteIdx = headers.includes('note') ? headers.indexOf('note') : noteTitleIdx >= 0 ? 7 : 6;

  const out: JournalCsvRow[] = [];
  for (let i = 1; i < matrix.length; i++) {
    const r = matrix[i];
    const fullDate = (r[fullDateIdx] || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fullDate)) continue;
    const mood = (r[moodIdx] || '').trim();
    if (!mood) continue;
    const rawActs = (r[activitiesIdx] || '').trim();
    const activities = rawActs
      ? rawActs
          .split('|')
          .map((a) => a.trim())
          .filter(Boolean)
      : [];
    out.push({
      fullDate,
      date: (r[dateIdx] || '').trim(),
      weekday: (r[weekdayIdx] || '').trim(),
      time: normalizeTimeTo24h(r[timeIdx] || '12:00'),
      mood,
      activities,
      noteTitle: noteTitleIdx >= 0 ? (r[noteTitleIdx] || '').trim() : '',
      note: (r[noteIdx] || '').trim(),
    });
  }
  return out;
}
