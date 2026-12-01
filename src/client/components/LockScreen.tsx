import React, { useState } from 'react';
import { Fingerprint, Lock, Delete } from 'lucide-react';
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
      // Allow immediate unlock for 4-digit PINs while still supporting 6-digit via submit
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
      setError('Biometric Passkey not supported on this browser');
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
        setError('No passkey registered yet');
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
      setError('Biometric unlock cancelled or failed');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/95 backdrop-blur-md p-4">
      <div className="w-full max-w-xs text-center space-y-6 text-white">
        <div className="space-y-2">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center">
            <Lock className="w-7 h-7 text-emerald-400" />
          </div>
          <h2 className="text-xl font-bold">Journal Locked</h2>
          <p className="text-xs text-slate-400">Enter your PIN to unlock {user?.displayName}&apos;s diary</p>
        </div>

        <div className="flex justify-center gap-3">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <div
              key={i}
              className={`w-3.5 h-3.5 rounded-full border-2 transition ${
                i < pin.length
                  ? 'bg-emerald-400 border-emerald-400 scale-110'
                  : 'border-slate-600'
              }`}
            />
          ))}
        </div>

        {error && <p className="text-xs text-rose-400">{error}</p>}

        <div className="grid grid-cols-3 gap-3">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => handleDigit(d)}
              className="h-14 rounded-2xl bg-slate-800 hover:bg-slate-700 active:scale-95 text-xl font-semibold transition cursor-pointer"
            >
              {d}
            </button>
          ))}
          <button
            type="button"
            onClick={handleBiometric}
            disabled={!user?.hasPasskey}
            title="Unlock with Biometrics / Passkey"
            className="h-14 rounded-2xl bg-slate-800/60 hover:bg-slate-700 disabled:opacity-30 flex items-center justify-center transition cursor-pointer"
          >
            <Fingerprint className="w-6 h-6 text-emerald-400" />
          </button>
          <button
            type="button"
            onClick={() => handleDigit('0')}
            className="h-14 rounded-2xl bg-slate-800 hover:bg-slate-700 active:scale-95 text-xl font-semibold transition cursor-pointer"
          >
            0
          </button>
          <button
            type="button"
            onClick={() => setPin((p) => p.slice(0, -1))}
            className="h-14 rounded-2xl bg-slate-800/60 hover:bg-slate-700 flex items-center justify-center transition cursor-pointer"
          >
            <Delete className="w-5 h-5" />
          </button>
        </div>

        {pin.length >= 4 && (
          <button
            type="button"
            onClick={() => verify(pin)}
            disabled={verifying}
            className="w-full py-2.5 rounded-xl bg-emerald-500 text-slate-950 font-semibold cursor-pointer"
          >
            Unlock
          </button>
        )}
      </div>
    </div>
  );
}
