import React, { useState } from 'react';
import { apiFetch, ApiError } from '../lib/api';
import { useApp } from '../context/AppContext';

export function AuthScreen() {
  const { refreshBootstrap } = useApp();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
      if (mode === 'register') {
        await apiFetch('/api/auth/register', {
          method: 'POST',
          body: JSON.stringify({ email, password, displayName, timezone: tz }),
        });
      } else {
        await apiFetch('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({ email, password }),
        });
      }

      const params = new URLSearchParams(window.location.search);
      const returnTo = params.get('returnTo');
      if (
        returnTo &&
        ((returnTo.startsWith('/oauth/') && !returnTo.startsWith('//')) ||
          returnTo.startsWith(window.location.origin + '/oauth/'))
      ) {
        window.location.href = returnTo;
        return;
      }

      await refreshBootstrap();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Authentication failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="min-h-screen bg-[var(--bg-canvas)] text-[var(--ink)] flex items-start md:items-center justify-center px-6 py-16">
      <div className="w-full max-w-[360px]">
        <h1 className="mb-8">Journal</h1>

        <div className="flex gap-6 border-b border-[var(--border)] mb-6" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'login'}
            onClick={() => {
              setMode('login');
              setError(null);
            }}
            className={`pb-2.5 text-sm font-medium border-b-2 -mb-px transition cursor-pointer ${
              mode === 'login'
                ? 'border-[var(--ink)] text-[var(--ink)]'
                : 'border-transparent text-[var(--ink-secondary)] hover:text-[var(--ink)]'
            }`}
          >
            Sign in
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'register'}
            onClick={() => {
              setMode('register');
              setError(null);
            }}
            className={`pb-2.5 text-sm font-medium border-b-2 -mb-px transition cursor-pointer ${
              mode === 'register'
                ? 'border-[var(--ink)] text-[var(--ink)]'
                : 'border-transparent text-[var(--ink-secondary)] hover:text-[var(--ink)]'
            }`}
          >
            Create account
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {mode === 'register' && (
            <div className="space-y-1.5">
              <label htmlFor="auth-name" className="block text-sm font-medium text-[var(--ink)]">
                Name
              </label>
              <input
                id="auth-name"
                type="text"
                required
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Your name"
                className="field"
              />
            </div>
          )}

          <div className="space-y-1.5">
            <label htmlFor="auth-email" className="block text-sm font-medium text-[var(--ink)]">
              Email
            </label>
            <input
              id="auth-email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@example.com"
              className="field"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="auth-password" className="block text-sm font-medium text-[var(--ink)]">
              Password
            </label>
            <input
              id="auth-password"
              type="password"
              required
              minLength={8}
              autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="At least 8 characters"
              className="field"
            />
          </div>

          {error && (
            <p
              role="alert"
              className="text-sm text-[var(--danger-ink)] bg-[var(--danger-subtle)] border border-[var(--danger)] rounded-[4px] px-3 py-2"
            >
              {error}
            </p>
          )}

          <div className="pt-2">
            <button type="submit" disabled={submitting} className="btn-primary w-full py-2.5">
              {submitting
                ? mode === 'register'
                  ? 'Creating account…'
                  : 'Signing in…'
                : mode === 'register'
                  ? 'Create account'
                  : 'Sign in'}
            </button>
          </div>
        </form>
      </div>
    </main>
  );
}
