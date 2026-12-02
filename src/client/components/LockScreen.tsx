import React, { useState } from 'react';
import { apiFetch } from '../lib/api';
import { useApp } from '../context/AppContext';

export function LockScreen() {
  const { user, unlockApp } = useApp();
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);

  const verify = async (candidate: string) => {
    setVerifying(true);
    setError(null);
    try {
      const { valid } = await apiFetch<{ valid: boolean }>('/api/security/pin/verify', {
        method: 'POST',
        body: JSON.stringify({ pin: candidate }),
      });
      if (valid) {
        unlockApp();
      } else {
        setError('Incorrect PIN');
        setPin('');
      }
    } catch {
      setError('Could not verify PIN');
    } finally {
      setVerifying(false);
    }
  };

  const handleDigit = (d: string) => {
    if (pin.length >= 6 || verifying) return;
    const next = pin + d;
    setPin(next);
    setError(null);
    if (next.length === 4) {
      apiFetch<{ valid: boolean }>('/api/security/pin/verify', {
        method: 'POST',
        body: JSON.stringify({ pin: next }),
      })
        .then(({ valid }) => {
          if (valid) unlockApp();
        })
        .catch(() => undefined);
    }
  };

  const handleBiometric = async () => {
    if (!window.PublicKeyCredential) {
      setError('Passkeys are not supported in this browser');
      return;
    }
    try {
      const { challenge, passkeys } = await apiFetch<{
        challenge: string;
        passkeys: Array<{ credentialId: string }>;
      }>('/api/security/passkeys/challenge', {
        method: 'POST',
        body: JSON.stringify({ kind: 'unlock' }),
      });
      if (!passkeys.length) {
        setError('No passkey registered');
        return;
      }
      const cred = await navigator.credentials.get({
        publicKey: {
          challenge: new TextEncoder().encode(challenge),
          userVerification: 'required',
          timeout: 60000,
        },
      });
      if (cred) unlockApp();
    } catch {
      setError('Passkey unlock failed');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--bg-canvas)] text-[var(--ink)] p-6">
      <div className="w-full max-w-[280px] space-y-8">
        <div className="space-y-4">
          <h1>Locked</h1>
          <div className="flex gap-3" aria-label={`PIN length ${pin.length}`}>
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <span
                key={i}
                className={`w-2.5 h-2.5 rounded-full border transition ${
                  i < pin.length
                    ? 'bg-[var(--ink)] border-[var(--ink)]'
                    : 'border-[var(--border-strong)] bg-transparent'
                }`}
              />
            ))}
          </div>
          {error && <p className="text-sm text-[var(--danger)]">{error}</p>}
        </div>

        <div className="grid grid-cols-3 gap-2">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => handleDigit(d)}
              className="h-12 rounded-[4px] border border-[var(--border)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-subtle)] font-mono text-base font-medium cursor-pointer transition"
            >
              {d}
            </button>
          ))}
          <button
            type="button"
            onClick={handleBiometric}
            disabled={!user?.hasPasskey}
            className="h-12 rounded-[4px] border border-[var(--border)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-subtle)] disabled:opacity-35 text-xs font-medium cursor-pointer transition"
          >
            Passkey
          </button>
          <button
            type="button"
            onClick={() => handleDigit('0')}
            className="h-12 rounded-[4px] border border-[var(--border)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-subtle)] font-mono text-base font-medium cursor-pointer transition"
          >
            0
          </button>
          <button
            type="button"
            onClick={() => setPin((p) => p.slice(0, -1))}
            className="h-12 rounded-[4px] border border-[var(--border)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-subtle)] text-xs font-medium cursor-pointer transition"
          >
            Delete
          </button>
        </div>

        {pin.length >= 4 && (
          <button
            type="button"
            onClick={() => verify(pin)}
            disabled={verifying}
            className="btn-primary w-full py-2.5"
          >
            Unlock
          </button>
        )}
      </div>
    </div>
  );
}
