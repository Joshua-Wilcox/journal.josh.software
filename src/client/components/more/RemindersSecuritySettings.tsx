import React, { useEffect, useState } from 'react';
import { Bell, Lock, Fingerprint, Smartphone, Trash2 } from 'lucide-react';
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
      showToast('Passkeys / WebAuthn not supported in this browser');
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
          rp: { name: 'Daylio Cloud Journal', id: window.location.hostname },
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
      showToast('Biometric passkey added');
    } catch {
      showToast('Passkey registration cancelled');
    }
  };

  const handleTogglePush = async () => {
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
      showToast('Web Push is not supported in this browser (on iOS, install to Home Screen first)');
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
      showToast('Push notifications disabled on this device');
      return;
    }

    const perm = await Notification.requestPermission();
    if (perm !== 'granted') {
      showToast('Notification permission denied');
      return;
    }
    if (!vapidPublicKey) {
      showToast('Reminder schedule saved (configure VAPID keys on Cloudflare Worker to enable Web Push delivery)');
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
    showToast('Device session revoked');
  };

  return (
    <div className="space-y-5">
      {/* Daily Reminders & Web Push */}
      <div className="hc-card p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Bell className="w-4 h-4 text-emerald-500" />
            <h3 className="font-bold text-sm">Daily Check-In Reminder</h3>
          </div>
          <input
            type="checkbox"
            checked={settings.reminderEnabled}
            onChange={(e) => updateSettings({ reminderEnabled: e.target.checked })}
            className="w-5 h-5 accent-emerald-600"
          />
        </div>

        <div className="grid sm:grid-cols-[140px_1fr] gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-500 mb-1">Time</label>
            <input
              type="time"
              value={settings.reminderTime}
              onChange={(e) => updateSettings({ reminderTime: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-500 mb-1">Custom Message</label>
            <input
              type="text"
              value={settings.reminderText}
              onChange={(e) => updateSettings({ reminderText: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm"
            />
          </div>
        </div>

        <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800">
          <div className="text-xs text-slate-500">
            Browser Push Notifications (dispatched via Cloudflare Cron Triggers)
          </div>
          <button
            type="button"
            onClick={handleTogglePush}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold cursor-pointer ${
              pushSubscribed
                ? 'bg-rose-50 dark:bg-rose-950 text-rose-600'
                : 'bg-emerald-600 text-white'
            }`}
          >
            {pushSubscribed ? 'Disable Push' : 'Enable Push'}
          </button>
        </div>
      </div>

      {/* PIN Lock & Biometric Passkey */}
      <div className="hc-card p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Lock className="w-4 h-4 text-violet-500" />
            <h3 className="font-bold text-sm">PIN Lock & Biometric Passkey</h3>
          </div>
          {user.hasPinLock && (
            <button
              type="button"
              onClick={lockNow}
              className="px-3 py-1 rounded-lg bg-violet-100 dark:bg-violet-950 text-violet-700 dark:text-violet-300 text-xs font-semibold cursor-pointer"
            >
              Lock Now
            </button>
          )}
        </div>

        <form onSubmit={handleSavePin} className="grid sm:grid-cols-[1fr_140px_auto] gap-2">
          <input
            type="password"
            inputMode="numeric"
            pattern="\d{4,6}"
            maxLength={6}
            value={pinInput}
            onChange={(e) => setPinInput(e.target.value.replace(/\D/g, ''))}
            placeholder={user.hasPinLock ? 'Enter new 4-6 digit PIN' : 'Set 4-6 digit PIN'}
            className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm"
          />
          <select
            value={timeoutMin}
            onChange={(e) => setTimeoutMin(Number(e.target.value))}
            className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
          >
            <option value={1}>Auto-lock: 1 min</option>
            <option value={5}>Auto-lock: 5 min</option>
            <option value={15}>Auto-lock: 15 min</option>
            <option value={0}>Manual lock only</option>
          </select>
          <div className="flex gap-2">
            <button type="submit" className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold cursor-pointer">
              {user.hasPinLock ? 'Update PIN' : 'Enable PIN'}
            </button>
            {user.hasPinLock && (
              <button
                type="button"
                onClick={handleDisablePin}
                className="px-3 py-2 rounded-xl bg-rose-50 dark:bg-rose-950 text-rose-600 text-xs font-semibold cursor-pointer"
              >
                Disable
              </button>
            )}
          </div>
        </form>

        <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-semibold">
              <Fingerprint className="w-4 h-4 text-emerald-500" />
              Face ID / Touch ID / Windows Hello Passkeys ({passkeys.length})
            </div>
            <button
              type="button"
              onClick={handleRegisterPasskey}
              className="px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-semibold cursor-pointer"
            >
              Add Passkey
            </button>
          </div>
          {passkeys.map((pk) => (
            <div key={pk.id} className="flex items-center justify-between text-xs p-2 rounded-xl bg-slate-50 dark:bg-slate-800/50">
              <span className="truncate">{pk.deviceName}</span>
              <button
                type="button"
                onClick={async () => {
                  await apiFetch(`/api/security/passkeys/${pk.id}`, { method: 'DELETE' });
                  setPasskeys((prev) => prev.filter((x) => x.id !== pk.id));
                  await refreshBootstrap();
                }}
                className="text-rose-500 p-1 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* Multi-Device Active Sessions */}
      <div className="hc-card p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
        <div className="flex items-center gap-2">
          <Smartphone className="w-4 h-4 text-sky-500" />
          <h3 className="font-bold text-sm">Synced Devices ({sessions.length})</h3>
        </div>
        <div className="space-y-2">
          {sessions.map((s) => (
            <div key={s.id} className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 text-xs">
              <div className="min-w-0">
                <div className="font-semibold truncate">
                  {s.deviceName} {s.isCurrent && <span className="text-emerald-600">(This device)</span>}
                </div>
                <div className="text-slate-500">Last active: {s.lastSeenAt.slice(0, 16).replace('T', ' ')} UTC</div>
              </div>
              {!s.isCurrent && (
                <button
                  type="button"
                  onClick={() => handleRevokeSession(s.id)}
                  className="text-rose-500 font-semibold px-2 py-1 hover:bg-rose-50 dark:hover:bg-rose-950 rounded-lg cursor-pointer"
                >
                  Revoke
                </button>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
