import React, { useEffect, useState } from 'react';
import { useApp } from '../../context/AppContext';
import { apiFetch } from '../../lib/api';

interface SessionItem {
  id: string;
  deviceName: string;
  createdAt: string;
  lastSeenAt: string;
  isCurrent: boolean;
}

interface PasskeyItem {
  id: string;
  deviceName: string;
  createdAt: string;
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  const arr = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) arr[i] = raw.charCodeAt(i);
  return arr;
}

export function RemindersSecuritySettings() {
  const { user, settings, vapidPublicKey, updateSettings, refreshBootstrap, lockNow, showToast } = useApp();
  const [pinInput, setPinInput] = useState('');
  const [timeoutMin, setTimeoutMin] = useState(user?.pinLockTimeoutMinutes ?? 5);
  const [sessions, setSessions] = useState<SessionItem[]>([]);
  const [passkeys, setPasskeys] = useState<PasskeyItem[]>([]);
  const [pushSubscribed, setPushSubscribed] = useState(false);

  useEffect(() => {
    apiFetch<{ sessions: SessionItem[] }>('/api/auth/sessions')
      .then((res) => setSessions(res.sessions))
      .catch(() => undefined);
    apiFetch<{ passkeys: PasskeyItem[] }>('/api/security/passkeys')
      .then((res) => setPasskeys(res.passkeys))
      .catch(() => undefined);
    if ('serviceWorker' in navigator && 'PushManager' in window) {
      navigator.serviceWorker.ready
        .then((reg) => reg.pushManager.getSubscription())
        .then((sub) => setPushSubscribed(Boolean(sub)))
        .catch(() => undefined);
    }
  }, []);

  if (!settings || !user) return null;

  const handleSavePin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\d{4,6}$/.test(pinInput)) {
      showToast('PIN must be 4 to 6 digits');
      return;
    }
    await apiFetch('/api/security/pin', {
      method: 'POST',
      body: JSON.stringify({ pin: pinInput, timeoutMinutes: timeoutMin }),
    });
    setPinInput('');
    showToast('PIN lock enabled');
    await refreshBootstrap();
  };

  const handleDisablePin = async () => {
    await apiFetch('/api/security/pin', {
      method: 'POST',
      body: JSON.stringify({ pin: null }),
    });
    showToast('PIN lock disabled');
    await refreshBootstrap();
  };

  const handleRegisterPasskey = async () => {
    if (!window.PublicKeyCredential) {
      showToast('Passkeys are not supported in this browser');
      return;
    }
    try {
      const { challenge } = await apiFetch<{ challenge: string }>('/api/security/passkeys/challenge', {
        method: 'POST',
        body: JSON.stringify({ kind: 'register' }),
      });
      const cred = (await navigator.credentials.create({
        publicKey: {
          challenge: new TextEncoder().encode(challenge),
          rp: { name: 'Journal', id: window.location.hostname },
          user: {
            id: new TextEncoder().encode(user.id),
            name: user.email,
            displayName: user.displayName,
          },
          pubKeyCredParams: [
            { type: 'public-key', alg: -7 },
            { type: 'public-key', alg: -257 },
          ],
          authenticatorSelection: {
            authenticatorAttachment: 'platform',
            userVerification: 'required',
          },
          timeout: 60000,
        },
      })) as PublicKeyCredential | null;

      if (!cred) return;
      const rawId = btoa(String.fromCharCode(...new Uint8Array(cred.rawId)));
      const res = await apiFetch<{ passkeys: PasskeyItem[] }>('/api/security/passkeys/register', {
        method: 'POST',
        body: JSON.stringify({
          credentialId: rawId,
          publicKeyB64: rawId,
          deviceName: navigator.userAgent.slice(0, 50),
        }),
      });
      setPasskeys(res.passkeys);
      await refreshBootstrap();
      showToast('Passkey added');
    } catch {
      showToast('Passkey registration cancelled');
    }
  };

  const handleTogglePush = async () => {
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
      showToast('Web Push is not supported in this browser');
      return;
    }
    const reg = await navigator.serviceWorker.ready;
    const existing = await reg.pushManager.getSubscription();
    if (existing) {
      await apiFetch('/api/push/subscriptions', {
        method: 'DELETE',
        body: JSON.stringify({ endpoint: existing.endpoint }),
      });
      await existing.unsubscribe();
      setPushSubscribed(false);
      showToast('Push notifications disabled');
      return;
    }

    const perm = await Notification.requestPermission();
    if (perm !== 'granted') {
      showToast('Notification permission denied');
      return;
    }
    if (!vapidPublicKey) {
      showToast('Reminder schedule saved (VAPID keys required for push)');
      return;
    }
    const sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(vapidPublicKey) as unknown as BufferSource,
    });
    const json = sub.toJSON();
    await apiFetch('/api/push/subscriptions', {
      method: 'POST',
      body: JSON.stringify({ endpoint: sub.endpoint, keys: json.keys }),
    });
    setPushSubscribed(true);
    showToast('Push notifications enabled');
  };

  const handleRevokeSession = async (id: string) => {
    await apiFetch(`/api/auth/sessions/${id}`, { method: 'DELETE' });
    setSessions((prev) => prev.filter((s) => s.id !== id));
    showToast('Session revoked');
  };

  return (
    <div className="space-y-8">
      {/* Daily Reminder & Push */}
      <section className="border-t border-[var(--border)] hc-border pt-6 space-y-4">
        <div className="flex items-center justify-between">
          <h2>Daily reminder</h2>
          <input
            type="checkbox"
            aria-label="Enable daily reminder"
            checked={settings.reminderEnabled}
            onChange={(e) => updateSettings({ reminderEnabled: e.target.checked })}
            className="w-4 h-4"
          />
        </div>

        <div className="grid sm:grid-cols-[140px_1fr] gap-3">
          <div className="space-y-1.5">
            <label htmlFor="rem-time" className="block text-xs font-medium text-[var(--ink-secondary)]">
              Time
            </label>
            <input
              id="rem-time"
              type="time"
              value={settings.reminderTime}
              onChange={(e) => updateSettings({ reminderTime: e.target.value })}
              className="field"
            />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="rem-text" className="block text-xs font-medium text-[var(--ink-secondary)]">
              Message
            </label>
            <input
              id="rem-text"
              type="text"
              value={settings.reminderText}
              onChange={(e) => updateSettings({ reminderText: e.target.value })}
              className="field"
            />
          </div>
        </div>

        <div className="flex items-center justify-between pt-3 border-t border-[var(--border)]">
          <span className="text-sm text-[var(--ink-secondary)]">Browser push</span>
          <button
            type="button"
            onClick={handleTogglePush}
            className={pushSubscribed ? 'btn-danger py-1.5 px-3 text-xs' : 'btn-secondary py-1.5 px-3 text-xs'}
          >
            {pushSubscribed ? 'Disable push' : 'Enable push'}
          </button>
        </div>
      </section>

      {/* PIN Lock & Passkeys */}
      <section className="border-t border-[var(--border)] hc-border pt-6 space-y-4">
        <div className="flex items-center justify-between">
          <h2>PIN lock</h2>
          {user.hasPinLock && (
            <button type="button" onClick={lockNow} className="btn-secondary py-1 px-2.5 text-xs">
              Lock now
            </button>
          )}
        </div>

        <form onSubmit={handleSavePin} className="grid sm:grid-cols-[1fr_150px_auto] gap-2">
          <input
            type="password"
            inputMode="numeric"
            pattern="\d{4,6}"
            maxLength={6}
            aria-label="PIN"
            value={pinInput}
            onChange={(e) => setPinInput(e.target.value.replace(/\D/g, ''))}
            placeholder={user.hasPinLock ? 'New 4–6 digit PIN' : '4–6 digit PIN'}
            className="field"
          />
          <select
            aria-label="Auto-lock timeout"
            value={timeoutMin}
            onChange={(e) => setTimeoutMin(Number(e.target.value))}
            className="field text-xs"
          >
            <option value={1}>Auto-lock: 1 min</option>
            <option value={5}>Auto-lock: 5 min</option>
            <option value={15}>Auto-lock: 15 min</option>
            <option value={0}>Manual only</option>
          </select>
          <div className="flex gap-2">
            <button type="submit" className="btn-primary text-xs">
              {user.hasPinLock ? 'Update' : 'Enable'}
            </button>
            {user.hasPinLock && (
              <button type="button" onClick={handleDisablePin} className="btn-danger text-xs">
                Disable
              </button>
            )}
          </div>
        </form>

        <div className="pt-4 border-t border-[var(--border)] space-y-3">
          <div className="flex items-center justify-between">
            <h3>Passkeys ({passkeys.length})</h3>
            <button type="button" onClick={handleRegisterPasskey} className="btn-secondary py-1.5 px-3 text-xs">
              Add passkey
            </button>
          </div>
          {passkeys.length > 0 && (
            <div className="divide-y divide-[var(--border)]">
              {passkeys.map((pk) => (
                <div key={pk.id} className="flex items-center justify-between py-2.5 text-sm">
                  <span className="truncate">{pk.deviceName}</span>
                  <button
                    type="button"
                    onClick={async () => {
                      await apiFetch(`/api/security/passkeys/${pk.id}`, { method: 'DELETE' });
                      setPasskeys((prev) => prev.filter((x) => x.id !== pk.id));
                      await refreshBootstrap();
                    }}
                    className="text-xs font-medium text-[var(--ink-secondary)] hover:text-[var(--danger)] cursor-pointer"
                  >
                    Remove
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Active Sessions */}
      <section className="border-t border-[var(--border)] hc-border pt-6 space-y-3">
        <h2>Devices ({sessions.length})</h2>
        <div className="divide-y divide-[var(--border)]">
          {sessions.map((s) => (
            <div key={s.id} className="flex items-center justify-between gap-4 py-3">
              <div className="min-w-0">
                <div className="text-sm font-medium truncate">
                  {s.deviceName}
                  {s.isCurrent && <span className="meta text-[var(--accent)]"> · Current</span>}
                </div>
                <div className="meta mt-0.5">{s.lastSeenAt.slice(0, 16).replace('T', ' ')} UTC</div>
              </div>
              {!s.isCurrent && (
                <button
                  type="button"
                  onClick={() => handleRevokeSession(s.id)}
                  className="text-xs font-medium text-[var(--ink-secondary)] hover:text-[var(--danger)] cursor-pointer shrink-0"
                >
                  Revoke
                </button>
              )}
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
