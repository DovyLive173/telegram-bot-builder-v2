---
name: telegram-bot-builder
description: >
  Use this skill whenever the user wants to build, generate, scaffold, design,
  audit, deploy, or extend a Telegram bot, Telegram Mini App, TMA, t.me bot,
  or anything involving the Telegram Bot API, BotFather, @BotFather, WebApp,
  Web App, Telegram WebApp, telegram-web-app.js, telegram payments, Telegram
  Stars, XTR currency, initData, grammY, Telegraf, or chat bot for Telegram —
  even if the user does not say the word "skill". Triggers on phrases like
  "make me a Telegram bot", "build a TMA", "Telegram mini-app", "bot with
  payments", "/start command", "BotFather setup", and similar. Covers Node.js
  / TypeScript only (grammY + Vite + React + @telegram-apps/sdk-react),
  verified against Bot API 9.6 (April 2026).
last_verified: 2026-04
canonical_sources:
  - https://core.telegram.org/bots/webapps
  - https://core.telegram.org/bots/api-changelog
  - https://grammy.dev
  - https://docs.telegram-mini-apps.com
companion_files:
  - references/bot-api.md             # Bot API surface (current = 9.6)
  - references/mini-app-api.md        # WebApp surface, version-gated
  - references/init-data.md           # HMAC + Ed25519 validation, both paths
  - references/stars-payments.md      # Telegram Stars: invoice→fulfilment→refund
  - references/grammy-cookbook.md     # middleware order, plugins, sessions, errors
  - references/security.md            # full hardening checklist
  - references/botfather-flow.md      # the manual one-time setup script
  - references/deployment.md          # Cloudflare Workers + Pages + Neon
  - templates/                        # monorepo, bot, miniapp, db skeletons
  - recipes/                          # ecommerce, paywall, referral, mini-game, …
  - scripts/                          # set-webhook, validate-init-data tests, etc.
---

# Telegram Bot Builder Skill

Build production-grade Telegram **bots + Mini Apps** in **Node.js /
TypeScript** that feel native, scale, and ship. This skill encodes the
single recommended stack as of April 2026 and the decisions an autonomous
coding agent must make.

This file is the **decision core** (≤500 lines). Everything heavy lives in
`references/`, `templates/`, and `recipes/`. Read those on demand.

---

## 0. Read this section before doing anything

When picking up a task, work through this checklist **in order**:

1. **Classify the request** (§1). Pick a recipe from `recipes/` if it matches.
2. **Decide on launch surface** (§2). 7 launch methods exist. Most apps
   want a Main Mini App + a Direct Link.
3. **Verify the user has done the BotFather one-time setup**
   (`references/botfather-flow.md`). If not, output that script and stop —
   the user must do this manually. **There is no BotFather automation API.**
4. **Stand up the monorepo** from `templates/monorepo/` (§5).
5. **Wire the bot** with the mandatory middleware stack (§3).
6. **Wire the Mini App** with the mandatory boot sequence (§4).
7. **Validate `initData` server-side** on every privileged request (§6).
8. **Apply the security checklist** (`references/security.md`).
9. **Deploy** per `references/deployment.md` (default: Cloudflare Workers +
   Pages + Neon).
10. **Run the pre-flight checklist** (§14).

Do **not** invent stacks. Do **not** use Telegraf or `node-telegram-bot-api`
for new code. Do **not** use Next.js SSR for Mini Apps. Do **not** skip
`secret_token` or `auth_date` freshness. Do **not** invent
`MainButton`/`BottomButton` API names — gate every method with
`isVersionAtLeast` or `.isAvailable()`.

---

## 1. Recipes — Match the request, then jump to the file

| User asks for… | Use recipe |
|----------------|-----------|
| Online store, catalog, checkout, "sell digital goods" | `recipes/ecommerce.md` |
| Subscription, paywall, premium, gated content | `recipes/paywall.md` |
| Referral, affiliate, "share to earn" | `recipes/referral.md` |
| Clicker, P2E, leaderboard, mini-game | `recipes/mini-game.md` |
| Admin dashboard, control panel, SaaS UI | `recipes/saas-dashboard.md` |
| Group moderation, anti-spam, admin bot | `recipes/community-mod.md` |
| AI chatbot with persistent history | `recipes/ai-chatbot.md` |
| Booking, scheduling, appointments | `recipes/booking.md` |
| Quiz, survey, poll | `recipes/quiz.md` |
| None of the above | Compose from §3 + §4 + relevant references |

Each recipe is self-contained: when to use, architecture, code, pitfalls,
variants. Read it end-to-end before coding.

---

## 2. The 7 Launch Methods — Pick deliberately

Telegram exposes **exactly 7 ways** to launch a Mini App. The choice
determines what auth you get and how you communicate with the bot.

| # | Method | Where it appears | initData | sendData | answerWebAppQuery |
|---|--------|------------------|:--:|:--:|:--:|
| 1 | **Main Mini App** | Profile button + `t.me/<bot>?startapp=...` | ✅ | ❌ | ✅ |
| 2 | **Keyboard button** | `KeyboardButton{web_app}` reply keyboard | ❌ | ✅ | ❌ |
| 3 | **Inline button** | `InlineKeyboardButton{web_app}` | ✅ | ❌ | ✅ |
| 4 | **Bot menu button** | Chat hamburger menu | ✅ | ❌ | ✅ |
| 5 | **Inline mode** | `@bot query` + Switch to Mini App | ✅ | ❌ | ✅ |
| 6 | **Direct link** | `t.me/<bot>/<app>?startapp=...&mode=compact` | ✅ | ❌ | ✅ |
| 7 | **Attachment menu** | Paperclip menu (advertiser approval) | ✅ | ❌ | ✅ |

**Decision rules:**
- **Default** for full-featured apps: Main Mini App (#1) + direct link (#6).
  Configure both in BotFather; they share the same URL.
- **Self-contained widget** (date picker, randomizer): Keyboard button (#2).
  Only this method gets `sendData`. No backend required.
- **Per-message app** (catalog button under a product card): Inline (#3).
- Avoid Inline mode (#5) and Attachment menu (#7) unless the use case
  specifically demands them.

`Main Mini App` and `Direct Link` open at full height by default since Bot
API 7.6. Append `&mode=compact` for half-height. Both expose `start_param`
from `?startapp=<value>` (used for deep links and referral codes), and
`chat_type` / `chat_instance` for shared sessions.

Full reference: `references/mini-app-api.md` § "Launch methods".

---

## 3. The Bot — grammY, the canonical 2026 choice

**Use grammY.** It is the only TS-first framework that tracks Bot API
within days and has a complete plugin ecosystem and narrative docs.
**Telegraf is legacy. `node-telegram-bot-api` is deprecated.** Do not use
either for new code.

### Required `package.json` for the bot side

```json
{
  "dependencies": {
    "grammy": "^1.42.0",
    "@grammyjs/conversations": "^2.0.0",
    "@grammyjs/auto-retry": "^2.0.0",
    "@grammyjs/transformer-throttler": "^1.2.0",
    "@grammyjs/ratelimiter": "^1.2.0",
    "@grammyjs/parse-mode": "^1.10.0",
    "@grammyjs/i18n": "^1.1.0",
    "@grammyjs/menu": "^1.3.0",
    "@grammyjs/hydrate": "^1.4.0",
    "@telegram-apps/init-data-node": "^2.0.0",
    "hono": "^4.0.0"
  }
}
```

For long-polling bots (VPS, Fly.io Machines), also: `@grammyjs/runner`.
For sessions: pick one storage adapter from `@grammyjs/storage-cloudflare`,
`@grammyjs/storage-redis`, `@grammyjs/storage-postgres`, or
`@grammyjs/storage-supabase`.

### Mandatory middleware stack (this exact order)

```ts
import { Bot, session } from "grammy";
import { autoRetry } from "@grammyjs/auto-retry";
import { apiThrottler } from "@grammyjs/transformer-throttler";
import { limit } from "@grammyjs/ratelimiter";
import { conversations } from "@grammyjs/conversations";
import { hydrateReply } from "@grammyjs/parse-mode";
import { I18n } from "@grammyjs/i18n";

const bot = new Bot<MyContext>(BOT_TOKEN, { botInfo: BOT_INFO });

bot.api.config.use(autoRetry());        // retry on retry_after & 5xx
bot.api.config.use(apiThrottler());     // outbound rate limit
bot.use(limit({ timeFrame: 2000, limit: 3 }));  // inbound spam control
bot.use(session({ initial: () => ({}), storage: STORAGE }));
bot.use(conversations());
bot.use(hydrateReply);                  // ctx.replyFmt, fmt template tag
bot.use(i18n.middleware());

bot.catch((err) => {
  // log to Sentry, never re-throw
});
```

Full plugin guide: `references/grammy-cookbook.md`.

### Webhook vs long polling

- **Webhook** (default for this skill) → serverless (Cloudflare Workers,
  Vercel, Fly Machines). Always set `secret_token` and verify it.
- **Long polling** → only when you need `@grammyjs/runner` for >100 updates/s
  on a single VPS.

### Webhook entry point (Cloudflare Worker + Hono)

```ts
import { Hono } from "hono";
import { webhookCallback } from "grammy";

const app = new Hono<{ Bindings: Env }>();

app.post("/webhook/:secret", async (c) => {
  if (c.req.param("secret") !== c.env.WEBHOOK_SECRET) {
    return c.text("unauthorized", 401);
  }
  return webhookCallback(bot, "hono", { secretToken: c.env.WEBHOOK_SECRET })(c);
});

// Mini App API
app.use("/api/*", telegramAuth(c.env.BOT_TOKEN));
app.get("/api/me", (c) => c.json({ user: c.get("tgUser") }));

export default app;
```

Full deployment reference: `references/deployment.md`.

---

## 4. The Mini App — Vite + React + @telegram-apps/sdk-react

**The canonical 2026 stack:**

| Layer | Choice | Why |
|-------|--------|----|
| Bundler | Vite 5+ | Fastest TMA dev loop, official template uses it |
| UI | React 18 + TypeScript | Largest ecosystem |
| SDK | `@telegram-apps/sdk-react` v3 | Reactive signals, `.isAvailable()` checks, `mockTelegramEnv` for dev |
| Components | `@telegram-apps/telegram-ui` | Native iOS/Android look, `<AppRoot>` auto-themes |
| Styling | Tailwind 4 + theme-mapped CSS variables | `var(--tg-theme-*)` always |
| State | Zustand | Smallest viable for TMA |
| Routing | TanStack Router or React Router 6 | Parse `start_param` for deep links |
| Mobile devtools | Eruda (gated by `?eruda=1`) | Works inside Telegram WebView |

**Do NOT use Next.js with SSR.** `window.Telegram.WebApp` is undefined on
the server, hydration mismatches break the app. CSR-only React + Vite is
the right answer.

### Required `package.json` for the Mini App

```json
{
  "dependencies": {
    "react": "^18.3.0",
    "react-dom": "^18.3.0",
    "@telegram-apps/sdk-react": "^3.3.0",
    "@telegram-apps/telegram-ui": "^2.1.0",
    "zustand": "^4.5.0",
    "@tanstack/react-router": "^1.0.0"
  },
  "devDependencies": {
    "vite": "^5.0.0",
    "@vitejs/plugin-react": "^4.3.0",
    "vite-plugin-mkcert": "^1.17.0",
    "tailwindcss": "^4.0.0",
    "typescript": "^5.4.0",
    "eruda": "^3.4.0"
  }
}
```

### Mandatory boot sequence

```html
<!-- index.html: telegram-web-app.js MUST be the first <script> in <head> -->
<script src="https://telegram.org/js/telegram-web-app.js?62"></script>
```

```tsx
// src/main.tsx
import { init, miniApp, viewport, themeParams } from "@telegram-apps/sdk-react";
import { AppRoot } from "@telegram-apps/telegram-ui";
import "@telegram-apps/telegram-ui/dist/styles.css";

await init();                                   // initialize SDK
miniApp.mount();                                // bind to Telegram chrome
themeParams.mount();                            // hook up theme
themeParams.bindCssVars();                      // creates --tg-theme-* CSS vars
miniApp.bindCssVars();                          // creates --tg-bg-color etc.

try { await viewport.mount(); viewport.bindCssVars(); }
catch { /* silently degrade — known macOS bug, see SDK issue #694 */ }

miniApp.ready();                                // tell Telegram we're loaded
viewport.expand();                              // request full height

ReactDOM.createRoot(document.getElementById("root")!).render(
  <AppRoot>
    <RouterProvider router={router} />
  </AppRoot>
);
```

Full Mini App reference: `references/mini-app-api.md`.

### Native UI — use the real APIs, not custom HTML

| Need | Use |
|------|-----|
| Primary action at bottom | `mainButton.setParams({ isVisible: true, text, isEnabled })` (was MainButton; renamed BottomButton in 7.10) |
| Secondary action | `secondaryButton` (Bot API 7.10+, gate it) |
| Back nav | `backButton.show()` + `backButton.onClick()` |
| Confirm/alert | `popup.open()` — never roll your own modal |
| Tactile feedback | `hapticFeedback.notificationOccurred("success")` on meaningful events only |
| Cross-device prefs | `cloudStorage` (6.9+) |
| Local cache | `deviceStorage` (9.0+) |
| Tokens, secrets | `secureStorage` (9.0+) — never `localStorage` |

Every non-6.0 method requires `.isAvailable()` checks; the SDK exposes them.

---

## 5. Monorepo — pnpm + Turborepo

```
my-bot/
├─ apps/
│  ├─ bot/              # Cloudflare Worker, Hono, grammY
│  └─ miniapp/          # Vite + React + TS
├─ packages/
│  ├─ shared/           # Zod schemas, types shared by both
│  └─ db/               # Drizzle ORM + migrations
├─ scripts/             # set-webhook, deploy, etc.
├─ pnpm-workspace.yaml
├─ turbo.json
├─ .env.example
└─ .github/workflows/deploy.yml
```

Use the ready-made template:

```bash
cp -r templates/monorepo my-bot && cd my-bot
pnpm install
```

Full template inventory: `templates/README.md`.

---

## 6. initData Validation — Mandatory on Every Privileged Request

**The bot token must never reach the browser. The user must never be
trusted client-side. `initDataUnsafe` is for display only.**

Use `@telegram-apps/init-data-node` v2 — it covers HMAC and Ed25519:

```ts
import { validate, parse } from "@telegram-apps/init-data-node";

export function telegramAuth(botToken: string) {
  return async (c: Context, next: Next) => {
    const auth = c.req.header("Authorization");
    if (!auth?.startsWith("tma ")) return c.text("missing_init_data", 401);
    const initData = auth.slice(4);
    try {
      validate(initData, botToken, { expiresIn: 3600 });  // 1h general; 300 for payments
      const parsed = parse(initData);
      c.set("tgUser", parsed.user);
      c.set("tgInit", parsed);
      await next();
    } catch (e) {
      return c.text(String(e), 401);
    }
  };
}
```

**Freshness windows by risk tier:**

| Operation | `expiresIn` |
|-----------|------------|
| Payments, profile changes | 300 (5 min) |
| General API calls | 3600 (1 hour) |
| Read-only / cached responses | 86400 (1 day) |

After first validation, mint a **short-lived JWT** (15-30 min) with a
refresh token (7-30 days). Don't re-validate `initData` on every call —
issue a server session.

Full reference incl. Ed25519 third-party path:
`references/init-data.md`.

---

## 7. Telegram Stars (XTR) — The Default Payment Path

For digital goods and subscriptions inside bots/Mini Apps, Telegram
**requires** Stars. Classic providers (Stripe etc.) are for physical goods.

### One-time payment flow

```ts
// 1. Backend creates an invoice link
const url = await bot.api.createInvoiceLink({
  title: "Pro Plan",
  description: "Unlock all features",
  payload: JSON.stringify({ user_id, sku: "pro" }),
  currency: "XTR",
  provider_token: "",     // empty for Stars
  prices: [{ label: "Pro", amount: 100 }],   // 100 Stars
});

// 2. Mini App opens it
miniApp.openInvoice(url, (status) => {
  if (status === "paid") {
    hapticFeedback.notificationOccurred("success");
    refreshEntitlements();
  }
});

// 3. Bot answers pre-checkout within 10 SECONDS
bot.on("pre_checkout_query", (ctx) => ctx.answerPreCheckoutQuery(true));

// 4. Bot fulfils on success — IDEMPOTENT on telegram_payment_charge_id
bot.on(":successful_payment", async (ctx) => {
  const sp = ctx.message!.successful_payment!;
  const payload = JSON.parse(sp.invoice_payload);
  await db.insert(payments).values({
    charge_id: sp.telegram_payment_charge_id,  // unique constraint
    user_id: payload.user_id,
    sku: payload.sku,
    amount: sp.total_amount,
  }).onConflictDoNothing();
  await fulfillEntitlement(payload.user_id, payload.sku);
});

// 5. Refund (within ~21 days)
await bot.api.refundStarPayment(user_id, charge_id);
```

### Subscriptions

Add `subscription_period: 2592000` (30 days, the only allowed value) to
`createInvoiceLink`. Cancel via
`bot.api.editUserStarSubscription(user_id, charge_id, { is_canceled: true })`.

Full reference + edge cases: `references/stars-payments.md`.

---

## 8. Theme — Always reactive, never hardcoded

```css
body {
  background: var(--tg-theme-bg-color);
  color: var(--tg-theme-text-color);
}
```

`@telegram-apps/sdk-react` calls `themeParams.bindCssVars()` and
`miniApp.bindCssVars()` for you. Every surface, text colour, button, and
border must use `var(--tg-theme-*)`. **Hardcoded hex colours break in dark
mode and custom themes — that is an audit failure.**

Available variables (Bot API version where introduced):
`--tg-theme-bg-color` (6.0), `--tg-theme-secondary-bg-color` (6.1),
`--tg-theme-text-color` (6.0), `--tg-theme-hint-color` (6.0),
`--tg-theme-link-color` (6.0), `--tg-theme-button-color` (6.0),
`--tg-theme-button-text-color` (6.0), `--tg-theme-header-bg-color` (7.0),
`--tg-theme-accent-text-color` (7.0), `--tg-theme-section-bg-color` (7.0),
`--tg-theme-section-header-text-color` (7.0),
`--tg-theme-subtitle-text-color` (7.0),
`--tg-theme-destructive-text-color` (7.0),
`--tg-theme-section-separator-color` (7.6),
`--tg-theme-bottom-bar-bg-color` (7.10).

Tailwind 4 mapping: see `templates/miniapp/tailwind.config.ts`.

---

## 9. Viewport & Safe Areas — The Bug Source

Two viewport heights exist. They are **not** interchangeable:

| Field | Use for | Avoid for |
|-------|---------|-----------|
| `viewport.height` | Detecting expansion state | Pinning UI — too noisy |
| `viewport.stableHeight` | Pinning UI to bottom | Animations during drag |

In **fullscreen mode** (Bot API 8.0+), use `viewport.contentSafeAreaInsets`
to avoid Telegram chrome. Use `safeAreaInsets` for device notches.

```css
.footer {
  position: fixed;
  bottom: env(safe-area-inset-bottom, 0);
}
```

Disable vertical swipes if your content scrolls vertically:
```ts
if (viewport.disableVertical.isAvailable()) viewport.disableVertical();
```

---

## 10. Storage — Three APIs, one decision

| API | Since | Scope | Capacity | Use for |
|-----|-------|-------|---------|---------|
| `cloudStorage` | 6.9 | Per-user, **synced cross-device** | 1024 keys, 4096 chars/value | UI prefs, light cross-device state |
| `deviceStorage` | 9.0 | Per-device | ~5 MB | Local cache, large state |
| `secureStorage` | 9.0 | Per-device, encrypted (Keychain/Keystore) | 10 items | Tokens, secrets |

**Never use browser `localStorage` for sensitive data. Always gate
`deviceStorage`/`secureStorage` with `.isAvailable()` for users on Bot API
< 9.0.**

---

## 11. i18n — `language_code` from initData

```ts
// Mini App side — sync to backend on first auth
const langCode = parsed.user.language_code ?? "en";
i18n.changeLanguage(langCode);
document.documentElement.dir =
  ["ar", "he", "fa", "ur"].includes(langCode) ? "rtl" : "ltr";
```

```ts
// Bot side — @grammyjs/i18n with Fluent files
const i18n = new I18n({
  defaultLocale: "en",
  directory: "locales",
  globalTranslationContext: (ctx) => ({ name: ctx.from?.first_name ?? "" }),
});
bot.use(i18n.middleware());
// In handlers: ctx.t("welcome.title")
```

---

## 12. Performance — mobile-first, low-end aware

- Initial bundle ≤ **200 KB gzipped** (hard target). Mini App Store rejects
  bundles much larger than ~650 KB initial.
- Code-split everything else with `React.lazy`.
- Lazy-load heavy `@telegram-apps/telegram-ui` components (Modal, Snackbar).
- Lazy-load images. Use AVIF/WebP. Set explicit `width`/`height`.
- **Android performance class:** parse `(LOW)` from
  `navigator.userAgent` matching `TelegramAndroid/[\d.]+ \(([^)]+)\)`. On
  `LOW` (perf class 0), add `class="reduced-motion"` to `<body>` and
  disable all CSS animations/transitions.
- Respect `@media (prefers-reduced-motion: reduce)` always.

---

## 13. Common Pitfalls — Read this list before shipping

Each one has burned real projects. Verify none apply to yours:

1. Forgetting `answerPreCheckoutQuery` within **10 seconds** → payment silently fails.
2. Forgetting `secret_token` on the webhook → anyone with the URL forges updates.
3. Validating `initData` but not `auth_date` → stolen `initData` replays forever.
4. Using `initDataUnsafe` for server auth → it's unsigned.
5. Calling Mini App methods without `.isAvailable()` / `isVersionAtLeast` → silent no-op.
6. Hardcoded hex colours → broken in dark/custom themes.
7. `viewport.mount()` without try/catch → may hang on macOS (SDK issue #694).
8. `bot.start()` AND `setWebhook` → they conflict. Pick one.
9. Registering callback handlers inside command handlers → leaks listeners.
10. Using `node-telegram-bot-api` for new code → deprecated.
11. Bot tokens in `.env` files committed to git.
12. Ignoring Android `LOW` perf class → janky animations, bounce.
13. No `/privacy` command → Apple guideline 5.1.1(i) suspends the bot.
14. Sending raw user input as MarkdownV2 → injection. Use `fmt` template tag.
15. Mini App initial bundle > 650 KB → Mini App Store rejects.
16. Next.js with SSR for Mini App → hydration mismatch, broken auth.
17. Not setting `BOT_INFO` env in serverless → `getMe` round-trip on every cold start.
18. Cloudflare Workers: `setMyCommands` after `handleUpdate` → update never processed.
19. Sessions without `sequentialize(ctx => ctx.chat?.id?.toString())` → race conditions.
20. Not setting `allowed_updates` on `setWebhook` → noisy updates waste CPU/quota.

Full list: `references/security.md` § "Pitfalls".

---

## 14. Pre-flight Checklist — Don't ship without these

**Bot:**
- [ ] grammY 1.42+ (matches Bot API 9.6).
- [ ] `auto-retry`, `transformer-throttler`, `ratelimiter` middleware composed in correct order.
- [ ] `BOT_TOKEN`, `WEBHOOK_SECRET`, `BOT_INFO` set as platform secrets, never in source.
- [ ] Webhook secret verified with constant-time compare on every update.
- [ ] `setMyCommands` called once on cold start, before update handling.
- [ ] `allowed_updates` set on `setWebhook` (no noise).
- [ ] `pre_checkout_query` answered within 10s. `successful_payment` is idempotent on `telegram_payment_charge_id`.
- [ ] Sentry DSN set, `bot.catch` reports errors.
- [ ] `/privacy`, `/start`, `/help` commands registered.

**Mini App:**
- [ ] `telegram-web-app.js?62` is the **first** `<script>` in `<head>`.
- [ ] `miniApp.ready()` called when first interactive UI mounts.
- [ ] `initData` sent as `Authorization: tma <raw>` header, validated server-side.
- [ ] All theme colours via `var(--tg-theme-*)` — zero hardcoded hex.
- [ ] Bottom-pinned UI uses `viewport.stableHeight` + `env(safe-area-inset-bottom)`.
- [ ] `mainButton`, `backButton` driven from React state with proper cleanup.
- [ ] `hapticFeedback` on meaningful events only.
- [ ] Bundle ≤ 200 KB gzipped initial.
- [ ] Reduced-motion class applied for `LOW` perf class.
- [ ] Eruda gated by `?eruda=1` only.
- [ ] All loading / no-context / auth-error / error / empty / ready states implemented.

**Infra:**
- [ ] Mini App URL set in BotFather (Configure Mini App → URL).
- [ ] Splash screen icon + colours configured in BotFather.
- [ ] HTTPS, stable URL, no redirect chains.
- [ ] CORS headers allow Mini App origin (and only that origin).
- [ ] `X-Telegram-Init-Data` redacted from logs.

---

## 15. Where to look next

- **`references/bot-api.md`** — Bot API 9.6 surface.
- **`references/mini-app-api.md`** — Full WebApp API, version-gated.
- **`references/init-data.md`** — Validation in depth, both paths.
- **`references/stars-payments.md`** — Payments, subscriptions, refunds.
- **`references/grammy-cookbook.md`** — Plugins, sessions, errors, scaling.
- **`references/security.md`** — Hardening checklist + 20 pitfalls.
- **`references/botfather-flow.md`** — One-time manual setup.
- **`references/deployment.md`** — Cloudflare Workers + Pages + Neon, alternatives.
- **`templates/`** — Drop-in monorepo, bot, miniapp, db skeletons.
- **`recipes/`** — End-to-end patterns for the 9 most common bot types.
- **`scripts/`** — `set-webhook.ts`, `validate-init-data.test.ts`, `check-bundle-size.ts`.
