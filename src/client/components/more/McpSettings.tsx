import React, { useEffect, useState } from 'react';
import type { ApiTokenInfo, ScopeName } from '@shared/types';
import { useApp } from '../../context/AppContext';
import { apiFetch } from '../../lib/api';

export function McpSettings() {
  const { showToast } = useApp();
  const [tokens, setTokens] = useState<ApiTokenInfo[]>([]);
  const [name, setName] = useState('');
  const [scopes, setScopes] = useState<ScopeName[]>(['read', 'write', 'analytics']);
  const [freshToken, setFreshToken] = useState<string | null>(null);

  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://journal.josh.software';
  const mcpEndpoint = `${origin}/mcp`;

  useEffect(() => {
    apiFetch<{ tokens: ApiTokenInfo[] }>('/api/tokens')
      .then((res) => setTokens(res.tokens))
      .catch(() => undefined);
  }, []);

  const toggleScope = (sc: ScopeName) => {
    setScopes((prev) => (prev.includes(sc) ? (prev.length > 1 ? prev.filter((x) => x !== sc) : prev) : [...prev, sc]));
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    const res = await apiFetch<{ token: string; info: ApiTokenInfo }>('/api/tokens', {
      method: 'POST',
      body: JSON.stringify({ name: name.trim(), scopes }),
    });
    setFreshToken(res.token);
    setTokens((prev) => [res.info, ...prev]);
    setName('');
    showToast('Token created');
  };

  const handleRevoke = async (id: string) => {
    if (!window.confirm('Revoke this API token?')) return;
    await apiFetch(`/api/tokens/${id}`, { method: 'DELETE' });
    setTokens((prev) => prev.filter((t) => t.id !== id));
    showToast('Token revoked');
  };

  const copyText = (text: string, label: string) => {
    navigator.clipboard.writeText(text).then(() => showToast(`Copied ${label}`));
  };

  const clientConfigJson = JSON.stringify(
    {
      mcpServers: {
        journal: {
          url: mcpEndpoint,
          headers: {
            Authorization: `Bearer ${freshToken || 'YOUR_JNL_TOKEN'}`,
          },
        },
      },
    },
    null,
    2
  );

  return (
    <div className="space-y-8">
      {/* Endpoint */}
      <section className="border-t border-[var(--border)] hc-border pt-6 space-y-3">
        <h2>Endpoint</h2>
        <div className="flex items-center gap-2">
          <code className="flex-1 px-3 py-2 rounded-[4px] border border-[var(--border)] bg-[var(--bg-subtle)] font-mono text-xs truncate">
            {mcpEndpoint}
          </code>
          <button type="button" onClick={() => copyText(mcpEndpoint, 'endpoint')} className="btn-secondary text-xs shrink-0">
            Copy
          </button>
        </div>
        <p className="meta">OAuth 2.1 + PKCE · 21 tools · 5 resources · 4 prompts</p>
      </section>

      {/* Create Scoped API Token */}
      <form onSubmit={handleCreate} className="border-t border-[var(--border)] hc-border pt-6 space-y-4">
        <h2>Create token</h2>
        <div className="flex gap-2">
          <input
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Token name"
            className="field flex-1"
          />
          <button type="submit" className="btn-primary shrink-0">
            Create
          </button>
        </div>

        <div className="flex flex-wrap gap-2">
          {(['read', 'write', 'analytics', 'admin'] as ScopeName[]).map((sc) => (
            <button
              key={sc}
              type="button"
              onClick={() => toggleScope(sc)}
              className={`px-3 py-1 rounded-[4px] text-xs font-medium border capitalize cursor-pointer transition ${
                scopes.includes(sc)
                  ? 'bg-[var(--btn-primary-bg)] text-[var(--btn-primary-fg)] border-[var(--btn-primary-bg)]'
                  : 'border-[var(--border)] text-[var(--ink-secondary)]'
              }`}
            >
              {sc}
            </button>
          ))}
        </div>

        {freshToken && (
          <div className="p-3 rounded-[4px] border border-[var(--accent)] bg-[var(--accent-subtle)] space-y-2">
            <div className="text-xs font-medium text-[var(--accent-ink)]">
              Copy now. This token is shown once.
            </div>
            <div className="flex items-center gap-2">
              <code className="flex-1 text-xs font-mono break-all bg-[var(--bg-canvas)] text-[var(--ink)] p-2 rounded-[4px] border border-[var(--border)]">
                {freshToken}
              </code>
              <button
                type="button"
                onClick={() => copyText(freshToken, 'token')}
                className="btn-primary py-1.5 px-3 text-xs shrink-0"
              >
                Copy
              </button>
            </div>
          </div>
        )}
      </form>

      {/* Client Config */}
      <section className="border-t border-[var(--border)] hc-border pt-6 space-y-3">
        <div className="flex items-center justify-between">
          <h2>Client config</h2>
          <button
            type="button"
            onClick={() => copyText(clientConfigJson, 'config JSON')}
            className="btn-secondary py-1 px-2.5 text-xs"
          >
            Copy JSON
          </button>
        </div>
        <pre className="p-4 rounded-[4px] border border-[var(--border)] bg-[var(--bg-subtle)] text-[var(--ink)] text-xs font-mono overflow-x-auto">
          {clientConfigJson}
        </pre>
      </section>

      {/* Active Tokens */}
      {tokens.length > 0 && (
        <section className="border-t border-[var(--border)] hc-border pt-6 space-y-3">
          <h2>Active tokens ({tokens.length})</h2>
          <div className="divide-y divide-[var(--border)]">
            {tokens.map((tk) => (
              <div key={tk.id} className="flex items-center justify-between gap-4 py-3">
                <div className="min-w-0">
                  <div className="text-sm font-medium">
                    {tk.name} <code className="meta ml-1">{tk.tokenPrefix}…</code>
                  </div>
                  <div className="meta mt-0.5">
                    {tk.scopes.join(', ')} · {tk.lastUsedAt ? `Used ${tk.lastUsedAt.slice(0, 10)}` : 'Unused'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleRevoke(tk.id)}
                  className="text-xs font-medium text-[var(--ink-secondary)] hover:text-[var(--danger)] cursor-pointer shrink-0"
                >
                  Revoke
                </button>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
