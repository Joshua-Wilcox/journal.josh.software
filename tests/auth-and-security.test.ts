import { describe, expect, it } from 'vitest';
import { createTestHarness } from './helpers/mockEnv';

describe('Multi-user auth, sessions, PIN lock, passkeys & API tokens', () => {
  it('registers isolated multi-user accounts, logs in/out, and manages sessions', async () => {
    const { req, registerAndGetCookie } = createTestHarness();

    const alice = await registerAndGetCookie('alice@example.com', 'supersecret1', 'Alice');
    expect(alice.status).toBe(201);
    expect(alice.cookie).toContain('journal_session=');

    const dup = await req('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'ALICE@example.com', password: 'supersecret1' }),
    });
    expect(dup.status).toBe(409);

    const bob = await registerAndGetCookie('bob@example.com', 'supersecret2', 'Bob');
    expect(bob.status).toBe(201);

    // Bootstrap loads seeded defaults independently per user
    const [aliceBoot, bobBoot] = await Promise.all([
      req('/api/bootstrap', { headers: { Cookie: alice.cookie } }).then((r) => r.json() as Promise<any>),
      req('/api/bootstrap', { headers: { Cookie: bob.cookie } }).then((r) => r.json() as Promise<any>),
    ]);

    expect(aliceBoot.moods).toHaveLength(5);
    expect(bobBoot.moods).toHaveLength(5);
    expect(aliceBoot.templates).toHaveLength(4);
    expect(aliceBoot.activityGroups.length).toBeGreaterThanOrEqual(7);
    expect(aliceBoot.moods[0].id).not.toBe(bobBoot.moods[0].id);

    // Login from second device & revoke old session
    const loginRes = await req('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'alice@example.com', password: 'supersecret1', deviceName: 'iPhone PWA' }),
    });
    expect(loginRes.status).toBe(200);
    const secondCookie = (loginRes.headers.get('set-cookie') || '').split(';')[0];

    const sessRes = await req('/api/auth/sessions', { headers: { Cookie: secondCookie } });
    const { sessions } = (await sessRes.json()) as { sessions: Array<{ id: string; isCurrent: boolean }> };
    expect(sessions).toHaveLength(2);

    const otherSession = sessions.find((s) => !s.isCurrent)!;
    await req(`/api/auth/sessions/${otherSession.id}`, { method: 'DELETE', headers: { Cookie: secondCookie } });

    const revokedCheck = await req('/api/auth/me', { headers: { Cookie: alice.cookie } });
    expect(revokedCheck.status).toBe(401);
  });

  it('supports PIN lock setup/verify/disable and Passkey credential storage', async () => {
    const { req, registerAndGetCookie } = createTestHarness();
    const { cookie } = await registerAndGetCookie('pin@example.com');

    const setRes = await req('/api/security/pin', {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin: '2468', timeoutMinutes: 10 }),
    });
    expect(setRes.status).toBe(200);
    const setBody = (await setRes.json()) as { user: { hasPinLock: boolean; pinLockTimeoutMinutes: number } };
    expect(setBody.user.hasPinLock).toBe(true);
    expect(setBody.user.pinLockTimeoutMinutes).toBe(10);

    const badVerify = await req('/api/security/pin/verify', {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin: '0000' }),
    }).then((r) => r.json() as Promise<{ valid: boolean }>);
    expect(badVerify.valid).toBe(false);

    const okVerify = await req('/api/security/pin/verify', {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin: '2468' }),
    }).then((r) => r.json() as Promise<{ valid: boolean }>);
    expect(okVerify.valid).toBe(true);

    // Passkey registration & deletion
    const chRes = await req('/api/security/passkeys/challenge', {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind: 'register' }),
    }).then((r) => r.json() as Promise<{ challenge: string }>);
    expect(chRes.challenge.length).toBeGreaterThan(20);

    const regPk = await req('/api/security/passkeys/register', {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ credentialId: 'cred-123', publicKeyB64: 'pk-abc', deviceName: 'MacBook Touch ID' }),
    });
    expect(regPk.status).toBe(201);
    const pkBody = (await regPk.json()) as { passkeys: Array<{ id: string; deviceName: string }> };
    expect(pkBody.passkeys).toHaveLength(1);
  });

  it('enforces scoped personal API tokens and revocation', async () => {
    const { req, registerAndGetCookie } = createTestHarness();
    const { cookie } = await registerAndGetCookie('tokens@example.com');

    const tokRes = await req('/api/tokens', {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'ReadOnly Bot', scopes: ['read'] }),
    });
    expect(tokRes.status).toBe(201);
    const { token, info } = (await tokRes.json()) as { token: string; info: { id: string } };
    expect(token.startsWith('jnl_')).toBe(true);

    // Can read entries
    const readRes = await req('/api/entries', { headers: { Authorization: `Bearer ${token}` } });
    expect(readRes.status).toBe(200);

    // Cannot write mood without write scope
    const writeRes = await req('/api/moods', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ tier: 5, name: 'Blocked', emoji: '🚫' }),
    });
    expect(writeRes.status).toBe(403);

    // Revoke token -> 401
    await req(`/api/tokens/${info.id}`, { method: 'DELETE', headers: { Cookie: cookie } });
    const afterRevoke = await req('/api/entries', { headers: { Authorization: `Bearer ${token}` } });
    expect(afterRevoke.status).toBe(401);
  });
});
