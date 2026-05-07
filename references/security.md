# references/security.md — Hardening Checklist & 20 Pitfalls

The complete security surface for a Telegram bot + Mini App. **Treat
every item here as mandatory** for production deployments.

---

## 1. Secret management

### Bot token

- Treated as the **only** authority for the bot. Whoever has it controls
  it.
- **Never** in the frontend bundle, git, or any browser-readable env var.
- Store in:
  - Cloudflare: `wrangler secret put BOT_TOKEN`.
  - Vercel: project secrets.
  - Fly: `fly secrets set BOT_TOKEN=...`.
- If leaked: **immediately revoke via BotFather** (`/revoke`) and
  re-deploy with the new token. Rotate `WEBHOOK_SECRET` at the same time.
- Maintain a **separate dev token** for the test environment. Never use
  the production token in development.

### Webhook secret

- Random ≥32 chars, characters from `[A-Za-z0-9_-]`, distinct from `BOT_TOKEN`.
- Generate: `openssl rand -hex 32` or `crypto.randomBytes(32).toString("hex")`.
- Pass to `setWebhook({ secret_token })` AND verify on every incoming
  webhook request via `X-Telegram-Bot-Api-Secret-Token` header.
- grammY's `webhookCallback(bot, framework, { secretToken })` verifies
  in constant time.

### Session secret (JWT signing)

- Distinct from BOT_TOKEN and WEBHOOK_SECRET.
- ≥32 random bytes.
- Rotate on suspected compromise — invalidates all active sessions, but
  that's the point.

### Database credentials

- Use connection strings from secret store, never inline.
- Use **role-restricted** users (read-only for analytics queries; write
  for the bot's main role; admin only for migrations).

---

## 2. Webhook security

```ts
// MANDATORY: verify secret_token in constant time
import { Hono } from "hono";
import { timingSafeEqual } from "node:crypto";  // or Web Crypto in Workers

app.post("/webhook/:path", async (c) => {
  const provided = c.req.header("X-Telegram-Bot-Api-Secret-Token") ?? "";
  const expected = c.env.WEBHOOK_SECRET;
  // grammY does this internally if you pass secretToken
  if (provided.length !== expected.length ||
      !timingSafeEqual(Buffer.from(provided), Buffer.from(expected))) {
    return c.text("forbidden", 403);
  }
  return webhookCallback(bot, "hono", { secretToken: expected })(c);
});
```

**Additionally:**
- Use a random path component: `/webhook/<random-32-chars>`. Even with a
  leak, attackers must guess the path AND the secret.
- Don't leak `WEBHOOK_SECRET` via error messages (return generic 401/403).
- Log every failed verification with IP and User-Agent. Block IPs after
  N failures.

---

## 3. initData validation rules

See `init-data.md` for the full algorithms. Mandatory rules:

1. **Validate server-side on every privileged request.** Never trust
   `initDataUnsafe`.
2. **Constant-time compare** — never plain `==`.
3. **Freshness windows by tier**: 5 min for payments/profile, 1 hour
   general, 24 hours absolute max.
4. **Send raw `initData` string** as `Authorization: tma <raw>`. Never
   decode it.
5. **Issue server sessions** after first validation; don't re-validate on
   every call.
6. **For multi-tenant validators without bot tokens**, use Ed25519
   third-party path. Never share bot tokens.

---

## 4. CORS & API protection

### CORS

The Mini App and API often share a domain (Cloudflare Pages Functions,
Vercel, Fly), in which case CORS is moot. If they don't:

```ts
import { cors } from "hono/cors";

app.use("/api/*", cors({
  origin: [c.env.MINIAPP_URL],   // exact origin, never "*"
  allowMethods: ["GET", "POST", "PATCH", "DELETE"],
  allowHeaders: ["Content-Type", "Authorization"],
  credentials: false,            // no cookies, JWT-only auth
  maxAge: 600,
}));
```

**Rules:**
- Exact origin allowlist. **Never** `*`.
- `Authorization` must be in `allowHeaders` (your `tma` token / JWT goes there).
- No cookies (we use JWT in `Authorization`); set `credentials: false`.

### CSRF

Because we don't use cookies, CSRF is moot. If you use cookies for any
reason, double-submit a CSRF token on state-changing endpoints.

---

## 5. Rate limiting (multi-layer)

```
[Telegram]  →  [Webhook]      ← layer 1: WAF / IP rate limit (Cloudflare auto)
            ↘  [Bot updates]  ← layer 2: @grammyjs/ratelimiter (per-user)
                                  layer 3: per-action throttle in handlers

[Mini App]  →  [API endpoints] ← layer 4: per-user / per-IP token bucket
                                  (Hono middleware or Durable Object)
```

### Per-user incoming on the bot side

```ts
import { limit } from "@grammyjs/ratelimiter";

bot.use(limit({
  timeFrame: 2000,
  limit: 3,
  storageClient: redis,                      // for multi-instance
  keyGenerator: (ctx) => ctx.from?.id.toString() ?? "anon",
  onLimitExceeded: async (ctx) => {
    await ctx.reply("Too fast — please slow down.");
  },
}));
```

### Per-action throttle in payment / mutating handlers

```ts
const recent = new Map<string, number>();
const PAY_COOLDOWN_MS = 5_000;

bot.command("pay", async (ctx) => {
  const key = `pay:${ctx.from!.id}`;
  const now = Date.now();
  const last = recent.get(key) ?? 0;
  if (now - last < PAY_COOLDOWN_MS) return ctx.reply("Wait a few seconds.");
  recent.set(key, now);
  // …
});
```

For multi-instance, use Redis with `INCR` + `EXPIRE`.

### Mini App API

Hono middleware with Upstash Redis:

```ts
import { Redis } from "@upstash/redis";

export function rateLimit(opts: { window: number; max: number }) {
  const redis = Redis.fromEnv();
  return async (c, next) => {
    const userId = c.get("tgUser")?.id ?? c.req.header("CF-Connecting-IP") ?? "anon";
    const key = `rl:${c.req.path}:${userId}`;
    const count = await redis.incr(key);
    if (count === 1) await redis.expire(key, opts.window);
    if (count > opts.max) return c.json({ error: "rate_limited" }, 429);
    await next();
  };
}

app.use("/api/checkout", rateLimit({ window: 60, max: 5 }));
```

---

## 6. Input sanitisation

### Bot side

- **MarkdownV2 / HTML**: never concatenate user input into formatted strings.
  Use `@grammyjs/parse-mode`'s `fmt` template.
- **Callback data**: max 64 bytes. Don't put user input in it. Use
  `@grammyjs/menu` to keep state server-side.
- **File uploads from users**: validate MIME type and size before
  downloading. Cap downloads (e.g., ≤20 MB) to avoid memory blowup.
- **User-provided URLs**: don't follow them server-side without validating
  the protocol (`https:` only) and domain (deny private IP ranges to
  avoid SSRF).

### Mini App API side

- **Validate every body** with Zod (or similar). Reject extras.

```ts
import { z } from "zod";

const CheckoutSchema = z.object({
  sku: z.string().min(1).max(64).regex(/^[a-z0-9_-]+$/),
});

app.post("/api/checkout", telegramAuth({ expiresIn: 300 }), async (c) => {
  const body = CheckoutSchema.safeParse(await c.req.json());
  if (!body.success) return c.json({ error: "bad_input" }, 400);
  // …
});
```

- **Sanitize before storing/displaying** — even though the Mini App is
  Telegram-themed, an XSS in `description` you echo back into the DOM is
  still real.
- **Cap field lengths** at storage time, not display time.

---

## 7. Multi-tenant isolation

If you generate bots for multiple users:

1. **Tokens**: store per-tenant in a secret store keyed by `tenant_id`.
   Never share or rotate one tenant's token without that tenant's
   awareness.
2. **Database**: row-level security with `tenant_id` foreign key, and a
   `WHERE tenant_id = current_setting('app.tenant_id')` policy. Or
   per-tenant schemas.
3. **Webhook URLs**: `/webhook/<tenant_id>/<random>`; route updates to the
   correct bot instance based on `tenant_id`.
4. **Sentry / monitoring**: separate DSNs (or tag every event with
   `tenant_id`).
5. **Rate limits**: scoped per tenant — one tenant's spam doesn't limit
   another's traffic.
6. **Resource limits**: per-tenant CPU/memory caps (Cloudflare Workers
   for Platforms, or per-app on Fly).

---

## 8. Privacy & compliance

### Apple guideline 5.1.1(i)

For Mini Apps that handle user data, the bot **must** respond to a
`/privacy` command with a privacy policy URL. Apple suspends Telegram
clients (and your bot's listing) if missing. Always:

```ts
bot.command("privacy", (ctx) => ctx.reply("Read our privacy policy at https://yoursite.com/privacy"));
```

And register it in `setMyCommands`:

```ts
await bot.api.setMyCommands([
  { command: "start", description: "Start the bot" },
  { command: "help", description: "Show help" },
  { command: "privacy", description: "Privacy policy" },
]);
```

### GDPR / data minimization

- Store the **minimum** user data needed: usually just `telegram_id`,
  `language_code`, and any first/last name you display.
- Never store `phone_number` unless the user explicitly granted it via
  `requestContact`.
- Never store conversation logs longer than necessary; if the bot is an
  AI assistant, give users a `/forgetme` command.
- Honour deletion requests within 30 days.

### Logging hygiene

- Redact `Authorization`, `X-Telegram-Bot-Api-Secret-Token`, and the
  `initData` body from all logs.
- Don't log full payment objects (contains user names).
- Mask user IDs in INFO-level logs (e.g., last 4 digits).

---

## 9. Bot anti-spam patterns

```ts
import { ignoreOld } from "grammy-middlewares";

// Drop updates older than 5 min — useful after webhook downtime
bot.use(ignoreOld(300));

// Auto-block users who flood
const offenseCounter = new Map<number, number>();
bot.use(async (ctx, next) => {
  const uid = ctx.from?.id;
  if (!uid) return next();

  // Increment offense count if rate-limited
  const offenses = offenseCounter.get(uid) ?? 0;
  if (offenses > 10) return; // silently drop further updates from this user

  await next();
});
```

For chats (groups), use admin-only commands and `getChatMember` to gate
moderation actions:

```ts
async function isAdmin(ctx: MyContext, next: NextFunction) {
  if (!ctx.chat || !ctx.from) return;
  const member = await ctx.api.getChatMember(ctx.chat.id, ctx.from.id);
  if (member.status === "creator" || member.status === "administrator") {
    return next();
  }
}
```

---

## 10. The 20 Pitfalls List

Verify none of these apply to your code before shipping:

1. **Forgetting `answerPreCheckoutQuery` within 10 seconds** — payment silently fails.
2. **Forgetting `secret_token` on the webhook** — anyone with the URL forges updates.
3. **Validating `initData` but not `auth_date`** — stolen `initData` replays forever.
4. **Using `initDataUnsafe.user.id` for server auth** — it's unsigned client data.
5. **Calling Mini App methods without `.isAvailable()` / `isVersionAtLeast`** — silent no-op on old clients.
6. **Hardcoded hex colours** instead of `var(--tg-theme-*)` — broken in dark mode.
7. **`viewport.mount()` without try/catch + timeout** — known to hang on macOS Telegram Desktop.
8. **`bot.start()` AND `setWebhook` running together** → 409 conflict.
9. **Registering callback handlers inside command handlers** — leaks.
10. **Using `node-telegram-bot-api` for new code** — deprecated.
11. **Bot tokens in `.env` files committed to git** — git history forever leaks them.
12. **Ignoring Android `LOW` perf class** — janky animations cause uninstalls.
13. **Forgetting `/privacy` command** — Apple guideline 5.1.1(i) suspends.
14. **Sending raw user input as MarkdownV2** — injection. Use `fmt` template.
15. **Mini App initial bundle > 650 KB** — Mini App Store rejects.
16. **Next.js with SSR for Mini App** — `window.Telegram` is undefined on server.
17. **Not setting `BOT_INFO` env in serverless** — extra `getMe` per cold start.
18. **Cloudflare Workers: `setMyCommands` after `handleUpdate`** — update never processed.
19. **Sessions without `sequentialize(ctx => ctx.chat?.id?.toString())`** — race conditions.
20. **Not setting `allowed_updates` on `setWebhook`** — noisy updates waste CPU/quota.

---

## 11. Pre-deployment audit (run through this list)

### Bot
- [ ] grammY 1.42+ matches Bot API 9.6.
- [ ] `auto-retry`, `transformer-throttler`, `ratelimiter` composed in correct order.
- [ ] `bot.catch` reports to Sentry.
- [ ] `BOT_TOKEN`, `WEBHOOK_SECRET`, `SESSION_SECRET` in platform secrets.
- [ ] Webhook secret verified in constant time.
- [ ] `setMyCommands` called on cold start.
- [ ] `allowed_updates` set on `setWebhook`.
- [ ] `pre_checkout_query` answered within 10s.
- [ ] `successful_payment` idempotent on `telegram_payment_charge_id`.
- [ ] `/privacy` command implemented and registered.
- [ ] Inactive-user (403) tracking removes them from broadcast lists.
- [ ] Per-tenant logging tags if multi-tenant.

### Mini App
- [ ] `telegram-web-app.js?62` is the FIRST `<script>` in `<head>`.
- [ ] `miniApp.ready()` called only after first interactive paint.
- [ ] `Authorization: tma <raw>` on every privileged request, validated server-side.
- [ ] All theme colours via `var(--tg-theme-*)` — zero hardcoded hex.
- [ ] Bottom-pinned UI uses `viewport.stableHeight` + `env(safe-area-inset-bottom)`.
- [ ] `viewport.mount()` wrapped in try/catch with timeout.
- [ ] Every Mini App method gated with `.isAvailable()`.
- [ ] `mainButton` / `backButton` driven from React state with proper cleanup.
- [ ] `hapticFeedback` on meaningful events only (not every render/scroll).
- [ ] Bundle ≤ 200 KB gzipped initial.
- [ ] Reduced-motion class applied for `LOW` perf class.
- [ ] Eruda gated by URL flag (`?eruda` etc.).
- [ ] All loading / no-context / auth-error / error / empty / ready states.
- [ ] Sentry browser SDK + sourcemaps configured.

### Infrastructure
- [ ] Mini App URL set in BotFather (Configure Mini App → URL).
- [ ] Splash screen icon + colours configured in BotFather.
- [ ] HTTPS, stable URL, no redirect chains.
- [ ] CORS allowlist limited to Mini App origin.
- [ ] `Authorization` and `X-Telegram-Bot-Api-Secret-Token` redacted from logs.
- [ ] DB credentials in secret store.
- [ ] Backups enabled (daily, ≥7-day retention).
- [ ] Monitoring/alerting on webhook 5xx rate, payment failures, auth failures.
- [ ] Test environment (separate token, separate DB) deployed for QA.

---

## 12. Where to look when stuck

- Telegram security & privacy: https://core.telegram.org/bots/security
- grammY security: https://grammy.dev/advanced/security
- OWASP API Top 10: https://owasp.org/API-Security/
