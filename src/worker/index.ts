import { Hono } from 'hono';
import type { Env } from './env';
import { createApiRouter } from './routes/api';
import { createMcpRouter } from './mcp/server';
import { createOAuthRouter } from './oauth';
import { dispatchDueReminders } from './services/reminders';

export function createApp(): Hono<{ Bindings: Env }> {
  const app = new Hono<{ Bindings: Env }>();

  // OAuth 2.1 Discovery & Authorization routes for Remote MCP clients
  app.route('/', createOAuthRouter());

  // Remote Streamable HTTP MCP Server
  app.route('/mcp', createMcpRouter());

  // REST API for PWA & multi-device clients
  app.route('/api', createApiRouter());

  // Serve built SPA static assets on Cloudflare Workers
  app.all('*', async (c) => {
    if (c.env.ASSETS) {
      return c.env.ASSETS.fetch(c.req.raw);
    }
    return c.text('Not Found', 404);
  });

  return app;
}

const app = createApp();

export default {
  fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> | Response {
    return app.fetch(request, env, ctx);
  },
  async scheduled(_controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(dispatchDueReminders(env));
  },
};
