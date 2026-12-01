import React, { useEffect, useState } from 'react';
import { Copy, Plus, Trash2, KeyRound, Cpu } from 'lucide-react';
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
    showToast('MCP API token created — copy it now');
  };

  const handleRevoke = async (id: string) => {
    if (!window.confirm('Revoke this API token? Connected MCP clients using it will lose access immediately.')) return;
    await apiFetch(`/api/tokens/${id}`, { method: 'DELETE' });
    setTokens((prev) => prev.filter((t) => t.id !== id));
    showToast('Token revoked');
  };

  const copyText = (text: string, label: string) => {
    navigator.clipboard.writeText(text).then(() => showToast(`Copied ${label}`));
  };

  const cursorConfigJson = JSON.stringify(
    {
      mcpServers: {
        'daylio-journal': {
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
    <div className="space-y-5">
      {/* Remote MCP Endpoint & OAuth Info */}
      <div className="hc-card p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
        <div className="flex items-center gap-2">
          <Cpu className="w-4 h-4 text-sky-500" />
          <h3 className="font-bold text-sm">Remote Streamable HTTP MCP Server</h3>
        </div>
        <p className="text-xs text-slate-500">
          Connect Cursor, Claude, ChatGPT, or any MCP-compatible client directly over HTTPS. Supports both OAuth 2.1 + PKCE auto-discovery and scoped Personal API Tokens below.
        </p>

        <div className="flex items-center gap-2">
          <code className="flex-1 px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-mono truncate">
            {mcpEndpoint}
          </code>
          <button
            type="button"
            onClick={() => copyText(mcpEndpoint, 'MCP endpoint')}
            className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-semibold cursor-pointer"
          >
            <Copy className="w-3.5 h-3.5" /> Copy
          </button>
        </div>

        <div className="text-[11px] text-slate-500 space-y-1">
          <div>
            <strong>21 Tools:</strong> log_entry, search_entries, update_entry, delete_entry, get_mood_analytics, get_year_in_pixels, list_goals, create_goal, toggle_goal_completion, upsert_mood, upsert_activity, export_entries_csv, import_daylio_csv, etc.
          </div>
          <div>
            <strong>5 Resources:</strong> journal://config/moods, journal://config/activities, journal://config/templates, journal://goals/active, journal://summary/recent
          </div>
          <div>
            <strong>4 Prompts:</strong> evening_checkin, weekly_reflection, mood_pattern_deep_dive, goal_coaching
          </div>
        </div>
      </div>

      {/* Create Scoped Personal API Token */}
      <form
        onSubmit={handleCreate}
        className="hc-card p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3"
      >
        <div className="flex items-center gap-2">
          <KeyRound className="w-4 h-4 text-emerald-500" />
          <h3 className="font-bold text-sm">Create Scoped API Token</h3>
        </div>

        <div className="flex gap-2">
          <input
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g., Cursor IDE, Claude Desktop, Read-Only Analyst"
            className="flex-1 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm"
          />
          <button
            type="submit"
            className="inline-flex items-center gap-1 px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold cursor-pointer"
          >
            <Plus className="w-4 h-4" /> Create
          </button>
        </div>

        <div className="flex flex-wrap gap-2">
          {(['read', 'write', 'analytics', 'admin'] as ScopeName[]).map((sc) => (
            <button
              key={sc}
              type="button"
              onClick={() => toggleScope(sc)}
              className={`px-3 py-1 rounded-lg text-xs font-semibold border capitalize cursor-pointer ${
                scopes.includes(sc)
                  ? 'bg-emerald-600 text-white border-emerald-600'
                  : 'border-slate-200 dark:border-slate-700 text-slate-500'
              }`}
            >
              {sc}
            </button>
          ))}
        </div>

        {freshToken && (
          <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-300 dark:border-emerald-700 space-y-2">
            <div className="text-xs font-bold text-emerald-800 dark:text-emerald-200">
              Token created — store it safely, it won&apos;t be shown again:
            </div>
            <div className="flex items-center gap-2">
              <code className="flex-1 text-xs font-mono break-all bg-white dark:bg-slate-900 p-2 rounded-lg">
                {freshToken}
              </code>
              <button
                type="button"
                onClick={() => copyText(freshToken, 'API token')}
                className="px-3 py-2 rounded-lg bg-emerald-600 text-white text-xs font-semibold cursor-pointer"
              >
                Copy
              </button>
            </div>
          </div>
        )}
      </form>

      {/* Client Config Snippet */}
      <div className="hc-card p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2">
        <div className="flex items-center justify-between">
          <h3 className="font-bold text-sm">MCP Client Configuration Snippet</h3>
          <button
            type="button"
            onClick={() => copyText(cursorConfigJson, 'MCP config JSON')}
            className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600 hover:underline cursor-pointer"
          >
            <Copy className="w-3.5 h-3.5" /> Copy JSON
          </button>
        </div>
        <pre className="p-3 rounded-xl bg-slate-950 text-emerald-300 text-xs font-mono overflow-x-auto">
          {cursorConfigJson}
        </pre>
      </div>

      {/* Existing Tokens */}
      {tokens.length > 0 && (
        <div className="hc-card p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2.5">
          <h3 className="font-bold text-sm">Active Tokens ({tokens.length})</h3>
          {tokens.map((tk) => (
            <div
              key={tk.id}
              className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 text-xs"
            >
              <div>
                <div className="font-semibold">
                  {tk.name} <code className="text-slate-400 font-mono ml-1">{tk.tokenPrefix}…</code>
                </div>
                <div className="text-slate-500">
                  Scopes: {tk.scopes.join(', ')} · {tk.lastUsedAt ? `Used ${tk.lastUsedAt.slice(0, 10)}` : 'Never used'}
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleRevoke(tk.id)}
                className="p-1.5 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950 rounded-lg cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
