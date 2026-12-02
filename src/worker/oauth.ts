import { Hono, type Context } from 'hono';
import { z } from 'zod';
import type { ScopeName } from '@shared/types';
import type { Env } from './env';
import { newId, randomToken, sha256Hex, timingSafeEqual, verifyPkceS256 } from './crypto';
import { getUserProfile, resolveAuth } from './auth';

const VALID_JOURNAL_SCOPES: readonly ScopeName[] = ['read', 'write', 'analytics'];
const DEFAULT_SCOPE = 'read write analytics';
const CIMD_CACHE_TTL_MS = 10 * 60 * 1000;
const CIMD_MAX_BYTES = 65_536;

interface OAuthClientRow {
  client_id: string;
  client_name: string;
  redirect_uris: string;
  grant_types: string;
  token_endpoint_auth_method: string;
  client_secret_hash: string | null;
  client_uri: string | null;
  logo_uri: string | null;
  is_cimd: number;
  metadata_fetched_at: string | null;
}

export function getOrigin(reqUrl: string, env: Env): string {
  const u = new URL(reqUrl);
  if (u.hostname === 'localhost' || u.hostname === '127.0.0.1' || u.hostname === '[::1]') {
    return `${u.protocol}//${u.host}`;
  }
  if (env.APP_URL) return env.APP_URL.replace(/\/$/, '');
  return `${u.protocol}//${u.host}`;
}

export function normalizeResource(raw: string): string | null {
  try {
    const u = new URL(raw);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    if (u.hash) return null;
    const normalizedPath = u.pathname === '/' ? '' : u.pathname.replace(/\/+$/, '');
    return `${u.protocol}//${u.host}${normalizedPath}`;
  } catch {
    return null;
  }
}

export function isAllowedResource(raw: string, origin: string): boolean {
  const normalized = normalizeResource(raw);
  const normalizedOrigin = normalizeResource(origin);
  if (!normalized || !normalizedOrigin) return false;
  return normalized === `${normalizedOrigin}/mcp` || normalized === normalizedOrigin;
}

function isLoopbackHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  return h === 'localhost' || h === '127.0.0.1' || h === '[::1]' || h === '::1';
}

function isPrivateOrBlockedHost(hostname: string): boolean {
  const raw = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!raw) return true;
  if (
    raw === 'localhost' ||
    raw.endsWith('.localhost') ||
    raw.endsWith('.local') ||
    raw.endsWith('.internal') ||
    raw === '::1' ||
    raw === '::' ||
    raw.startsWith('fc') ||
    raw.startsWith('fd') ||
    raw.startsWith('fe80') ||
    raw.startsWith('::ffff:')
  ) {
    return true;
  }

  // IPv4 literal check
  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(raw);
  if (ipv4Match) {
    const [a, b] = [Number(ipv4Match[1]), Number(ipv4Match[2])];
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }

  // Reject bare integer IP representations
  if (/^\d+$/.test(raw)) return true;

  return false;
}

function isSafeCimdUrl(clientId: string): boolean {
  if (!clientId.startsWith('https://')) return false;
  if (clientId.includes('#')) return false;
  const pathPart = clientId.slice('https://'.length);
  const slashIdx = pathPart.indexOf('/');
  if (slashIdx === -1) return false;
  const rawPath = pathPart.slice(slashIdx).split('?')[0];
  if (rawPath === '/' || rawPath.length <= 1) return false;
  const rawSegments = rawPath.split('/');
  if (rawSegments.some((seg) => seg === '.' || seg === '..')) return false;

  try {
    const u = new URL(clientId);
    if (u.protocol !== 'https:') return false;
    if (u.username || u.password) return false;
    if (u.hash) return false;
    if (u.pathname === '/' || u.pathname.length <= 1) return false;
    if (isPrivateOrBlockedHost(u.hostname)) return false;
    return true;
  } catch {
    return false;
  }
}

function isValidRedirectUri(uri: string, allowCustomSchemes: boolean): boolean {
  if (!uri || uri.includes('#')) return false;
  try {
    const u = new URL(uri);
    if (u.hash) return false;
    if (u.protocol === 'https:') return Boolean(u.hostname);
    if (u.protocol === 'http:') return isLoopbackHost(u.hostname);
    if (!allowCustomSchemes) return false;
    const blocked = ['javascript:', 'data:', 'vbscript:', 'file:', 'blob:'];
    return !blocked.includes(u.protocol);
  } catch {
    return false;
  }
}

function isRedirectUriAllowed(requested: string, allowedUris: string[]): boolean {
  if (allowedUris.includes(requested)) return true;

  // RFC 8252 Section 7.3: loopback redirect URIs allow any ephemeral port
  try {
    const req = new URL(requested);
    if (req.protocol !== 'http:' || !isLoopbackHost(req.hostname) || req.hash) return false;
    return allowedUris.some((regRaw) => {
      try {
        const reg = new URL(regRaw);
        return (
          reg.protocol === 'http:' &&
          reg.hostname.toLowerCase() === req.hostname.toLowerCase() &&
          reg.pathname === req.pathname &&
          reg.search === req.search
        );
      } catch {
        return false;
      }
    });
  } catch {
    return false;
  }
}

function normalizeScopes(rawScope: string): string {
  const requested = rawScope
    .split(/\s+/)
    .map((s) => s.trim())
    .filter((s): s is ScopeName => (VALID_JOURNAL_SCOPES as readonly string[]).includes(s));
  if (requested.length === 0) return DEFAULT_SCOPE;
  return Array.from(new Set(requested)).join(' ');
}

function safeFormDecode(value: string): string {
  try {
    return decodeURIComponent(value.replace(/\+/g, ' '));
  } catch {
    return value;
  }
}

function parseBasicAuth(header: string | undefined): { clientId: string; clientSecret: string } | null {
  if (!header || !header.toLowerCase().startsWith('basic ')) return null;
  try {
    const decoded = atob(header.slice(6).trim());
    const idx = decoded.indexOf(':');
    if (idx === -1) return null;
    return {
      clientId: safeFormDecode(decoded.slice(0, idx)),
      clientSecret: safeFormDecode(decoded.slice(idx + 1)),
    };
  } catch {
    return null;
  }
}

function buildAuthErrorRedirect(
  redirectUri: string,
  origin: string,
  error: string,
  errorDescription?: string,
  state?: string
): string {
  const redirect = new URL(redirectUri);
  redirect.searchParams.set('error', error);
  if (errorDescription) redirect.searchParams.set('error_description', errorDescription);
  if (state) redirect.searchParams.set('state', state);
  redirect.searchParams.set('iss', origin);
  return redirect.toString();
}

async function resolveOAuthClient(db: D1Database, clientId: string): Promise<OAuthClientRow | null> {
  if (!clientId) return null;

  const existing = await db
    .prepare(
      `SELECT client_id, client_name, redirect_uris, grant_types, token_endpoint_auth_method,
              client_secret_hash, client_uri, logo_uri, is_cimd, metadata_fetched_at
       FROM oauth_clients WHERE client_id = ?`
    )
    .bind(clientId)
    .first<OAuthClientRow>();

  if (!clientId.startsWith('https://')) {
    return existing ?? null;
  }

  // OAuth Client ID Metadata Document (CIMD) resolution
  if (!isSafeCimdUrl(clientId)) return null;

  if (existing && existing.is_cimd && existing.metadata_fetched_at) {
    const fetchedMs = Date.parse(existing.metadata_fetched_at);
    if (!Number.isNaN(fetchedMs) && Date.now() - fetchedMs < CIMD_CACHE_TTL_MS) {
      return existing;
    }
  }

  try {
    const res = await fetch(clientId, {
      method: 'GET',
      redirect: 'manual',
      headers: {
        Accept: 'application/json',
        'User-Agent': 'journal-josh-software-oauth/1.0 (+https://journal.josh.software)',
      },
      signal: AbortSignal.timeout(5000),
    });
    if (res.status === 410) {
      return null;
    }
    if (res.status !== 200) {
      console.error('CIMD fetch returned non-200 status', { clientId, status: res.status });
      const transient = res.status === 404 || res.status === 408 || res.status === 429 || res.status >= 500;
      return transient && existing?.is_cimd ? existing : null;
    }

    const rawText = await res.text();
    if (rawText.length > CIMD_MAX_BYTES) return null;

    const doc = JSON.parse(rawText) as Record<string, unknown>;
    if (!doc || typeof doc !== 'object') return null;

    // RFC 3986 simple string comparison: document's client_id must equal URL exactly
    if (doc.client_id !== clientId) return null;

    if (!Array.isArray(doc.redirect_uris) || doc.redirect_uris.length === 0) return null;
    const redirectUris = doc.redirect_uris.filter((u): u is string => typeof u === 'string');
    if (redirectUris.length !== doc.redirect_uris.length) return null;
    if (!redirectUris.every((u) => isValidRedirectUri(u, false))) return null;

    // Verify public PKCE ('none') is permitted by client metadata (supporting MCP SEP-3149 plural array)
    const advertisedMethods = Array.isArray(doc.token_endpoint_auth_methods_supported)
      ? doc.token_endpoint_auth_methods_supported.filter((m): m is string => typeof m === 'string')
      : [typeof doc.token_endpoint_auth_method === 'string' ? doc.token_endpoint_auth_method : 'none'];
    if (!advertisedMethods.includes('none')) return null;

    const parsedUrl = new URL(clientId);
    const clientName =
      typeof doc.client_name === 'string' && doc.client_name.trim()
        ? doc.client_name.trim().slice(0, 120)
        : parsedUrl.hostname;
    const clientUri =
      typeof doc.client_uri === 'string' && /^https?:\/\//.test(doc.client_uri)
        ? doc.client_uri.slice(0, 300)
        : `https://${parsedUrl.hostname}`;
    const logoUri =
      typeof doc.logo_uri === 'string' && /^https:\/\//.test(doc.logo_uri) ? doc.logo_uri.slice(0, 300) : null;
    const grantTypes =
      Array.isArray(doc.grant_types) && doc.grant_types.every((g) => typeof g === 'string')
        ? (doc.grant_types as string[])
        : ['authorization_code', 'refresh_token'];

    const nowIso = new Date().toISOString();
    await db
      .prepare(
        `INSERT INTO oauth_clients (
           client_id, client_name, redirect_uris, grant_types, token_endpoint_auth_method,
           client_secret_hash, client_uri, logo_uri, is_cimd, metadata_fetched_at, created_at
         )
         VALUES (?, ?, ?, ?, 'none', NULL, ?, ?, 1, ?, ?)
         ON CONFLICT(client_id) DO UPDATE SET
           client_name = excluded.client_name,
           redirect_uris = excluded.redirect_uris,
           grant_types = excluded.grant_types,
           token_endpoint_auth_method = 'none',
           client_uri = excluded.client_uri,
           logo_uri = excluded.logo_uri,
           is_cimd = 1,
           metadata_fetched_at = excluded.metadata_fetched_at`
      )
      .bind(
        clientId,
        clientName,
        JSON.stringify(redirectUris),
        JSON.stringify(grantTypes),
        clientUri,
        logoUri,
        nowIso,
        nowIso
      )
      .run();

    return {
      client_id: clientId,
      client_name: clientName,
      redirect_uris: JSON.stringify(redirectUris),
      grant_types: JSON.stringify(grantTypes),
      token_endpoint_auth_method: 'none',
      client_secret_hash: null,
      client_uri: clientUri,
      logo_uri: logoUri,
      is_cimd: 1,
      metadata_fetched_at: nowIso,
    };
  } catch (err) {
    console.error('CIMD fetch/resolution error', { clientId, error: err instanceof Error ? err.message : String(err) });
    return existing?.is_cimd ? existing : null;
  }
}

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, Accept, MCP-Protocol-Version',
};

const SCOPE_LABELS: Record<ScopeName, string> = {
  read: 'Read journal entries, moods, activities, templates, and goals',
  write: 'Create, edit, and delete journal entries, moods, activities, and goals',
  analytics: 'View mood trends, streaks, correlations, and Year in Pixels',
  admin: 'Manage account tokens and backups',
};

export function createOAuthRouter(): Hono<{ Bindings: Env }> {
  const app = new Hono<{ Bindings: Env }>();

  const handleCorsPreflight = () => new Response(null, { status: 204, headers: CORS_HEADERS });

  const protectedResourceMetadata = (c: Context<{ Bindings: Env }>) => {
    const origin = getOrigin(c.req.url, c.env);
    return c.json(
      {
        resource: `${origin}/mcp`,
        authorization_servers: [origin],
        scopes_supported: [...VALID_JOURNAL_SCOPES],
        bearer_methods_supported: ['header'],
        resource_name: c.env.APP_NAME || 'Journal',
        resource_documentation: origin,
      },
      200,
      CORS_HEADERS
    );
  };

  const authorizationServerMetadata = (c: Context<{ Bindings: Env }>) => {
    const origin = getOrigin(c.req.url, c.env);
    return c.json(
      {
        issuer: origin,
        authorization_endpoint: `${origin}/oauth/authorize`,
        token_endpoint: `${origin}/oauth/token`,
        registration_endpoint: `${origin}/oauth/register`,
        revocation_endpoint: `${origin}/oauth/revoke`,
        userinfo_endpoint: `${origin}/oauth/userinfo`,
        response_types_supported: ['code'],
        response_modes_supported: ['query'],
        grant_types_supported: ['authorization_code', 'refresh_token'],
        code_challenge_methods_supported: ['S256'],
        token_endpoint_auth_methods_supported: ['none', 'client_secret_post', 'client_secret_basic'],
        revocation_endpoint_auth_methods_supported: ['none', 'client_secret_post', 'client_secret_basic'],
        scopes_supported: [...VALID_JOURNAL_SCOPES],
        authorization_response_iss_parameter_supported: true,
        client_id_metadata_document_supported: true,
      },
      200,
      CORS_HEADERS
    );
  };

  // RFC 9728 Protected Resource Metadata (root and path-inserted /mcp form)
  app.options('/.well-known/oauth-protected-resource', handleCorsPreflight);
  app.options('/.well-known/oauth-protected-resource/mcp', handleCorsPreflight);
  app.get('/.well-known/oauth-protected-resource', protectedResourceMetadata);
  app.get('/.well-known/oauth-protected-resource/mcp', protectedResourceMetadata);

  // RFC 8414 Authorization Server Metadata + OpenID Connect Discovery 1.0 alias
  app.options('/.well-known/oauth-authorization-server', handleCorsPreflight);
  app.options('/.well-known/openid-configuration', handleCorsPreflight);
  app.get('/.well-known/oauth-authorization-server', authorizationServerMetadata);
  app.get('/.well-known/openid-configuration', authorizationServerMetadata);

  // RFC 7591 Dynamic Client Registration
  app.options('/oauth/register', handleCorsPreflight);
  app.post('/oauth/register', async (c) => {
    const body = await c.req.json().catch(() => ({}));
    const schema = z.object({
      client_name: z.string().min(1).max(120).default('MCP Client'),
      redirect_uris: z.array(z.string().min(1)).min(1).max(20),
      grant_types: z.array(z.string()).optional(),
      response_types: z.array(z.string()).optional(),
      token_endpoint_auth_method: z.enum(['none', 'client_secret_post', 'client_secret_basic']).optional(),
      client_uri: z.string().url().max(300).optional(),
      logo_uri: z.string().url().max(300).optional(),
    });
    const parsed = schema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        { error: 'invalid_client_metadata', error_description: parsed.error.issues[0]?.message || parsed.error.message },
        400,
        CORS_HEADERS
      );
    }

    if (!parsed.data.redirect_uris.every((uri) => isValidRedirectUri(uri, true))) {
      return c.json(
        {
          error: 'invalid_redirect_uri',
          error_description: 'redirect_uris must use HTTPS, loopback HTTP, or a valid native app scheme without fragments.',
        },
        400,
        CORS_HEADERS
      );
    }

    const clientId = `mcp_${newId()}`;
    const now = new Date();
    const nowIso = now.toISOString();
    const issuedAt = Math.floor(now.getTime() / 1000);
    const grantTypes = parsed.data.grant_types ?? ['authorization_code', 'refresh_token'];
    const responseTypes = parsed.data.response_types ?? ['code'];
    const authMethod = parsed.data.token_endpoint_auth_method ?? 'none';

    const isConfidential = authMethod === 'client_secret_post' || authMethod === 'client_secret_basic';
    const clientSecret = isConfidential ? `mcs_${randomToken(32)}` : null;
    const clientSecretHash = clientSecret ? await sha256Hex(clientSecret) : null;

    await c.env.DB.prepare(
      `INSERT INTO oauth_clients (
         client_id, client_name, redirect_uris, grant_types, token_endpoint_auth_method,
         client_secret_hash, client_uri, logo_uri, is_cimd, metadata_fetched_at, created_at
       )
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, NULL, ?)`
    )
      .bind(
        clientId,
        parsed.data.client_name,
        JSON.stringify(parsed.data.redirect_uris),
        JSON.stringify(grantTypes),
        authMethod,
        clientSecretHash,
        parsed.data.client_uri ?? null,
        parsed.data.logo_uri ?? null,
        nowIso
      )
      .run();

    return c.json(
      {
        client_id: clientId,
        client_id_issued_at: issuedAt,
        client_name: parsed.data.client_name,
        redirect_uris: parsed.data.redirect_uris,
        grant_types: grantTypes,
        response_types: responseTypes,
        token_endpoint_auth_method: authMethod,
        ...(parsed.data.client_uri ? { client_uri: parsed.data.client_uri } : {}),
        ...(parsed.data.logo_uri ? { logo_uri: parsed.data.logo_uri } : {}),
        ...(clientSecret ? { client_secret: clientSecret, client_secret_expires_at: 0 } : {}),
      },
      201,
      { ...CORS_HEADERS, 'Cache-Control': 'no-store' }
    );
  });

  // Authorization endpoint: renders consent page for signed-in users
  app.get('/oauth/authorize', async (c) => {
    const origin = getOrigin(c.req.url, c.env);
    const clientId = c.req.query('client_id') || '';
    const redirectUri = c.req.query('redirect_uri') || '';
    const responseType = c.req.query('response_type') || '';
    const rawScope = c.req.query('scope') || DEFAULT_SCOPE;
    const state = c.req.query('state') || '';
    const codeChallenge = c.req.query('code_challenge') || '';
    const codeChallengeMethod = c.req.query('code_challenge_method') || '';
    const rawResource = c.req.query('resource') || '';

    if (!clientId || !redirectUri) {
      return c.text('Missing required client_id or redirect_uri parameter.', 400);
    }

    const client = await resolveOAuthClient(c.env.DB, clientId);
    if (!client) return c.text('Unknown or invalid OAuth client_id.', 400);

    const allowedUris: string[] = JSON.parse(client.redirect_uris);
    if (!isRedirectUriAllowed(redirectUri, allowedUris)) {
      return c.text('redirect_uri is not registered for this client.', 400);
    }

    if (responseType !== 'code') {
      return c.redirect(
        buildAuthErrorRedirect(redirectUri, origin, 'unsupported_response_type', 'Only response_type=code is supported.', state)
      );
    }

    if (!codeChallenge || codeChallengeMethod !== 'S256') {
      return c.redirect(
        buildAuthErrorRedirect(redirectUri, origin, 'invalid_request', 'PKCE S256 code_challenge is required.', state)
      );
    }

    let resource = `${origin}/mcp`;
    if (rawResource) {
      if (!isAllowedResource(rawResource, origin)) {
        return c.redirect(
          buildAuthErrorRedirect(redirectUri, origin, 'invalid_target', 'Invalid resource indicator for this MCP server.', state)
        );
      }
      resource = normalizeResource(rawResource)!;
    }

    const auth = await resolveAuth(c);
    if (!auth) {
      const reqUrl = new URL(c.req.url);
      const returnTo = encodeURIComponent(`${reqUrl.pathname}${reqUrl.search}`);
      return c.redirect(`/?returnTo=${returnTo}`);
    }

    const scope = normalizeScopes(rawScope);
    const scopeItems = scope.split(/\s+/) as ScopeName[];
    const user = await getUserProfile(c.env.DB, auth.userId);
    const redirectHost = (() => {
      try {
        return new URL(redirectUri).host;
      } catch {
        return redirectUri;
      }
    })();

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
    body { font-family: "IBM Plex Sans", -apple-system, BlinkMacSystemFont, sans-serif; background: var(--bg); color: var(--fg); display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; padding: 24px; }
    .panel { max-width: 420px; width: 100%; border-top: 1px solid var(--border); padding-top: 24px; }
    h1 { margin: 0 0 8px; font-family: "IBM Plex Serif", Georgia, serif; font-weight: 500; font-size: 26px; line-height: 1.2; }
    p { color: var(--muted); font-size: 14px; line-height: 1.6; margin: 0 0 16px; }
    .meta { font-family: "IBM Plex Mono", ui-monospace, monospace; font-size: 12px; color: var(--muted); margin-bottom: 16px; word-break: break-all; }
    .scopes { border-top: 1px solid var(--border); border-bottom: 1px solid var(--border); padding: 14px 0; margin: 16px 0 24px; }
    .scopes-title { font-size: 12px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.04em; color: var(--muted); margin: 0 0 10px; }
    ul { margin: 0; padding-left: 18px; color: var(--fg); font-size: 14px; line-height: 1.6; }
    li + li { margin-top: 4px; }
    .actions { display: flex; gap: 8px; }
    button { flex: 1; padding: 10px 14px; border-radius: 4px; font-weight: 500; cursor: pointer; font-size: 14px; }
    .approve { background: var(--btn-bg); color: var(--btn-fg); border: 1px solid var(--btn-bg); }
    .deny { background: transparent; color: var(--fg); border: 1px solid var(--border); }
  </style>
</head>
<body>
  <div class="panel">
    <h1>Authorize ${esc(client.client_name)}</h1>
    <div class="meta">${esc(redirectHost)}</div>
    <p>Signed in as <strong>${esc(user?.email ?? '')}</strong>. This application is requesting access to your Journal MCP server.</p>
    <div class="scopes">
      <div class="scopes-title">Permissions</div>
      <ul>
        ${scopeItems.map((sc) => `<li>${esc(SCOPE_LABELS[sc] || sc)}</li>`).join('')}
      </ul>
    </div>
    <form method="POST" action="/oauth/authorize">
      <input type="hidden" name="client_id" value="${esc(clientId)}" />
      <input type="hidden" name="redirect_uri" value="${esc(redirectUri)}" />
      <input type="hidden" name="scope" value="${esc(scope)}" />
      <input type="hidden" name="state" value="${esc(state)}" />
      <input type="hidden" name="code_challenge" value="${esc(codeChallenge)}" />
      <input type="hidden" name="code_challenge_method" value="${esc(codeChallengeMethod)}" />
      <input type="hidden" name="resource" value="${esc(resource)}" />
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
    const origin = getOrigin(c.req.url, c.env);
    const requestOrigin = new URL(c.req.url).origin;
    const reqOriginHeader = c.req.header('Origin')?.replace(/\/$/, '');
    if (reqOriginHeader && reqOriginHeader !== origin && reqOriginHeader !== requestOrigin) {
      return c.text('Cross-site authorization submission rejected.', 403);
    }

    const auth = await resolveAuth(c);
    if (!auth) return c.json({ error: 'unauthorized' }, 401);

    const form = await c.req.parseBody();
    const clientId = String(form.client_id || '');
    const redirectUri = String(form.redirect_uri || '');
    const scope = normalizeScopes(String(form.scope || DEFAULT_SCOPE));
    const state = String(form.state || '');
    const codeChallenge = String(form.code_challenge || '');
    const rawResource = String(form.resource || '');
    const decision = String(form.decision || 'deny');

    const client = await resolveOAuthClient(c.env.DB, clientId);
    if (!client) return c.text('Unknown client', 400);
    const allowedUris: string[] = JSON.parse(client.redirect_uris);
    if (!isRedirectUriAllowed(redirectUri, allowedUris)) return c.text('Invalid redirect_uri', 400);

    let resource = `${origin}/mcp`;
    if (rawResource) {
      if (!isAllowedResource(rawResource, origin)) {
        return c.redirect(
          buildAuthErrorRedirect(redirectUri, origin, 'invalid_target', 'Invalid resource indicator.', state)
        );
      }
      resource = normalizeResource(rawResource)!;
    }

    if (decision !== 'approve') {
      return c.redirect(
        buildAuthErrorRedirect(redirectUri, origin, 'access_denied', 'The user denied the authorization request.', state)
      );
    }

    if (!codeChallenge) {
      return c.redirect(
        buildAuthErrorRedirect(redirectUri, origin, 'invalid_request', 'Missing code_challenge.', state)
      );
    }

    const code = `oac_${randomToken(32)}`;
    const codeHash = await sha256Hex(code);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + 5 * 60 * 1000).toISOString();

    await c.env.DB.prepare(
      `INSERT INTO oauth_codes (code_hash, client_id, user_id, redirect_uri, scope, code_challenge, code_challenge_method, resource, expires_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 'S256', ?, ?, ?)`
    )
      .bind(codeHash, clientId, auth.userId, redirectUri, scope, codeChallenge, resource, expiresAt, now.toISOString())
      .run();

    const redirect = new URL(redirectUri);
    redirect.searchParams.set('code', code);
    if (state) redirect.searchParams.set('state', state);
    redirect.searchParams.set('iss', origin);
    return c.redirect(redirect.toString());
  });

  // Token exchange endpoint (authorization_code + refresh_token)
  app.options('/oauth/token', handleCorsPreflight);
  app.post('/oauth/token', async (c) => {
    const origin = getOrigin(c.req.url, c.env);
    const tokenHeaders = {
      ...CORS_HEADERS,
      'Cache-Control': 'no-store',
      Pragma: 'no-cache',
    };

    const contentType = c.req.header('content-type') || '';
    const params: Record<string, string> = contentType.includes('application/json')
      ? await c.req.json().catch(() => ({}))
      : Object.fromEntries(Object.entries(await c.req.parseBody()).map(([k, v]) => [k, String(v)]));

    const basicAuth = parseBasicAuth(c.req.header('Authorization'));
    const clientId = basicAuth?.clientId || params.client_id || '';
    const clientSecret = basicAuth?.clientSecret || params.client_secret || '';

    if (!clientId) {
      return c.json({ error: 'invalid_client', error_description: 'Missing client_id.' }, 401, tokenHeaders);
    }

    const client = await resolveOAuthClient(c.env.DB, clientId);
    if (!client) {
      return c.json({ error: 'invalid_client', error_description: 'Unknown client_id.' }, 401, tokenHeaders);
    }

    if (client.client_secret_hash) {
      if (!clientSecret) {
        return c.json({ error: 'invalid_client', error_description: 'Missing client_secret.' }, 401, tokenHeaders);
      }
      const providedHash = await sha256Hex(clientSecret);
      if (!timingSafeEqual(providedHash, client.client_secret_hash)) {
        return c.json({ error: 'invalid_client', error_description: 'Invalid client credentials.' }, 401, tokenHeaders);
      }
    }

    const grantType = params.grant_type;
    const nowIso = new Date().toISOString();

    if (grantType === 'authorization_code') {
      const code = params.code || '';
      const redirectUri = params.redirect_uri || '';
      const codeVerifier = params.code_verifier || '';
      const rawResource = params.resource || '';

      if (!code || !redirectUri || !codeVerifier) {
        return c.json({ error: 'invalid_request', error_description: 'code, redirect_uri, and code_verifier are required.' }, 400, tokenHeaders);
      }

      const codeHash = await sha256Hex(code);
      const row = await c.env.DB.prepare(
        'SELECT client_id, user_id, redirect_uri, scope, code_challenge, resource, expires_at FROM oauth_codes WHERE code_hash = ?'
      )
        .bind(codeHash)
        .first<{
          client_id: string;
          user_id: string;
          redirect_uri: string;
          scope: string;
          code_challenge: string;
          resource: string | null;
          expires_at: string;
        }>();

      await c.env.DB.prepare('DELETE FROM oauth_codes WHERE code_hash = ?').bind(codeHash).run();

      if (!row || row.expires_at < nowIso || row.client_id !== clientId || row.redirect_uri !== redirectUri) {
        return c.json({ error: 'invalid_grant' }, 400, tokenHeaders);
      }

      let boundResource = row.resource || `${origin}/mcp`;
      if (rawResource) {
        if (!isAllowedResource(rawResource, origin)) {
          return c.json({ error: 'invalid_target', error_description: 'Invalid resource indicator.' }, 400, tokenHeaders);
        }
        const normalizedReqResource = normalizeResource(rawResource)!;
        if (row.resource && normalizeResource(row.resource) !== normalizedReqResource) {
          return c.json(
            { error: 'invalid_target', error_description: 'resource parameter does not match authorization request.' },
            400,
            tokenHeaders
          );
        }
        boundResource = normalizedReqResource;
      }

      const pkceOk = await verifyPkceS256(codeVerifier, row.code_challenge);
      if (!pkceOk) {
        return c.json({ error: 'invalid_grant', error_description: 'PKCE verification failed' }, 400, tokenHeaders);
      }

      const accessToken = `oat_${randomToken(32)}`;
      const refreshToken = `ort_${randomToken(32)}`;
      const accessHash = await sha256Hex(accessToken);
      const refreshHash = await sha256Hex(refreshToken);
      const expiresIn = 3600;
      const expiresAt = new Date(Date.now() + expiresIn * 1000).toISOString();

      await c.env.DB.prepare(
        `INSERT INTO oauth_tokens (token_hash, refresh_token_hash, client_id, user_id, scope, resource, expires_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
        .bind(accessHash, refreshHash, row.client_id, row.user_id, row.scope, boundResource, expiresAt, nowIso)
        .run();

      return c.json(
        {
          access_token: accessToken,
          token_type: 'Bearer',
          expires_in: expiresIn,
          refresh_token: refreshToken,
          scope: row.scope,
        },
        200,
        tokenHeaders
      );
    }

    if (grantType === 'refresh_token') {
      const refreshToken = params.refresh_token || '';
      const rawResource = params.resource || '';
      if (!refreshToken) {
        return c.json({ error: 'invalid_request', error_description: 'refresh_token is required.' }, 400, tokenHeaders);
      }
      const refreshHash = await sha256Hex(refreshToken);
      const row = await c.env.DB.prepare(
        'SELECT token_hash, client_id, user_id, scope, resource FROM oauth_tokens WHERE refresh_token_hash = ?'
      )
        .bind(refreshHash)
        .first<{ token_hash: string; client_id: string; user_id: string; scope: string; resource: string | null }>();

      if (!row || row.client_id !== clientId) {
        return c.json({ error: 'invalid_grant' }, 400, tokenHeaders);
      }

      let boundResource = row.resource || `${origin}/mcp`;
      if (rawResource) {
        if (!isAllowedResource(rawResource, origin)) {
          return c.json({ error: 'invalid_target', error_description: 'Invalid resource indicator.' }, 400, tokenHeaders);
        }
        const normalizedReqResource = normalizeResource(rawResource)!;
        if (row.resource && normalizeResource(row.resource) !== normalizedReqResource) {
          return c.json({ error: 'invalid_target', error_description: 'resource mismatch on refresh.' }, 400, tokenHeaders);
        }
        boundResource = normalizedReqResource;
      }

      let grantedScope = row.scope;
      if (params.scope) {
        const existingScopes = new Set(row.scope.split(/\s+/));
        const requested = params.scope
          .split(/\s+/)
          .filter((s) => (VALID_JOURNAL_SCOPES as readonly string[]).includes(s));
        if (requested.some((s) => !existingScopes.has(s))) {
          return c.json({ error: 'invalid_scope', error_description: 'Requested scope exceeds original grant.' }, 400, tokenHeaders);
        }
        if (requested.length > 0) grantedScope = Array.from(new Set(requested)).join(' ');
      }

      const newAccess = `oat_${randomToken(32)}`;
      const newRefresh = `ort_${randomToken(32)}`;
      const expiresIn = 3600;
      const expiresAt = new Date(Date.now() + expiresIn * 1000).toISOString();

      await c.env.DB.batch([
        c.env.DB.prepare('DELETE FROM oauth_tokens WHERE token_hash = ?').bind(row.token_hash),
        c.env.DB.prepare(
          `INSERT INTO oauth_tokens (token_hash, refresh_token_hash, client_id, user_id, scope, resource, expires_at, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        ).bind(
          await sha256Hex(newAccess),
          await sha256Hex(newRefresh),
          row.client_id,
          row.user_id,
          grantedScope,
          boundResource,
          expiresAt,
          nowIso
        ),
      ]);

      return c.json(
        {
          access_token: newAccess,
          token_type: 'Bearer',
          expires_in: expiresIn,
          refresh_token: newRefresh,
          scope: grantedScope,
        },
        200,
        tokenHeaders
      );
    }

    return c.json({ error: 'unsupported_grant_type' }, 400, tokenHeaders);
  });

  // RFC 7009 Token Revocation
  app.options('/oauth/revoke', handleCorsPreflight);
  app.post('/oauth/revoke', async (c) => {
    const contentType = c.req.header('content-type') || '';
    const params: Record<string, string> = contentType.includes('application/json')
      ? await c.req.json().catch(() => ({}))
      : Object.fromEntries(Object.entries(await c.req.parseBody()).map(([k, v]) => [k, String(v)]));

    const token = params.token || '';
    if (token) {
      const tokenHash = await sha256Hex(token);
      const basicAuth = parseBasicAuth(c.req.header('Authorization'));
      const clientId = basicAuth?.clientId || params.client_id || '';
      if (clientId) {
        await c.env.DB.prepare(
          'DELETE FROM oauth_tokens WHERE client_id = ? AND (token_hash = ? OR refresh_token_hash = ?)'
        )
          .bind(clientId, tokenHash, tokenHash)
          .run();
      } else {
        await c.env.DB.prepare('DELETE FROM oauth_tokens WHERE token_hash = ? OR refresh_token_hash = ?')
          .bind(tokenHash, tokenHash)
          .run();
      }
    }

    return c.json({ ok: true }, 200, { ...CORS_HEADERS, 'Cache-Control': 'no-store' });
  });

  // OIDC UserInfo endpoint
  app.options('/oauth/userinfo', handleCorsPreflight);
  app.get('/oauth/userinfo', async (c) => {
    const auth = await resolveAuth(c);
    if (!auth) {
      return c.json({ error: 'invalid_token' }, 401, {
        ...CORS_HEADERS,
        'WWW-Authenticate': 'Bearer error="invalid_token"',
      });
    }
    const user = await getUserProfile(c.env.DB, auth.userId);
    if (!user) return c.json({ error: 'not_found' }, 404, CORS_HEADERS);
    return c.json(
      {
        sub: user.id,
        name: user.displayName,
        email: user.email,
        email_verified: true,
      },
      200,
      { ...CORS_HEADERS, 'Cache-Control': 'no-store' }
    );
  });

  return app;
}
