# references/deployment.md — Production Deployment

The single recommended path is **Cloudflare Workers (bot) + Cloudflare
Pages (Mini App) + Neon (Postgres) + Upstash (Redis if needed)**. It's
free at low scale, global edge, and pairs cleanly. This file documents
that path plus credible alternatives.

---

## 1. Default architecture

```
                   ┌────────────────┐
                   │  Telegram      │
                   └────────┬───────┘
                            │ webhook + secret_token
                            ▼
              ┌──────────────────────────┐
              │  Cloudflare Worker (bot) │
              │  Hono + grammY           │
              │  /webhook/<secret>       │
              │  /api/*                  │
              └──┬─────────┬─────────────┘
                 │         │ KV / D1
                 │         ▼
                 │   ┌──────────────┐
                 │   │ KV / D1 /    │
                 │   │ Sessions     │
                 │   └──────────────┘
                 │
                 │ HTTP (Postgres over HTTP)
                 ▼
        ┌──────────────────┐
        │  Neon Postgres   │
        │  (Drizzle ORM)   │
        └──────────────────┘

                 ┌────────────────────────┐
       Telegram  │  Cloudflare Pages       │
       Mini App  │  Vite + React build     │
       opens →   │  static SPA             │
                 └────────────────────────┘
```

---

## 2. Cloudflare Workers — bot deployment

### `wrangler.toml`

```toml
name = "acme-bot"
main = "src/index.ts"
compatibility_date = "2026-04-01"
compatibility_flags = ["nodejs_compat"]

[vars]
BOT_USERNAME = "acme_bot"

# Add Worker secrets via:
#   wrangler secret put BOT_TOKEN
#   wrangler secret put BOT_INFO       # JSON of getMe()
#   wrangler secret put WEBHOOK_SECRET
#   wrangler secret put DATABASE_URL
#   wrangler secret put SESSION_SECRET

[[kv_namespaces]]
binding = "SESSIONS"
id = "<your-kv-id>"

[[d1_databases]]
binding = "DB"
database_name = "acme-bot"
database_id = "<your-d1-id>"
```

### Worker entry

```ts
// src/index.ts
import { Hono } from "hono";
import { Bot, webhookCallback } from "grammy";
import { telegramAuth } from "./middleware/auth";
import { setupBot } from "./bot";

interface Env {
  BOT_TOKEN: string;
  BOT_INFO: string;            // JSON of getMe()
  WEBHOOK_SECRET: string;
  SESSIONS: KVNamespace;
  DATABASE_URL: string;
}

const app = new Hono<{ Bindings: Env }>();

app.post("/webhook/:secret", async (c) => {
  if (c.req.param("secret") !== c.env.WEBHOOK_SECRET) {
    return c.text("forbidden", 403);
  }
  const bot = setupBot({
    token: c.env.BOT_TOKEN,
    botInfo: JSON.parse(c.env.BOT_INFO),
    env: c.env,
  });
  return webhookCallback(bot, "hono", { secretToken: c.env.WEBHOOK_SECRET })(c);
});

app.use("/api/*", async (c, next) => telegramAuth({ botToken: c.env.BOT_TOKEN })(c, next));
app.get("/api/me", (c) => c.json({ user: c.get("tgUser") }));
// … more API routes

export default app;
```

### Deploy

```bash
pnpm wrangler deploy
```

### Caveats

- **Workers cold start** is ~5ms. If you don't pass `botInfo`, every cold
  start does a `getMe` round-trip (~200ms). **Always set `BOT_INFO`.**
- **`setMyCommands` must be called BEFORE `handleUpdate`** in serverless,
  not after. Run it once via `scripts/setup-bot.ts` instead of from the
  Worker.
- **Workers can't long-poll.** Webhooks only.
- **Workers free tier**: 100k requests/day, 10ms CPU/request. Enough for
  small bots; upgrade to Workers Paid ($5/month) for production.
- **Environment access**: in Workers, `process.env` doesn't exist by
  default. Use `c.env` (Hono) or pass `env` explicitly.

---

## 3. Cloudflare Pages — Mini App deployment

### `vite.config.ts`

```ts
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import mkcert from "vite-plugin-mkcert";

export default defineConfig({
  plugins: [react(), mkcert()],
  base: "/",                            // change if deploying to a sub-path
  server: { https: true, host: true },  // mkcert provides certs for ngrok etc.
  build: {
    target: "es2020",
    sourcemap: true,                    // for Sentry
    rollupOptions: {
      output: {
        manualChunks: {
          "telegram-ui": ["@telegram-apps/telegram-ui"],
          "react-vendor": ["react", "react-dom"],
        },
      },
    },
  },
});
```

### Pages config

In Cloudflare dashboard → Pages → Create project → Connect to Git:
- Build command: `pnpm install --frozen-lockfile && pnpm --filter miniapp build`
- Build output directory: `apps/miniapp/dist`
- Root directory: leave empty (or set to repo root).
- Production branch: `main`.

### Custom domain

Add a CNAME in your DNS pointing to the Pages domain. SSL is automatic.
Set the Mini App URL in BotFather to the custom domain.

### Caveats

- **Pages has unlimited bandwidth** on the free tier — best free-tier
  option for SPAs.
- **No commercial-use restriction** (unlike Vercel Hobby).
- **Pages Functions** can run server-side code on the same domain — use
  this if your API needs to be on the same origin as the Mini App.

---

## 4. Database — Neon Postgres

```ts
// packages/db/index.ts
import { neon } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";
import * as schema from "./schema";

export function createDb(databaseUrl: string) {
  const sql = neon(databaseUrl);
  return drizzle(sql, { schema });
}
```

In your Worker:

```ts
const db = createDb(c.env.DATABASE_URL);
const user = await db.query.users.findFirst({ where: eq(users.id, BigInt(userId)) });
```

### Why Neon

- HTTP driver works on Cloudflare Workers (no TCP).
- Branching for previews (each PR gets a DB branch).
- Free tier: 0.5 GB storage, suspends after 5 min idle (auto-resumes on
  query).

### Drizzle migrations

```bash
pnpm drizzle-kit generate    # create migration
pnpm drizzle-kit migrate     # apply to DB
```

### Alternatives

- **Supabase** if you need Auth + Storage in one platform.
- **Turso (libSQL)** for SQLite-at-edge; even cheaper than Neon.
- **Cloudflare D1** for tight Workers integration but currently
  alpha-quality at scale.

---

## 5. Sessions — adapter choice

Per `references/grammy-cookbook.md` § 6:

| Use case | Adapter |
|----------|---------|
| Cloudflare Workers | `@grammyjs/storage-cloudflare` (KV or D1) |
| Need TTL + atomics | `@grammyjs/storage-redis` + Upstash |
| Already using Postgres | `@grammyjs/storage-postgres` or storage-supabase |

```ts
// Cloudflare KV
import { KvAdapter } from "@grammyjs/storage-cloudflare";

bot.use(session({
  initial: () => ({}),
  storage: new KvAdapter<SessionData>(env.SESSIONS),
  getSessionKey: (ctx) => ctx.from?.id.toString(),
}));
```

---

## 6. Long-running tasks — Cloudflare Queues

Webhooks must respond within 60s; Cloudflare Workers cap at 30s CPU
(extendable). For long tasks (AI generation, image processing,
transcoding):

```ts
// Producer (in webhook handler)
await c.env.LONG_TASKS.send({ user_id, task: "generate_image", prompt });
return c.json({ ok: true });

// Consumer (separate Worker)
export default {
  async queue(batch: MessageBatch<TaskPayload>, env: Env) {
    for (const msg of batch.messages) {
      try {
        await processTask(msg.body);
        msg.ack();
      } catch (e) {
        msg.retry();
      }
    }
  },
};
```

Alternative: **BullMQ + Upstash Redis** (works on any platform).

---

## 7. Monitoring

### Sentry (recommended)

```ts
// Bot side
import * as Sentry from "@sentry/cloudflare";

Sentry.init({
  dsn: c.env.SENTRY_DSN_BOT,
  tracesSampleRate: 0.1,
  environment: c.env.NODE_ENV,
});

bot.catch(({ error, ctx }) => {
  Sentry.captureException(error, { user: { id: ctx.from?.id }, extra: { update: ctx.update } });
});
```

```ts
// Mini App side
import * as Sentry from "@sentry/react";
import { retrieveLaunchParams } from "@telegram-apps/sdk-react";

Sentry.init({
  dsn: import.meta.env.VITE_SENTRY_DSN,
  release: import.meta.env.VITE_GIT_SHA,
  tracesSampleRate: 0.1,
  beforeSend: (event) => {
    // Strip initData from any captured request
    if (event.request?.headers) {
      delete event.request.headers["Authorization"];
    }
    return event;
  },
});

const lp = retrieveLaunchParams();
Sentry.setUser({ id: String(lp.tgWebAppData?.user.id) });
```

Upload sourcemaps in CI (`@sentry/cli`).

### Logs

- **Cloudflare**: built-in (Logs view) or `wrangler tail`. Cheap; ship to
  Axiom/BetterStack via Logpush for retention.
- **Axiom**: free 500 GB/month ingest, structured queries. Recommended.
- **Better Stack**: logs + uptime + alerts in one.

### Uptime

Synthetic webhook check: every 5 min, send a `/healthz` request to your
Worker; alert if 5xx > 1% over 5 min.

---

## 8. CI/CD — GitHub Actions

```yaml
# .github/workflows/deploy.yml
name: Deploy
on:
  push:
    branches: [main]
jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: pnpm/action-setup@v4
        with: { version: 9 }
      - uses: actions/setup-node@v4
        with: { node-version: 20, cache: pnpm }
      - run: pnpm install --frozen-lockfile
      - run: pnpm turbo lint typecheck test build

  deploy-bot:
    needs: test
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: pnpm/action-setup@v4
        with: { version: 9 }
      - uses: actions/setup-node@v4
        with: { node-version: 20, cache: pnpm }
      - run: pnpm install --frozen-lockfile
      - name: Deploy bot to Cloudflare Workers
        env:
          CLOUDFLARE_API_TOKEN: ${{ secrets.CLOUDFLARE_API_TOKEN }}
          CLOUDFLARE_ACCOUNT_ID: ${{ secrets.CLOUDFLARE_ACCOUNT_ID }}
        run: |
          pnpm --filter bot deploy
      - name: Set webhook
        env:
          BOT_TOKEN: ${{ secrets.BOT_TOKEN }}
          WEBHOOK_URL: ${{ secrets.WEBHOOK_URL }}
          WEBHOOK_SECRET: ${{ secrets.WEBHOOK_SECRET }}
        run: pnpm tsx scripts/set-webhook.ts

  deploy-miniapp:
    needs: test
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: pnpm/action-setup@v4
        with: { version: 9 }
      - uses: actions/setup-node@v4
        with: { node-version: 20, cache: pnpm }
      - run: pnpm install --frozen-lockfile
      - run: pnpm --filter miniapp build
      - name: Deploy Mini App to Cloudflare Pages
        uses: cloudflare/pages-action@v1
        with:
          apiToken: ${{ secrets.CLOUDFLARE_API_TOKEN }}
          accountId: ${{ secrets.CLOUDFLARE_ACCOUNT_ID }}
          projectName: acme-miniapp
          directory: apps/miniapp/dist
```

### Required GitHub Secrets

| Secret | What it is |
|--------|-----------|
| `CLOUDFLARE_API_TOKEN` | API token with Worker + Pages permissions |
| `CLOUDFLARE_ACCOUNT_ID` | Your Cloudflare account ID |
| `BOT_TOKEN` | Bot token from BotFather |
| `WEBHOOK_URL` | Public Worker URL (e.g. `https://acme-bot.workers.dev`) |
| `WEBHOOK_SECRET` | Random 32-char secret |
| `DATABASE_URL` | Neon connection string |
| `SESSION_SECRET` | JWT signing secret |
| `SENTRY_AUTH_TOKEN` | For sourcemap upload |

---

## 9. Local development (Tailscale Funnel)

Per global preferences, **Tailscale Funnel** is the preferred method for exposing local bots and Mini Apps for testing. It provides a stable, HTTPS-enabled domain without configuring third-party tunnels (like ngrok or cloudflared).

### Step 1: Start the local services

```bash
# Terminal 1: Run the bot in long-polling mode (easiest for dev)
BOT_TOKEN=$DEV_TOKEN pnpm --filter bot dev:poll

# Terminal 2: Run the Mini App (Vite)
pnpm --filter miniapp dev
```

### Step 2: Expose via Tailscale Funnel

Expose the Mini App (usually port 5173) to your fixed Tailnet domain:

```bash
# Expose the Mini App
tailscale funnel 5173
```

Your Mini App is now available at:
`https://arm-vnic.tail1d02cb.ts.net`

### Step 3: Configure BotFather

1. Open **@BotFather**.
2. Select your bot → **Bot Settings** → **Menu Button** / **Configure Mini App**.
3. Set the URL to your Tailnet address: `https://arm-vnic.tail1d02cb.ts.net`.

### Why Tailscale Funnel?
- **Fixed Domain**: Your URL doesn't change every time you restart the tunnel.
- **Native HTTPS**: Telegram requires HTTPS for all Mini App URLs.
- **Security**: Access is routed through your private Tailnet.

---

## 10. Alternatives — when not Cloudflare

| Need | Use |
|------|-----|
| Always-on container, large workloads | **Fly.io Machines** + Postgres on Fly |
| Heavy AI inference next to bot | **Render** or **Railway** |
| Already deep in Vercel | Vercel Edge Functions for bot, Vercel for app (caveat: Hobby plan disallows commercial use) |
| Self-hosted, full control | VPS (Hetzner, OVH) + Caddy + Postgres + Redis |

For Fly.io:

```toml
# fly.toml
app = "acme-bot"
[build]
  builder = "paketobuildpacks/builder:base"
[env]
  PORT = "3000"
[http_service]
  internal_port = 3000
  force_https = true
  auto_stop_machines = false
[[vm]]
  cpu_kind = "shared"
  cpus = 1
  memory_mb = 256
```

Long-polling bot on Fly with `@grammyjs/runner` is rock solid for traffic
that doesn't fit serverless constraints.

---

## 11. Where to look when stuck

- Cloudflare Workers grammY guide: https://grammy.dev/hosting/cloudflare-workers
- Cloudflare Pages docs: https://developers.cloudflare.com/pages
- Neon docs: https://neon.tech/docs
- Drizzle ORM: https://orm.drizzle.team
- Hono: https://hono.dev
- Sentry Cloudflare: https://docs.sentry.io/platforms/javascript/guides/cloudflare/
