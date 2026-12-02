import { Hono } from 'hono';
import { z } from 'zod';
import type { Env } from './env';
import { newId, randomToken, sha256Hex, verifyPkceS256 } from './crypto';
import { getUserProfile, resolveAuth } from './auth';

function getOrigin(reqUrl: string, env: Env): string {
  if (env.APP_URL) return env.APP_URL.replace(/\/$/, '');
  const u = new URL(reqUrl);
  return `${u.protocol}//${u.host}`;
}

export function createOAuthRouter(): Hono<{ Bindings: Env }> {
  const app = new Hono<{ Bindings: Env }>();

  // RFC 9728 Protected Resource Metadata for MCP
  app.get('/.well-known/oauth-protected-resource', (c) => {
    const origin = getOrigin(c.req.url, c.env);
    return c.json({
      resource: `${origin}/mcp`,
      authorization_servers: [origin],
      scopes_supported: ['read', 'write', 'analytics'],
      bearer_methods_supported: ['header'],
    });
  });

  // RFC 8414 Authorization Server Metadata
  app.get('/.well-known/oauth-authorization-server', (c) => {
    const origin = getOrigin(c.req.url, c.env);
    return c.json({
      issuer: origin,
      authorization_endpoint: `${origin}/oauth/authorize`,
      token_endpoint: `${origin}/oauth/token`,
      registration_endpoint: `${origin}/oauth/register`,
      response_types_supported: ['code'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none'],
      scopes_supported: ['read', 'write', 'analytics'],
    });
  });

  // RFC 7591 Dynamic Client Registration (required by remote MCP clients)
  app.post('/oauth/register', async (c) => {
    const body = await c.req.json().catch(() => ({}));
    const schema = z.object({
      client_name: z.string().min(1).max(120).default('MCP Client'),
      redirect_uris: z.array(z.string().url()).min(1),
      grant_types: z.array(z.string()).optional(),
      token_endpoint_auth_method: z.string().optional(),
    });
    const parsed = schema.safeParse(body);
    if (!parsed.success) {
      return c.json({ error: 'invalid_client_metadata', error_description: parsed.error.message }, 400);
    }

    const clientId = `mcp_${newId()}`;
    const now = new Date().toISOString();
    const grantTypes = parsed.data.grant_types ?? ['authorization_code', 'refresh_token'];
    const authMethod = parsed.data.token_endpoint_auth_method ?? 'none';

    await c.env.DB.prepare(
      `INSERT INTO oauth_clients (client_id, client_name, redirect_uris, grant_types, token_endpoint_auth_method, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
      .bind(
        clientId,
        parsed.data.client_name,
        JSON.stringify(parsed.data.redirect_uris),
        JSON.stringify(grantTypes),
        authMethod,
        now
      )
      .run();

    return c.json(
      {
        client_id: clientId,
        client_name: parsed.data.client_name,
        redirect_uris: parsed.data.redirect_uris,
        grant_types: grantTypes,
        token_endpoint_auth_method: authMethod,
      },
      201
    );
  });

  // Authorization endpoint: renders a clean HTML consent page for logged-in users
  app.get('/oauth/authorize', async (c) => {
    const clientId = c.req.query('client_id') || '';
    const redirectUri = c.req.query('redirect_uri') || '';
    const responseType = c.req.query('response_type') || '';
    const scope = c.req.query('scope') || 'read write analytics';
    const state = c.req.query('state') || '';
    const codeChallenge = c.req.query('code_challenge') || '';
    const codeChallengeMethod = c.req.query('code_challenge_method') || 'S256';

    if (responseType !== 'code' || !clientId || !redirectUri || !codeChallenge || codeChallengeMethod !== 'S256') {
      return c.text('Invalid OAuth 2.1 authorization parameters (PKCE S256 required).', 400);
    }

    const client = await c.env.DB.prepare('SELECT client_name, redirect_uris FROM oauth_clients WHERE client_id = ?')
      .bind(clientId)
      .first<{ client_name: string; redirect_uris: string }>();

    if (!client) return c.text('Unknown OAuth client_id.', 400);
    const allowedUris: string[] = JSON.parse(client.redirect_uris);
    if (!allowedUris.includes(redirectUri)) {
      return c.text('redirect_uri is not registered for this client.', 400);
    }

    const auth = await resolveAuth(c);
    if (!auth) {
      const returnTo = encodeURIComponent(c.req.url);
      return c.redirect(`/?returnTo=${returnTo}`);
    }

    const user = await getUserProfile(c.env.DB, auth.userId);
    const esc = (s: string) =>
      s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

    return c.html(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Authorize Access — Journal</title>
  <style>
    :root { --bg: #ffffff; --fg: #111111; --muted: #525252; --border: #e5e5e5; --subtle: #f5f5f5; --btn-bg: #111111; --btn-fg: #ffffff; }
    @media (prefers-color-scheme: dark) {
      :root { --bg: #0d0d0d; --fg: #f2f2f2; --muted: #a3a3a3; --border: #262626; --subtle: #171717; --btn-bg: #f2f2f2; --btn-fg: #0d0d0d; }
    }
    body { font-family: "IBM Plex Sans", -apple-system, sans-serif; background: var(--bg); color: var(--fg); display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; padding: 24px; }
    .panel { max-width: 400px; width: 100%; border-top: 1px solid var(--border); padding-top: 24px; }
    h1 { margin: 0 0 12px; font-family: Georgia, serif; font-weight: 500; font-size: 26px; line-height: 1.2; }
    p { color: var(--muted); font-size: 14px; line-height: 1.6; margin: 0 0 16px; }
    .scopes { border-top: 1px solid var(--border); border-bottom: 1px solid var(--border); padding: 12px 0; margin: 16px 0 24px; font-size: 13px; color: var(--muted); }
    .scopes strong { color: var(--fg); font-weight: 500; }
    .actions { display: flex; gap: 8px; }
    button { flex: 1; padding: 10px 14px; border-radius: 4px; font-weight: 500; cursor: pointer; font-size: 14px; }
    .approve { background: var(--btn-bg); color: var(--btn-fg); border: 1px solid var(--btn-bg); }
    .deny { background: transparent; color: var(--fg); border: 1px solid var(--border); }
  </style>
</head>
<body>
  <div class="panel">
    <h1>Authorize ${esc(client.client_name)}</h1>
    <p>Signed in as <strong>${esc(user?.email ?? '')}</strong>.</p>
    <div class="scopes"><strong>Scopes:</strong> ${esc(scope)}</div>
    <form method="POST" action="/oauth/authorize">
      <input type="hidden" name="client_id" value="${esc(clientId)}" />
      <input type="hidden" name="redirect_uri" value="${esc(redirectUri)}" />
      <input type="hidden" name="scope" value="${esc(scope)}" />
      <input type="hidden" name="state" value="${esc(state)}" />
      <input type="hidden" name="code_challenge" value="${esc(codeChallenge)}" />
      <input type="hidden" name="code_challenge_method" value="${esc(codeChallengeMethod)}" />
      <div class="actions">
        <button type="submit" name="decision" value="deny" class="deny">Deny</button>
        <button type="submit" name="decision" value="approve" class="approve">Allow</button>
      </div>
    </form>
  </div>
</body>
</html>`);
  });

  app.post('/oauth/authorize', async (c) => {
    const auth = await resolveAuth(c);
    if (!auth) return c.json({ error: 'unauthorized' }, 401);

    const form = await c.req.parseBody();
    const clientId = String(form.client_id || '');
    const redirectUri = String(form.redirect_uri || '');
    const scope = String(form.scope || 'read write analytics');
    const state = String(form.state || '');
    const codeChallenge = String(form.code_challenge || '');
    const decision = String(form.decision || 'deny');

    const client = await c.env.DB.prepare('SELECT redirect_uris FROM oauth_clients WHERE client_id = ?')
      .bind(clientId)
      .first<{ redirect_uris: string }>();
    if (!client) return c.text('Unknown client', 400);
    const allowedUris: string[] = JSON.parse(client.redirect_uris);
    if (!allowedUris.includes(redirectUri)) return c.text('Invalid redirect_uri', 400);

    const redirect = new URL(redirectUri);
    if (decision !== 'approve') {
      redirect.searchParams.set('error', 'access_denied');
      if (state) redirect.searchParams.set('state', state);
      return c.redirect(redirect.toString());
    }

    const code = `oac_${randomToken(32)}`;
    const codeHash = await sha256Hex(code);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + 5 * 60 * 1000).toISOString();

    await c.env.DB.prepare(
      `INSERT INTO oauth_codes (code_hash, client_id, user_id, redirect_uri, scope, code_challenge, code_challenge_method, expires_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 'S256', ?, ?)`
    )
      .bind(codeHash, clientId, auth.userId, redirectUri, scope, codeChallenge, expiresAt, now.toISOString())
      .run();

    redirect.searchParams.set('code', code);
    if (state) redirect.searchParams.set('state', state);
    return c.redirect(redirect.toString());
  });

  // Token exchange endpoint (authorization_code + refresh_token)
  app.post('/oauth/token', async (c) => {
    const contentType = c.req.header('content-type') || '';
    const params: Record<string, string> = contentType.includes('application/json')
      ? await c.req.json().catch(() => ({}))
      : Object.fromEntries(
          Object.entries(await c.req.parseBody()).map(([k, v]) => [k, String(v)])
        );

    const grantType = params.grant_type;
    const nowIso = new Date().toISOString();

    if (grantType === 'authorization_code') {
      const code = params.code || '';
      const clientId = params.client_id || '';
      const redirectUri = params.redirect_uri || '';
      const codeVerifier = params.code_verifier || '';

      if (!code || !clientId || !redirectUri || !codeVerifier) {
        return c.json({ error: 'invalid_request' }, 400);
      }

      const codeHash = await sha256Hex(code);
      const row = await c.env.DB.prepare(
        'SELECT client_id, user_id, redirect_uri, scope, code_challenge, expires_at FROM oauth_codes WHERE code_hash = ?'
      )
        .bind(codeHash)
        .first<{
          client_id: string;
          user_id: string;
          redirect_uri: string;
          scope: string;
          code_challenge: string;
          expires_at: string;
        }>();

      await c.env.DB.prepare('DELETE FROM oauth_codes WHERE code_hash = ?').bind(codeHash).run();

      if (!row || row.expires_at < nowIso || row.client_id !== clientId || row.redirect_uri !== redirectUri) {
        return c.json({ error: 'invalid_grant' }, 400);
      }

      const pkceOk = await verifyPkceS256(codeVerifier, row.code_challenge);
      if (!pkceOk) {
        return c.json({ error: 'invalid_grant', error_description: 'PKCE verification failed' }, 400);
      }

      const accessToken = `oat_${randomToken(32)}`;
      const refreshToken = `ort_${randomToken(32)}`;
      const accessHash = await sha256Hex(accessToken);
      const refreshHash = await sha256Hex(refreshToken);
      const expiresIn = 3600;
      const expiresAt = new Date(Date.now() + expiresIn * 1000).toISOString();

      await c.env.DB.prepare(
        `INSERT INTO oauth_tokens (token_hash, refresh_token_hash, client_id, user_id, scope, expires_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
        .bind(accessHash, refreshHash, row.client_id, row.user_id, row.scope, expiresAt, nowIso)
        .run();

      return c.json({
        access_token: accessToken,
        token_type: 'Bearer',
        expires_in: expiresIn,
        refresh_token: refreshToken,
        scope: row.scope,
      });
    }

    if (grantType === 'refresh_token') {
      const refreshToken = params.refresh_token || '';
      const clientId = params.client_id || '';
      if (!refreshToken || !clientId) {
        return c.json({ error: 'invalid_request' }, 400);
      }
      const refreshHash = await sha256Hex(refreshToken);
      const row = await c.env.DB.prepare(
        'SELECT token_hash, client_id, user_id, scope FROM oauth_tokens WHERE refresh_token_hash = ?'
      )
        .bind(refreshHash)
        .first<{ token_hash: string; client_id: string; user_id: string; scope: string }>();

      if (!row || row.client_id !== clientId) {
        return c.json({ error: 'invalid_grant' }, 400);
      }

      const newAccess = `oat_${randomToken(32)}`;
      const newRefresh = `ort_${randomToken(32)}`;
      const expiresIn = 3600;
      const expiresAt = new Date(Date.now() + expiresIn * 1000).toISOString();

      await c.env.DB.batch([
        c.env.DB.prepare('DELETE FROM oauth_tokens WHERE token_hash = ?').bind(row.token_hash),
        c.env.DB.prepare(
          `INSERT INTO oauth_tokens (token_hash, refresh_token_hash, client_id, user_id, scope, expires_at, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        ).bind(await sha256Hex(newAccess), await sha256Hex(newRefresh), row.client_id, row.user_id, row.scope, expiresAt, nowIso),
      ]);

      return c.json({
        access_token: newAccess,
        token_type: 'Bearer',
        expires_in: expiresIn,
        refresh_token: newRefresh,
        scope: row.scope,
      });
    }

    return c.json({ error: 'unsupported_grant_type' }, 400);
  });

  return app;
}
