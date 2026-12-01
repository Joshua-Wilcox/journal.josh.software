import { describe, expect, it } from 'vitest';
import { createTestHarness } from './helpers/mockEnv';

describe('Daylio CSV import/export, Full JSON Backup/Restore, Clear Data & Delete Account', () => {
  it('imports official Daylio CSV (with 12h time, multiline notes, custom moods/activities) and exports round-trip CSV', async () => {
    const { req, registerAndGetCookie } = createTestHarness();
    const { cookie } = await registerAndGetCookie('csv@example.com');

    const daylioCsv = [
      'full_date,date,weekday,time,mood,activities,note_title,note',
      '2026-10-15,Oct 15,Thursday,8:30 PM,Ecstatic,"Exercise | Reading | Cold Plunge",Great evening,"Line one\nLine two with ""quotes"""',
      '2026-10-16,Oct 16,Friday,09:15,Meh,Work | Coffee,,Quick check-in',
    ].join('\n');

    const impRes = await req('/api/import/daylio-csv', {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ csv: daylioCsv }),
    });
    expect(impRes.status).toBe(200);
    const imp = (await impRes.json()) as any;
    expect(imp.importedCount).toBe(2);
    expect(imp.createdMoods).toBe(1); // Ecstatic
    expect(imp.createdActivities).toBe(1); // Cold Plunge

    // Re-importing same CSV skips duplicates cleanly
    const impDup = (
      await req('/api/import/daylio-csv', {
        method: 'POST',
        headers: { Cookie: cookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({ csv: daylioCsv }),
      }).then((r) => r.json())
    ) as any;
    expect(impDup.importedCount).toBe(0);
    expect(impDup.skippedDuplicates).toBe(2);

    // Export CSV contains imported entries with 24h normalized time and escaped multiline notes
    const exportedCsv = await req('/api/export/csv', { headers: { Cookie: cookie } }).then((r) => r.text());
    expect(exportedCsv).toContain('2026-10-15');
    expect(exportedCsv).toContain('20:30');
    expect(exportedCsv).toContain('Ecstatic');
    expect(exportedCsv).toContain('Cold Plunge');
    expect(exportedCsv).toContain('Line two with ""quotes""');
  });

  it('exports full backup JSON, clears data, restores backup, and permanently deletes account', async () => {
    const { req, registerAndGetCookie, mediaStore } = createTestHarness();
    const { cookie } = await registerAndGetCookie('backup@example.com');

    // Create API token to verify clear-data preserves tokens & account
    const { token } = (
      await req('/api/tokens', {
        method: 'POST',
        headers: { Cookie: cookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'KeepMe', scopes: ['read', 'write', 'analytics'] }),
      }).then((r) => r.json())
    ) as any;

    const boot = (await req('/api/bootstrap', { headers: { Cookie: cookie } }).then((r) => r.json())) as any;
    const entry = (
      await req('/api/entries', {
        method: 'POST',
        headers: { Cookie: cookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          moodId: boot.moods[0].id,
          entryDate: '2026-11-01',
          entryTime: '12:00',
          noteMarkdown: 'Precious memory to back up',
        }),
      }).then((r) => r.json() as Promise<any>)
    ).entry;

    const fd = new FormData();
    fd.append('kind', 'photo');
    fd.append('file', new File([new Uint8Array([1, 2, 3])], 'a.jpg', { type: 'image/jpeg' }));
    await req(`/api/entries/${entry.id}/attachments`, { method: 'POST', headers: { Cookie: cookie }, body: fd });
    expect(mediaStore.size).toBe(1);

    // Export full backup
    const backup = await req('/api/backup', { headers: { Cookie: cookie } }).then((r) => r.json());
    expect((backup as any).version).toBe(1);
    expect((backup as any).entries).toHaveLength(1);

    // Clear all data -> entries & R2 gone, defaults re-seeded, API token still works!
    const clearRes = await req('/api/account/clear-data', { method: 'POST', headers: { Cookie: cookie } });
    expect(clearRes.status).toBe(200);
    expect(mediaStore.size).toBe(0);

    const afterClearEntries = (
      await req('/api/entries', { headers: { Authorization: `Bearer ${token}` } }).then((r) => r.json())
    ) as any;
    expect(afterClearEntries.entries).toHaveLength(0);

    // Restore backup -> entry is back!
    const restoreRes = await req('/api/backup/restore', {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify(backup),
    });
    expect(restoreRes.status).toBe(200);
    expect(((await restoreRes.json()) as any).entriesRestored).toBe(1);

    const afterRestore = (await req('/api/entries', { headers: { Cookie: cookie } }).then((r) => r.json())) as any;
    expect(afterRestore.entries[0].noteMarkdown).toBe('Precious memory to back up');

    // Delete account -> session & API token no longer valid
    const delRes = await req('/api/account', { method: 'DELETE', headers: { Cookie: cookie } });
    expect(delRes.status).toBe(200);
    const afterDel = await req('/api/entries', { headers: { Authorization: `Bearer ${token}` } });
    expect(afterDel.status).toBe(401);
  });
});
