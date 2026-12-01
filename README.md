# journal.josh.software — Daylio Cloud PWA + Remote MCP

A multi-user, Cloudflare-native installable Web & Mobile PWA implementing Daylio's knowledge-base feature set, paired with a full read/write/analytics **Remote Streamable HTTP MCP Server** (`/mcp`).

## Stack (All-in-One Cloudflare Free Tier)

- **Compute & Static Assets:** Cloudflare Workers (`@cloudflare/vite-plugin`, Hono API, React 19 + Tailwind CSS v4 PWA)
- **Database:** Cloudflare D1 (SQLite at the edge, schema in `migrations/0001_initial.sql`)
- **Media Storage:** Cloudflare R2 (photos & voice memos, tenant-isolated per user)
- **Reminders:** Cloudflare Cron Triggers (`*/15 * * * *`) + Web Push (VAPID)
- **Optional Audio Transcription:** Cloudflare Workers AI (`@cf/openai/whisper`) when an `AI` binding is enabled
- **Remote MCP:** Streamable HTTP (`POST /mcp`) with OAuth 2.1 + PKCE + Dynamic Client Registration (`/.well-known/oauth-protected-resource`) and scoped Personal API Tokens (`jnl_...`)

## Implemented Daylio Knowledge-Base Features

- **Moods:** 5 default mood categories (levels 1–5), unlimited custom sub-moods, tier reassignment, archiving, deleting (reassigning entries to category default), replacing/merging moods, emoji styles, and curated + custom color palettes.
- **Activities & Groups:** Collapsible activity groups, 65+ Lucide icons, custom activities, archiving, merging, and automatic syncing with linked activity goals.
- **Entries, Notes & Templates:** Fast 2-tap check-in, backdating date & time, Quick Note + Full Note with markdown formatting toolbar, built-in Daylio writing templates (*Gratitude Entry*, *Idea*, *To-Do List*, *Night Brain Dump*) + custom templates, and IndexedDB offline entry queue with automatic reconnect sync.
- **Photos & Voice Memos:** Up to 9 photos per entry, camera/library picker, dedicated **Photo Gallery** (`More > Photo Gallery`) with "Show Entry" jump, and in-browser voice memo recording with optional transcription.
- **Goals, Habits & Achievements:** Challenge goals & Activity-linked goals (with historical backfill when backdated), daily (specific weekdays), weekly, and monthly repetition, top-of-Entries quick-tick bar, Level (never drops), Current & Longest Streaks, 1-week & 4-week success rates with trend deltas, per-goal reminders, archive/restore, and milestone achievements.
- **Calendar, Search & Statistics:** Monthly mood calendar (respects Monday/Sunday/Saturday week start), full-text search across notes & transcripts + multi-criteria filters, Mood Chart, clickable Mood Count (with per-mood detail stats), Activity-to-Mood Correlations & co-occurring activities, Day-of-Week averages, and **Year in Pixels** with PNG image export.
- **Accessibility & Localization:** Light/Dark/System mode, Font Size (SM/MD/LG/XL), High Contrast mode, Colorblind-safe (Okabe-Ito) palette, multi-language UI (`en`, `es`, `fr`, `de`, `cs`), 12h/24h time format, and configurable start of week.
- **Security & Portability:** Multi-user accounts (PBKDF2-SHA256), multi-device session management, 4–6 digit PIN lock with auto-lock timer, WebAuthn biometric passkey unlock, PDF export (period selector, Show Counts table, Include Photos toggle), Daylio CSV export & import, full JSON Backup & Restore, Clear All Data, and Delete Account.

## Local Development

```bash
pnpm install
pnpm db:migrate:local
pnpm dev
```

Run tests, typecheck, and production build:

```bash
pnpm test
pnpm typecheck
pnpm build
```

## Deploying to Cloudflare (Free Tier)

1. Create D1 database and R2 bucket:

```bash
npx wrangler d1 create journal-db
npx wrangler r2 bucket create journal-media
```

2. Put the returned `database_id` into `wrangler.jsonc` and set `APP_URL` (e.g., `https://journal.josh.software`).
3. Optional: configure Web Push VAPID secrets (`VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`) via `wrangler secret put`.
4. Apply migrations and deploy:

```bash
pnpm db:migrate:remote
pnpm deploy
```

## Connecting an MCP Client

Connect to `https://journal.josh.software/mcp` using either:
- **OAuth 2.1 + PKCE** (auto-discovered via `/.well-known/oauth-protected-resource`), or
- **Scoped Personal API Token** generated in **More > MCP Server & API Tokens**:

```json
{
  "mcpServers": {
    "daylio-journal": {
      "url": "https://journal.josh.software/mcp",
      "headers": {
        "Authorization": "Bearer jnl_your_token_here"
      }
    }
  }
}
```
