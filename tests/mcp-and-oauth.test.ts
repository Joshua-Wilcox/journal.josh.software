import { afterEach, describe, expect, it, vi } from 'vitest';
import { sha256Base64Url } from '@worker/crypto';
import { createTestHarness } from './helpers/mockEnv';

describe('Remote Streamable HTTP MCP Server & OAuth 2.1 + PKCE flow', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('returns 401 with OAuth protected-resource discovery header and serves RFC 9728 / RFC 8414 / OIDC metadata', async () => {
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
    expect(res.headers.get('www-authenticate')).toContain('scope="read write analytics"');
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
    expect(res.headers.get('access-control-expose-headers')).toContain('WWW-Authenticate');

    // Root and path-inserted Protected Resource Metadata (RFC 9728)
    const prmRoot = (await req('/.well-known/oauth-protected-resource').then((r) => r.json())) as any;
    expect(prmRoot.resource).toBe('https://journal.josh.software/mcp');
    expect(prmRoot.authorization_servers).toEqual(['https://journal.josh.software']);

    const prmPath = (await req('/.well-known/oauth-protected-resource/mcp').then((r) => r.json())) as any;
    expect(prmPath.resource).toBe('https://journal.josh.software/mcp');

    // RFC 8414 + OIDC Discovery alias
    const asm = (await req('/.well-known/oauth-authorization-server').then((r) => r.json())) as any;
    expect(asm.issuer).toBe('https://journal.josh.software');
    expect(asm.registration_endpoint).toBe('https://journal.josh.software/oauth/register');
    expect(asm.revocation_endpoint).toBe('https://journal.josh.software/oauth/revoke');
    expect(asm.userinfo_endpoint).toBe('https://journal.josh.software/oauth/userinfo');
    expect(asm.code_challenge_methods_supported).toContain('S256');
    expect(asm.authorization_response_iss_parameter_supported).toBe(true);
    expect(asm.client_id_metadata_document_supported).toBe(true);
    expect(asm.token_endpoint_auth_methods_supported).toEqual(['none', 'client_secret_post', 'client_secret_basic']);

    const oidc = (await req('/.well-known/openid-configuration').then((r) => r.json())) as any;
    expect(oidc.issuer).toBe(asm.issuer);
    expect(oidc.authorization_endpoint).toBe(asm.authorization_endpoint);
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
    expect(redirectLoc.searchParams.get('iss')).toBe('https://journal.josh.software');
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
    const getSse = await req('/mcp', {
      method: 'GET',
      headers: { Authorization: `Bearer ${tokRes.access_token}`, Accept: 'text/event-stream' },
    });
    expect(getSse.status).toBe(405);

    const init = await mcpCall(tokRes.access_token, 'initialize');
    expect(init.result.protocolVersion).toBe('2025-03-26');

    const init202506 = await mcpCall(tokRes.access_token, 'initialize', { protocolVersion: '2025-06-18' });
    expect(init202506.result.protocolVersion).toBe('2025-06-18');

    const toolsList = await mcpCall(tokRes.access_token, 'tools/list');
    expect(toolsList.result.tools.length).toBeGreaterThanOrEqual(21);
    const profileTool = toolsList.result.tools.find((t: any) => t.name === 'get_profile');
    expect(profileTool?._meta?.['openai/profile']).toBe(true);
    expect(profileTool?.annotations?.readOnlyHint).toBe(true);

    const profileRes = await mcpCall(tokRes.access_token, 'tools/call', { name: 'get_profile', arguments: {} });
    expect(profileRes.result.structuredContent).toEqual({
      id: alice.user.id,
      name: 'Tester',
      email: 'mcp-alice@example.com',
    });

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

  it('supports ChatGPT Client ID Metadata Documents (CIMD), RFC 9207 iss, RFC 8707 resource, connections UI API, and revocation', async () => {
    const { req, registerAndGetCookie } = createTestHarness();
    const alice = await registerAndGetCookie('chatgpt-user@example.com');

    const chatgptClientId = 'https://chatgpt.com/oauth/client.json';
    const chatgptRedirect = 'https://chatgpt.com/connector_platform_oauth_redirect';
    const resource = 'https://journal.josh.software/mcp';

    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url === chatgptClientId) {
        expect(init?.redirect).toBe('manual');
        const headers = new Headers(init?.headers);
        expect(headers.get('user-agent')).toContain('journal-josh-software-oauth');
        return new Response(
          JSON.stringify({
            client_id: chatgptClientId,
            client_name: 'ChatGPT',
            client_uri: 'https://chatgpt.com',
            redirect_uris: [chatgptRedirect],
            grant_types: ['authorization_code', 'refresh_token'],
            response_types: ['code'],
            token_endpoint_auth_method: 'private_key_jwt',
            token_endpoint_auth_methods_supported: ['none', 'private_key_jwt'],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('Not Found', { status: 404 });
    });

    const verifier = 'chatgpt-pkce-verifier-string-abcdefghijklmnopqrstuvwxyz';
    const challenge = await sha256Base64Url(verifier);

    // Unauthenticated GET /oauth/authorize redirects to login with relative returnTo
    const loginRedirect = await req(
      `/oauth/authorize?client_id=${encodeURIComponent(chatgptClientId)}&redirect_uri=${encodeURIComponent(chatgptRedirect)}&response_type=code&code_challenge=${encodeURIComponent(challenge)}&code_challenge_method=S256&resource=${encodeURIComponent(resource)}&state=s1`
    );
    expect(loginRedirect.status).toBe(302);
    expect(loginRedirect.headers.get('location')).toContain('/?returnTo=%2Foauth%2Fauthorize');
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Authenticated GET /oauth/authorize renders consent page with ChatGPT name and host
    const consentPage = await req(
      `/oauth/authorize?client_id=${encodeURIComponent(chatgptClientId)}&redirect_uri=${encodeURIComponent(chatgptRedirect)}&response_type=code&code_challenge=${encodeURIComponent(challenge)}&code_challenge_method=S256&resource=${encodeURIComponent(resource)}&state=s1`,
      { headers: { Cookie: alice.cookie } }
    );
    expect(consentPage.status).toBe(200);
    const html = await consentPage.text();
    expect(html).toContain('Authorize ChatGPT');
    expect(html).toContain('chatgpt.com');
    // Cached in D1 — no second outbound fetch
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Deny still includes RFC 9207 iss parameter
    const denyRes = await req('/oauth/authorize', {
      method: 'POST',
      headers: { Cookie: alice.cookie, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: chatgptClientId,
        redirect_uri: chatgptRedirect,
        code_challenge: challenge,
        code_challenge_method: 'S256',
        resource,
        state: 's-deny',
        decision: 'deny',
      }).toString(),
    });
    expect(denyRes.status).toBe(302);
    const denyLoc = new URL(denyRes.headers.get('location')!);
    expect(denyLoc.searchParams.get('error')).toBe('access_denied');
    expect(denyLoc.searchParams.get('iss')).toBe('https://journal.josh.software');

    // Approve and exchange code with matching resource
    const approveRes = await req('/oauth/authorize', {
      method: 'POST',
      headers: { Cookie: alice.cookie, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: chatgptClientId,
        redirect_uri: chatgptRedirect,
        code_challenge: challenge,
        code_challenge_method: 'S256',
        resource,
        state: 's-ok',
        decision: 'approve',
      }).toString(),
    });
    expect(approveRes.status).toBe(302);
    const okLoc = new URL(approveRes.headers.get('location')!);
    expect(okLoc.searchParams.get('iss')).toBe('https://journal.josh.software');
    const code = okLoc.searchParams.get('code')!;

    const tokRes = await req('/oauth/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        client_id: chatgptClientId,
        redirect_uri: chatgptRedirect,
        code,
        code_verifier: verifier,
        resource,
      }).toString(),
    });
    expect(tokRes.status).toBe(200);
    expect(tokRes.headers.get('cache-control')).toBe('no-store');
    const tokens = (await tokRes.json()) as { access_token: string; refresh_token: string };
    expect(tokens.access_token.startsWith('oat_')).toBe(true);

    // UserInfo endpoint returns verified email and sub
    const userinfo = (await req('/oauth/userinfo', {
      headers: { Authorization: `Bearer ${tokens.access_token}` },
    }).then((r) => r.json())) as any;
    expect(userinfo).toEqual({
      sub: alice.user.id,
      name: 'Tester',
      email: 'chatgpt-user@example.com',
      email_verified: true,
    });

    // Connected apps API lists ChatGPT
    const connList = (await req('/api/oauth/connections', {
      headers: { Cookie: alice.cookie },
    }).then((r) => r.json())) as { connections: Array<{ clientId: string; clientName: string; isCimd: boolean }> };
    expect(connList.connections).toHaveLength(1);
    expect(connList.connections[0].clientId).toBe(chatgptClientId);
    expect(connList.connections[0].clientName).toBe('ChatGPT');
    expect(connList.connections[0].isCimd).toBe(true);

    // Disconnecting revokes ChatGPT access immediately
    const delRes = await req('/api/oauth/connections', {
      method: 'DELETE',
      headers: { Cookie: alice.cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ clientId: chatgptClientId }),
    });
    expect(delRes.status).toBe(200);

    const afterRevoke = await req('/mcp', {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokens.access_token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }),
    });
    expect(afterRevoke.status).toBe(401);
  });

  it('supports confidential DCR clients with HTTP Basic auth, loopback dynamic ports, insufficient_scope 403, and rejects invalid resources & SSRF CIMD URLs', async () => {
    const { req, registerAndGetCookie } = createTestHarness();
    const alice = await registerAndGetCookie('oauth-sec@example.com');

    // SSRF CIMD URL is rejected without calling fetch
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const ssrfRes = await req(
      `/oauth/authorize?client_id=${encodeURIComponent('https://127.0.0.1/client.json')}&redirect_uri=https://example.com/cb&response_type=code&code_challenge=abc&code_challenge_method=S256`
    );
    expect(ssrfRes.status).toBe(400);
    expect(fetchSpy).not.toHaveBeenCalled();

    // Redirecting CIMD URL (302) is rejected without following redirects
    fetchSpy.mockResolvedValueOnce(new Response(null, { status: 302, headers: { Location: 'https://evil.example/client.json' } }));
    const redirectCimdRes = await req(
      `/oauth/authorize?client_id=${encodeURIComponent('https://redirect.example.com/client.json')}&redirect_uri=https://redirect.example.com/cb&response_type=code&code_challenge=abc&code_challenge_method=S256`
    );
    expect(redirectCimdRes.status).toBe(400);
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    // Confidential DCR with client_secret_basic & loopback redirect URI
    const reg = (await req('/oauth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        client_name: 'Confidential Client',
        redirect_uris: ['http://127.0.0.1/callback'],
        token_endpoint_auth_method: 'client_secret_basic',
      }),
    }).then((r) => r.json())) as { client_id: string; client_secret: string };
    expect(reg.client_secret.startsWith('mcs_')).toBe(true);

    const verifier = 'confidential-client-pkce-verifier-1234567890';
    const challenge = await sha256Base64Url(verifier);
    const dynamicLoopbackRedirect = 'http://127.0.0.1:54321/callback';

    // Invalid resource redirects with invalid_target + iss
    const badResourceRes = await req(
      `/oauth/authorize?client_id=${encodeURIComponent(reg.client_id)}&redirect_uri=${encodeURIComponent(dynamicLoopbackRedirect)}&response_type=code&code_challenge=${encodeURIComponent(challenge)}&code_challenge_method=S256&resource=${encodeURIComponent('https://evil.example.com/mcp')}&state=st1`,
      { headers: { Cookie: alice.cookie } }
    );
    expect(badResourceRes.status).toBe(302);
    const badLoc = new URL(badResourceRes.headers.get('location')!);
    expect(badLoc.searchParams.get('error')).toBe('invalid_target');
    expect(badLoc.searchParams.get('iss')).toBe('https://journal.josh.software');

    // Authorize read-only scope with dynamic loopback port
    const authzRes = await req('/oauth/authorize', {
      method: 'POST',
      headers: { Cookie: alice.cookie, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: reg.client_id,
        redirect_uri: dynamicLoopbackRedirect,
        scope: 'read',
        code_challenge: challenge,
        code_challenge_method: 'S256',
        resource: 'https://journal.josh.software/mcp',
        decision: 'approve',
      }).toString(),
    });
    expect(authzRes.status).toBe(302);
    const code = new URL(authzRes.headers.get('location')!).searchParams.get('code')!;

    // Wrong secret returns 401 invalid_client
    const wrongSecret = await req('/oauth/token', {
      method: 'POST',
      headers: {
        Authorization: `Basic ${btoa(`${reg.client_id}:wrong_secret`)}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        redirect_uri: dynamicLoopbackRedirect,
        code,
        code_verifier: verifier,
      }).toString(),
    });
    expect(wrongSecret.status).toBe(401);

    // Valid HTTP Basic auth succeeds (code was not consumed when client auth failed)
    const okTok = (await req('/oauth/token', {
      method: 'POST',
      headers: {
        Authorization: `Basic ${btoa(`${reg.client_id}:${reg.client_secret}`)}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        redirect_uri: dynamicLoopbackRedirect,
        code,
        code_verifier: verifier,
      }).toString(),
    }).then((r) => r.json())) as { access_token: string };
    expect(okTok.access_token.startsWith('oat_')).toBe(true);

    // Calling a write tool with read-only OAuth token returns 403 insufficient_scope with WWW-Authenticate
    const forbidden = await req('/mcp', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${okTok.access_token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: { name: 'log_entry', arguments: { moodName: 'Rad' } },
      }),
    });
    expect(forbidden.status).toBe(403);
    expect(forbidden.headers.get('www-authenticate')).toContain('error="insufficient_scope"');
    expect(forbidden.headers.get('www-authenticate')).toContain('scope="write"');

    // RFC 7009 token revocation works
    const revokeRes = await req('/oauth/revoke', {
      method: 'POST',
      headers: {
        Authorization: `Basic ${btoa(`${reg.client_id}:${reg.client_secret}`)}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({ token: okTok.access_token }).toString(),
    });
    expect(revokeRes.status).toBe(200);

    const afterRevoke = await req('/mcp', {
      method: 'POST',
      headers: { Authorization: `Bearer ${okTok.access_token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'ping' }),
    });
    expect(afterRevoke.status).toBe(401);
  });
});
