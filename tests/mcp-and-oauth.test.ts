import { describe, expect, it } from 'vitest';
import { sha256Base64Url } from '@worker/crypto';
import { createTestHarness } from './helpers/mockEnv';

describe('Remote Streamable HTTP MCP Server & OAuth 2.1 + PKCE flow', () => {
  it('returns 401 with OAuth protected-resource discovery header when unauthenticated', async () => {
    const { req } = createTestHarness();
    const res = await req('/mcp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize' }),
    });
    expect(res.status).toBe(401);
    expect(res.headers.get('www-authenticate')).toContain(
      'resource_metadata="https://journal.josh.software/.well-known/oauth-protected-resource"'
    );

    const prm = (await req('/.well-known/oauth-protected-resource').then((r) => r.json())) as any;
    expect(prm.resource).toBe('https://journal.josh.software/mcp');

    const asm = (await req('/.well-known/oauth-authorization-server').then((r) => r.json())) as any;
    expect(asm.registration_endpoint).toBe('https://journal.josh.software/oauth/register');
    expect(asm.code_challenge_methods_supported).toContain('S256');
  });

  it('completes OAuth 2.1 DCR + PKCE authorization flow and executes read/write/analytics MCP tools & resources with multi-user isolation', async () => {
    const { req, registerAndGetCookie } = createTestHarness();
    const alice = await registerAndGetCookie('mcp-alice@example.com');
    const bob = await registerAndGetCookie('mcp-bob@example.com');

    // 1. Dynamic Client Registration
    const regClient = (await req('/oauth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        client_name: 'Cursor MCP Client',
        redirect_uris: ['http://127.0.0.1:49999/callback'],
      }),
    }).then((r) => r.json())) as { client_id: string };
    expect(regClient.client_id.startsWith('mcp_')).toBe(true);

    // 2. PKCE S256 Authorization Consent
    const verifier = 'super-secure-pkce-verifier-string-1234567890';
    const challenge = await sha256Base64Url(verifier);

    const consentForm = new URLSearchParams({
      client_id: regClient.client_id,
      redirect_uri: 'http://127.0.0.1:49999/callback',
      scope: 'read write analytics',
      state: 'xyz-state',
      code_challenge: challenge,
      code_challenge_method: 'S256',
      decision: 'approve',
    });

    const authzRes = await req('/oauth/authorize', {
      method: 'POST',
      headers: { Cookie: alice.cookie, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: consentForm.toString(),
    });
    expect(authzRes.status).toBe(302);
    const redirectLoc = new URL(authzRes.headers.get('location')!);
    expect(redirectLoc.searchParams.get('state')).toBe('xyz-state');
    const code = redirectLoc.searchParams.get('code')!;
    expect(code.startsWith('oac_')).toBe(true);

    // 3. Exchange Code for Access + Refresh Token
    const tokRes = (await req('/oauth/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        client_id: regClient.client_id,
        redirect_uri: 'http://127.0.0.1:49999/callback',
        code,
        code_verifier: verifier,
      }).toString(),
    }).then((r) => r.json())) as { access_token: string; refresh_token: string };
    expect(tokRes.access_token.startsWith('oat_')).toBe(true);
    expect(tokRes.refresh_token.startsWith('ort_')).toBe(true);

    const mcpCall = async (token: string, method: string, params?: Record<string, unknown>) => {
      const r = await req('/mcp', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
      });
      expect(r.status).toBe(200);
      return (await r.json()) as any;
    };

    // 4. Initialize, Tools List, Resources List, Prompts List
    const init = await mcpCall(tokRes.access_token, 'initialize');
    expect(init.result.protocolVersion).toBe('2025-03-26');

    const toolsList = await mcpCall(tokRes.access_token, 'tools/list');
    expect(toolsList.result.tools.length).toBeGreaterThanOrEqual(20);

    const resourcesList = await mcpCall(tokRes.access_token, 'resources/list');
    expect(resourcesList.result.resources).toHaveLength(5);

    const promptsList = await mcpCall(tokRes.access_token, 'prompts/list');
    expect(promptsList.result.prompts).toHaveLength(4);

    // 5. Log entry by natural moodName & activityNames via MCP tool
    const logged = await mcpCall(tokRes.access_token, 'tools/call', {
      name: 'log_entry',
      arguments: {
        moodName: 'Rad',
        activityNames: ['Exercise', 'Coding'],
        entryDate: '2026-12-01',
        entryTime: '17:45',
        noteTitle: 'Shipped MCP Journal',
        noteMarkdown: 'Built full cloud journal on Cloudflare with remote MCP.',
      },
    });
    expect(logged.result.isError).toBeUndefined();
    const entryId = logged.result.structuredContent.entry.id;
    expect(logged.result.structuredContent.entry.activityIds).toHaveLength(2);

    // 6. Search entries & get analytics & Year in Pixels via MCP
    const searched = await mcpCall(tokRes.access_token, 'tools/call', {
      name: 'search_entries',
      arguments: { query: 'Cloudflare' },
    });
    expect(searched.result.structuredContent.entries).toHaveLength(1);

    const analytics = await mcpCall(tokRes.access_token, 'tools/call', {
      name: 'get_mood_analytics',
      arguments: { from: '2026-12-01', to: '2026-12-01' },
    });
    expect(analytics.result.structuredContent.summary.totalEntries).toBe(1);
    expect(analytics.result.structuredContent.summary.avgTier).toBe(5);

    // 7. Read MCP Resource journal://summary/recent
    const recentRes = await mcpCall(tokRes.access_token, 'resources/read', { uri: 'journal://summary/recent' });
    const recentJson = JSON.parse(recentRes.result.contents[0].text);
    expect(recentJson.recentEntries[0].id).toBe(entryId);

    // 8. Refresh token rotation works
    const refreshed = (await req('/oauth/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        grant_type: 'refresh_token',
        client_id: regClient.client_id,
        refresh_token: tokRes.refresh_token,
      }),
    }).then((r) => r.json())) as { access_token: string };
    expect(refreshed.access_token.startsWith('oat_')).toBe(true);

    // 9. Multi-user isolation: Bob's API token cannot see Alice's entry
    const { token: bobToken } = (await req('/api/tokens', {
      method: 'POST',
      headers: { Cookie: bob.cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Bob MCP', scopes: ['read', 'write', 'analytics'] }),
    }).then((r) => r.json())) as { token: string };

    const bobSearch = await mcpCall(bobToken, 'tools/call', {
      name: 'search_entries',
      arguments: { query: 'Cloudflare' },
    });
    expect(bobSearch.result.structuredContent.entries).toHaveLength(0);

    const bobGetAlice = await mcpCall(bobToken, 'tools/call', {
      name: 'get_entry',
      arguments: { entryId },
    });
    expect(bobGetAlice.result.isError).toBe(true);
  });
});
