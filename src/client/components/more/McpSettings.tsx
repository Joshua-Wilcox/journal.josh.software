import React, { useEffect, useMemo, useState } from 'react';
import type { ApiTokenInfo, OAuthConnectionInfo, ScopeName } from '@shared/types';
import { useApp } from '../../context/AppContext';
import { apiFetch } from '../../lib/api';

const CHATGPT_PLUGINS_URL = 'https://chatgpt.com/plugins';

function toBase64Utf8(value: string): string {
  const bytes = new TextEncoder().encode(value);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

export function McpSettings() {
  const { showToast } = useApp();
  const [connections, setConnections] = useState<OAuthConnectionInfo[]>([]);
  const [tokens, setTokens] = useState<ApiTokenInfo[]>([]);
  const [name, setName] = useState('');
  const [scopes, setScopes] = useState<ScopeName[]>(['read', 'write', 'analytics']);
  const [freshToken, setFreshToken] = useState<string | null>(null);
  const [chatgptTriggered, setChatgptTriggered] = useState(false);

  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://journal.josh.software';
  const mcpEndpoint = `${origin}/mcp`;

  const clientDeepLinks = useMemo(() => {
    const claudeParams = new URLSearchParams({
      modal: 'add-custom-connector',
      connectorName: 'Journal',
      connectorUrl: mcpEndpoint,
    });
    const cursorConfig = toBase64Utf8(JSON.stringify({ url: mcpEndpoint }));
    const vscodeConfig = encodeURIComponent(JSON.stringify({ type: 'http', url: mcpEndpoint }));

    return {
      claude: `https://claude.ai/new?${claudeParams.toString()}#settings/customize-connectors`,
      cursor: `cursor://anysphere.cursor-deeplink/mcp/install?name=journal&config=${encodeURIComponent(cursorConfig)}`,
      vscode: `https://vscode.dev/redirect/mcp/install?name=journal&config=${vscodeConfig}`,
    };
  }, [mcpEndpoint]);

  useEffect(() => {
    apiFetch<{ connections: OAuthConnectionInfo[] }>('/api/oauth/connections')
      .then((res) => setConnections(res.connections))
      .catch(() => undefined);

    apiFetch<{ tokens: ApiTokenInfo[] }>('/api/tokens')
      .then((res) => setTokens(res.tokens))
      .catch(() => undefined);
  }, []);

  const toggleScope = (sc: ScopeName) => {
    setScopes((prev) => (prev.includes(sc) ? (prev.length > 1 ? prev.filter((x) => x !== sc) : prev) : [...prev, sc]));
  };

  const copyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      showToast(`Copied ${label}`);
      return true;
    } catch {
      showToast(`Copy ${label} manually`);
      return false;
    }
  };

  const handleConnectChatGpt = () => {
    navigator.clipboard?.writeText(mcpEndpoint).catch(() => undefined);
    setChatgptTriggered(true);
    showToast('MCP URL copied — paste it in ChatGPT');
    window.open(CHATGPT_PLUGINS_URL, '_blank', 'noopener,noreferrer');
  };

  const handleDisconnectOAuth = async (conn: OAuthConnectionInfo) => {
    if (!window.confirm(`Disconnect ${conn.clientName}? Its OAuth access and refresh tokens will stop working.`)) {
      return;
    }
    await apiFetch('/api/oauth/connections', {
      method: 'DELETE',
      body: JSON.stringify({ clientId: conn.clientId }),
    });
    setConnections((prev) => prev.filter((c) => c.clientId !== conn.clientId));
    showToast(`Disconnected ${conn.clientName}`);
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

  const clientConfigJson = JSON.stringify(
    {
      mcpServers: {
        journal: freshToken
          ? {
              url: mcpEndpoint,
              headers: {
                Authorization: `Bearer ${freshToken}`,
              },
            }
          : {
              url: mcpEndpoint,
            },
      },
    },
    null,
    2
  );

  return (
    <div className="space-y-8">
      {/* Connect with OAuth */}
      <section className="border-t border-[var(--border)] hc-border pt-6 space-y-4">
        <h2>Connect with OAuth</h2>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={handleConnectChatGpt} className="btn-primary">
            Connect in ChatGPT
          </button>
          <a
            href={clientDeepLinks.claude}
            target="_blank"
            rel="noopener noreferrer"
            className="btn-secondary"
          >
            Add to Claude
          </a>
          <a href={clientDeepLinks.cursor} className="btn-secondary">
            Add to Cursor
          </a>
          <a
            href={clientDeepLinks.vscode}
            target="_blank"
            rel="noopener noreferrer"
            className="btn-secondary"
          >
            Add to VS Code
          </a>
        </div>

        {chatgptTriggered && (
          <div className="p-3 rounded-[4px] border border-[var(--accent)] bg-[var(--accent-subtle)] text-xs text-[var(--accent-ink)]">
            Server URL copied to clipboard. In ChatGPT Plugins, select Add → Add custom MCP server, paste the URL, keep Authentication set to OAuth, and approve access.
          </div>
        )}

        <ol className="list-decimal pl-5 space-y-1 text-sm text-[var(--ink-secondary)]">
          <li>Click Connect in ChatGPT to copy the server URL and open ChatGPT Plugins.</li>
          <li>Select Add → Add custom MCP server, paste the URL, and choose OAuth.</li>
          <li>Click Create, then approve access here when prompted.</li>
        </ol>

        <div className="pt-2 space-y-2">
          <div className="flex items-center gap-2">
            <code className="flex-1 px-3 py-2 rounded-[4px] border border-[var(--border)] bg-[var(--bg-subtle)] font-mono text-xs truncate">
              {mcpEndpoint}
            </code>
            <button type="button" onClick={() => copyText(mcpEndpoint, 'endpoint')} className="btn-secondary text-xs shrink-0">
              Copy URL
            </button>
          </div>
          <p className="meta">OAuth 2.1 + PKCE · CIMD &amp; DCR · 22 tools · 5 resources · 4 prompts</p>
        </div>
      </section>

      {/* Connected OAuth Apps */}
      <section className="border-t border-[var(--border)] hc-border pt-6 space-y-3">
        <h2>Connected apps{connections.length > 0 ? ` (${connections.length})` : ''}</h2>
        {connections.length === 0 ? (
          <p className="text-sm text-[var(--ink-secondary)]">No OAuth apps connected yet.</p>
        ) : (
          <div className="divide-y divide-[var(--border)]">
            {connections.map((conn) => (
              <div key={conn.clientId} className="flex items-center justify-between gap-4 py-3">
                <div className="min-w-0">
                  <div className="text-sm font-medium truncate">{conn.clientName}</div>
                  <div className="meta mt-0.5 truncate">
                    {conn.scopes.join(', ')} ·{' '}
                    {conn.lastUsedAt ? `Used ${conn.lastUsedAt.slice(0, 10)}` : `Connected ${conn.connectedAt.slice(0, 10)}`}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleDisconnectOAuth(conn)}
                  className="text-xs font-medium text-[var(--ink-secondary)] hover:text-[var(--danger)] cursor-pointer shrink-0"
                >
                  Disconnect
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Create Scoped API Token (fallback for non-OAuth clients) */}
      <form onSubmit={handleCreate} className="border-t border-[var(--border)] hc-border pt-6 space-y-4">
        <h2>Personal API tokens</h2>
        <div className="flex gap-2">
          <input
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Token name"
            className="field flex-1"
          />
          <button type="submit" className="btn-secondary shrink-0">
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

        {tokens.length > 0 && (
          <div className="divide-y divide-[var(--border)] pt-2">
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
    </div>
  );
}
