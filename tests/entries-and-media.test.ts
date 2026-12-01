import { describe, expect, it } from 'vitest';
import { createTestHarness } from './helpers/mockEnv';

describe('Entries, offline idempotency, search, up to 9 photos, voice transcription & tenant media isolation', () => {
  it('supports idempotent offline clientId, full-text search over notes & transcripts, and filters', async () => {
    const { req, registerAndGetCookie } = createTestHarness({
      ai: {
        async run() {
          return { text: 'Spoke about mountain hiking and fresh espresso' };
        },
      },
    });
    const { cookie } = await registerAndGetCookie('entries@example.com');
    const boot = (await req('/api/bootstrap', { headers: { Cookie: cookie } }).then((r) => r.json())) as any;
    const radMood = boot.moods.find((m: any) => m.tier === 5);
    const badMood = boot.moods.find((m: any) => m.tier === 2);

    // Offline clientId idempotency
    const e1 = (
      await req('/api/entries', {
        method: 'POST',
        headers: { Cookie: cookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          moodId: radMood.id,
          entryDate: '2026-11-10',
          entryTime: '09:30',
          noteTitle: 'Summit Sunrise',
          noteMarkdown: 'Climbed early and felt unstoppable.',
          clientId: 'offline-uuid-1',
        }),
      }).then((r) => r.json() as Promise<any>)
    ).entry;

    const e1Dup = (
      await req('/api/entries', {
        method: 'POST',
        headers: { Cookie: cookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          moodId: radMood.id,
          entryDate: '2026-11-10',
          entryTime: '09:30',
          noteMarkdown: 'Climbed early and felt unstoppable.',
          clientId: 'offline-uuid-1',
        }),
      }).then((r) => r.json() as Promise<any>)
    ).entry;
    expect(e1Dup.id).toBe(e1.id);

    // Upload voice memo -> auto-transcribed via Workers AI binding
    const audioFd = new FormData();
    audioFd.append('kind', 'audio');
    audioFd.append('durationSeconds', '12');
    audioFd.append('file', new File([new Uint8Array([1, 2, 3, 4])], 'memo.webm', { type: 'audio/webm' }));
    const audioRes = await req(`/api/entries/${e1.id}/attachments`, {
      method: 'POST',
      headers: { Cookie: cookie },
      body: audioFd,
    });
    expect(audioRes.status).toBe(201);
    const { attachment } = (await audioRes.json()) as any;
    expect(attachment.transcript).toBe('Spoke about mountain hiking and fresh espresso');

    // Second entry without audio
    await req('/api/entries', {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        moodId: badMood.id,
        entryDate: '2026-11-11',
        entryTime: '21:00',
        noteMarkdown: 'Long commute in the rain.',
      }),
    });

    // Search matching voice transcript!
    const searchRes = (await req('/api/entries?q=espresso', { headers: { Cookie: cookie } }).then((r) => r.json())) as any;
    expect(searchRes.entries).toHaveLength(1);
    expect(searchRes.entries[0].id).toBe(e1.id);

    // Filter hasAudio=true
    const audioFilter = (await req('/api/entries?hasAudio=true', { headers: { Cookie: cookie } }).then((r) => r.json())) as any;
    expect(audioFilter.entries).toHaveLength(1);
  });

  it('enforces max 9 photos per entry, serves gallery & isolates R2 media across users', async () => {
    const { req, registerAndGetCookie, mediaStore } = createTestHarness();
    const alice = await registerAndGetCookie('alice-media@example.com');
    const bob = await registerAndGetCookie('bob-media@example.com');

    const boot = (await req('/api/bootstrap', { headers: { Cookie: alice.cookie } }).then((r) => r.json())) as any;
    const entry = (
      await req('/api/entries', {
        method: 'POST',
        headers: { Cookie: alice.cookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({ moodId: boot.moods[0].id, entryDate: '2026-11-15', entryTime: '14:00' }),
      }).then((r) => r.json() as Promise<any>)
    ).entry;

    let firstPhotoUrl = '';
    for (let i = 0; i < 9; i++) {
      const fd = new FormData();
      fd.append('kind', 'photo');
      fd.append('file', new File([new Uint8Array([0xff, 0xd8, i])], `pic-${i}.jpg`, { type: 'image/jpeg' }));
      const r = await req(`/api/entries/${entry.id}/attachments`, {
        method: 'POST',
        headers: { Cookie: alice.cookie },
        body: fd,
      });
      expect(r.status).toBe(201);
      if (i === 0) firstPhotoUrl = ((await r.json()) as any).attachment.url;
    }

    // 10th photo rejected
    const tenthFd = new FormData();
    tenthFd.append('kind', 'photo');
    tenthFd.append('file', new File([new Uint8Array([0xff, 0xd8, 99])], 'pic-10.jpg', { type: 'image/jpeg' }));
    const tenthRes = await req(`/api/entries/${entry.id}/attachments`, {
      method: 'POST',
      headers: { Cookie: alice.cookie },
      body: tenthFd,
    });
    expect(tenthRes.status).toBe(400);
    expect(((await tenthRes.json()) as any).error).toBe('MAX_PHOTOS_EXCEEDED');

    // Photo gallery lists all 9 photos
    const gal = (await req('/api/gallery', { headers: { Cookie: alice.cookie } }).then((r) => r.json())) as any;
    expect(gal.photos).toHaveLength(9);

    // Alice can stream her photo, Bob gets 403
    const aliceMedia = await req(firstPhotoUrl, { headers: { Cookie: alice.cookie } });
    expect(aliceMedia.status).toBe(200);
    const bobMedia = await req(firstPhotoUrl, { headers: { Cookie: bob.cookie } });
    expect(bobMedia.status).toBe(403);

    // Deleting entry cleans up all 9 R2 objects
    expect(mediaStore.size).toBe(9);
    await req(`/api/entries/${entry.id}`, { method: 'DELETE', headers: { Cookie: alice.cookie } });
    expect(mediaStore.size).toBe(0);
  });
});
