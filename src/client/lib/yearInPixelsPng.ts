import type { MoodTier, YearInPixelsData } from '@shared/types';

const MONTHS = ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'];

export function downloadYearInPixelsPng(
  pixels: YearInPixelsData,
  tierColors: Record<MoodTier, string>,
  isDark: boolean
): void {
  const canvas = document.createElement('canvas');
  const scale = 2;
  const width = 520;
  const height = 820;
  canvas.width = width * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.scale(scale, scale);
  ctx.fillStyle = isDark ? '#0f172a' : '#ffffff';
  ctx.fillRect(0, 0, width, height);

  ctx.fillStyle = isDark ? '#f8fafc' : '#0f172a';
  ctx.font = 'bold 24px system-ui, sans-serif';
  ctx.fillText(`Year in Pixels — ${pixels.year}`, 36, 48);

  const startX = 68;
  const startY = 92;
  const cell = 20;
  const gap = 3;

  ctx.font = 'bold 12px system-ui, sans-serif';
  ctx.fillStyle = isDark ? '#94a3b8' : '#64748b';
  for (let m = 0; m < 12; m++) {
    ctx.fillText(MONTHS[m], startX + m * (cell + gap) + 5, startY - 12);
  }

  for (let day = 1; day <= 31; day++) {
    const y = startY + (day - 1) * (cell + gap);
    ctx.fillStyle = isDark ? '#94a3b8' : '#64748b';
    ctx.font = '11px system-ui, sans-serif';
    ctx.fillText(String(day).padStart(2, '0'), 36, y + 14);

    for (let m = 1; m <= 12; m++) {
      const daysInMonth = new Date(Date.UTC(pixels.year, m, 0)).getUTCDate();
      const x = startX + (m - 1) * (cell + gap);
      if (day > daysInMonth) continue;

      const iso = `${pixels.year}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      const info = pixels.days[iso];
      ctx.fillStyle = info ? tierColors[info.primaryTier] : isDark ? '#1e293b' : '#e2e8f0';
      ctx.beginPath();
      ctx.roundRect(x, y, cell, cell, 5);
      ctx.fill();
    }
  }

  const link = document.createElement('a');
  link.download = `year-in-pixels-${pixels.year}.png`;
  link.href = canvas.toDataURL('image/png');
  link.click();
}
