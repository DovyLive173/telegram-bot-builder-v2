# references/grammy-cookbook.md — grammY in Production

Everything an autonomous agent needs to know about composing grammY for a
production bot. **Use grammY 1.42+** (covers Bot API 9.6).

> Verified against https://grammy.dev as of April 2026.

---

## 1. Why grammY (and not Telegraf or node-telegram-bot-api)

| | grammY | Telegraf | node-telegram-bot-api |
|---|---|---|---|
| Bot API tracking | ~days | weeks–months | months/abandoned |
| TypeScript | First-class, strict types | Retro-fitted | Weak |
| Plugin ecosystem | `@grammyjs/*` (40+ plugins) | Smaller | None |
| Filter queries | `bot.on("message:text")` typed | Not typed | None |
| Documentation | Full website + narrative | Generated reference only | README only |
| Webhooks | Multi-framework (`express`, `hono`, `fastify`, `cloudflare-mod`, etc.) | Limited | Manual |
| Conversations | Replay-based v2 plugin | None native | None |

**Rule:** new code uses grammY. Touch Telegraf only when migrating
existing code.

---

## 2. Project structure for a grammY bot

```
apps/bot/
├─ src/
│  ├─ index.ts                # entry point (webhook or polling)
│  ├─ bot.ts                  # bot instance + middleware
│  ├─ context.ts              # custom context type
│  ├─ session.ts              # session shape + storage adapter
│  ├─ handlers/
│  │  ├─ commands.ts          # /start, /help, /pay, /privacy
│  │  ├─ payments.ts          # pre_checkout_query, successful_payment
│  │  ├─ callbacks.ts         # callback_query handlers (use @grammyjs/menu)
│  │  ├─ messages.ts          # text, photo, voice, etc.
│  │  └─ web-app-data.ts      # message:web_app_data (keyboard launches)
│  ├─ conversations/          # @grammyjs/conversations flows
│  │  ├─ onboarding.ts
│  │  └─ feedback.ts
│  ├─ middleware/
│  │  ├─ admin.ts             # gate by user_id
│  │  ├─ subscription.ts      # gate by paid_until
│  │  └─ logging.ts
│  ├─ menus/                  # @grammyjs/menu definitions
│  ├─ locales/                # @grammyjs/i18n Fluent files
│  │  ├─ en.ftl
│  │  ├─ ru.ftl
│  │  └─ he.ftl
│  └─ utils/
│     ├─ markdown.ts          # @grammyjs/parse-mode helpers
│     └─ errors.ts            # error reporting
├─ package.json
├─ wrangler.toml              # if Cloudflare Workers
└─ tsconfig.json
```

---

## 3. Custom context type

Type-safe context with all plugins:

```ts
// src/context.ts
import { Context, SessionFlavor } from "grammy";
import { ConversationFlavor } from "@grammyjs/conversations";
import { I18nFlavor } from "@grammyjs/i18n";
import { ParseModeFlavor } from "@grammyjs/parse-mode";
import { HydrateFlavor } from "@grammyjs/hydrate";

export interface SessionData {
  // Shape your session here
  step?: string;
  cart?: { sku: string; qty: number }[];
}

export type MyContext =
  & Context
  & SessionFlavor<SessionData>
  & ConversationFlavor
  & I18nFlavor
  & ParseModeFlavor<HydrateFlavor<Context>>;
```

---

## 4. The middleware composition order

**Order matters.** This is the canonical stack:

```ts
// src/bot.ts
import { Bot, session } from "grammy";
import { run, sequentialize } from "@grammyjs/runner";
import { autoRetry } from "@grammyjs/auto-retry";
import { apiThrottler } from "@grammyjs/transformer-throttler";
import { limit } from "@grammyjs/ratelimiter";
import { conversations, createConversation } from "@grammyjs/conversations";
import { hydrate } from "@grammyjs/hydrate";
import { hydrateReply, parseMode } from "@grammyjs/parse-mode";
import { I18n } from "@grammyjs/i18n";
import { MyContext, SessionData } from "./context";
import { storage } from "./session";

export const bot = new Bot<MyContext>(BOT_TOKEN, { botInfo: BOT_INFO });

// 1. Outbound transformers — applied to API calls
bot.api.config.use(autoRetry({ maxRetryAttempts: 3, maxDelaySeconds: 30 }));
bot.api.config.use(apiThrottler());                 // global Bottleneck
bot.api.config.use(parseMode("HTML"));              // default parse mode

// 2. If using long polling + sessions, sequentialize FIRST
// (For webhooks, this is irrelevant — Telegram serializes per chat anyway)
// bot.use(sequentialize((ctx) => ctx.chat?.id.toString()));

// 3. Inbound rate limit (drop spam early)
bot.use(limit({
  timeFrame: 2000,
  limit: 3,
  onLimitExceeded: (ctx) => ctx.reply("Slow down, please."),
}));

// 4. Sessions
bot.use(session<SessionData, MyContext>({
  initial: () => ({}),
  storage,
}));

// 5. Conversations
bot.use(conversations());

// 6. Reply helpers
bot.use(hydrate());
bot.use(hydrateReply);

// 7. i18n — must be after session if using session-driven locale
const i18n = new I18n<MyContext>({
  defaultLocale: "en",
  directory: "src/locales",
  useSession: true,
  globalTranslationContext: (ctx) => ({ name: ctx.from?.first_name ?? "" }),
});
bot.use(i18n.middleware());

// 8. Register conversations
bot.use(createConversation(onboarding));
bot.use(createConversation(feedback));

// 9. Menus (@grammyjs/menu) — register before handlers
bot.use(mainMenu);

// 10. Command handlers
bot.command("start", handleStart);
bot.command("help", handleHelp);
bot.command("privacy", handlePrivacy);

// 11. Callbacks, messages, etc.
bot.on("callback_query:data", handleCallback);
bot.on("pre_checkout_query", handlePreCheckout);
bot.on(":successful_payment", handleSuccessfulPayment);
bot.on(":web_app_data", handleWebAppData);
bot.on("message:text", handleText);

// 12. Global error handler
bot.catch(({ error, ctx }) => {
  console.error("Bot error", error, "Update:", ctx.update.update_id);
  // report to Sentry
});
```

---

## 5. Conversations (multi-step flows)

`@grammyjs/conversations` v2 is **replay-based**. Every time a new update
arrives mid-conversation, the entire conversation function is re-executed
from the start, replaying past messages from a log. This means:

- **No `await` on plain async I/O** unless wrapped in `conversation.external()`
  (it'll re-run the side effect on every replay).
- **No closure state.** State must come from `conversation.session` or be
  recomputed.
- **Local variables are fine** (recomputed each replay).

```ts
// conversations/onboarding.ts
import { Conversation } from "@grammyjs/conversations";
import { MyContext } from "../context";

export async function onboarding(conversation: Conversation<MyContext>, ctx: MyContext) {
  await ctx.reply("What's your name?");
  const nameMsg = await conversation.waitFor("message:text");
  const name = nameMsg.message.text;

  await ctx.reply(`Nice to meet you, ${name}! What's your email?`);
  const emailMsg = await conversation.waitFor("message:text");
  const email = emailMsg.message.text;

  // Side effects: WRAP in external so they don't replay
  await conversation.external(async () => {
    await db.insert(users).values({ id: ctx.from!.id, name, email });
  });

  await ctx.reply("All set!");
}

// In bot.ts
bot.use(createConversation(onboarding));

// Trigger the conversation
bot.command("onboard", (ctx) => ctx.conversation.enter("onboarding"));
```

For complex flows, prefer **conversations + menus** over manual
`callback_data` parsing.

---

## 6. Sessions — storage adapters

Choose one based on your hosting:

| Hosting | Adapter | Notes |
|---------|---------|-------|
| Cloudflare Workers | `@grammyjs/storage-cloudflare` (KV or D1) | Native bindings |
| Fly.io / VPS / Render | `@grammyjs/storage-redis` (Upstash or Redis) | Or Postgres |
| Supabase | `@grammyjs/storage-supabase` | If already using Supabase |
| Postgres | `@grammyjs/storage-postgres` | Drizzle/Kysely-friendly |
| Local dev | `@grammyjs/storage-file` or `MemorySessionStorage` | Don't ship |

```ts
// Cloudflare Workers + KV
import { KvAdapter } from "@grammyjs/storage-cloudflare";

bot.use(session({
  initial: (): SessionData => ({}),
  storage: new KvAdapter<SessionData>(env.SESSIONS),  // env.SESSIONS = KV namespace
  getSessionKey: (ctx) => ctx.from?.id.toString(),    // per-user
}));
```

```ts
// Upstash Redis
import { RedisAdapter } from "@grammyjs/storage-redis";
import { Redis } from "@upstash/redis";

const redis = Redis.fromEnv();
bot.use(session({
  initial: () => ({}),
  storage: new RedisAdapter({ instance: redis, ttl: 60 * 60 * 24 * 30 }),
}));
```

**Rules:**
- Always set TTL on Redis (e.g., 30 days).
- Use a per-user key (`ctx.from?.id`), not per-chat, unless your bot needs
  shared chat state.
- Don't store large blobs in sessions; offload to a real DB.

---

## 7. Menus (@grammyjs/menu)

Stateful interactive inline keyboards without manual `callback_data` parsing.

```ts
// menus/main.ts
import { Menu } from "@grammyjs/menu";
import { MyContext } from "../context";

export const mainMenu = new Menu<MyContext>("main")
  .text("Catalog", (ctx) => ctx.reply("…catalog…"))
  .text("Orders", (ctx) => ctx.reply("…orders…")).row()
  .text("Settings", (ctx) => ctx.reply("…settings…"));

// In bot.ts
bot.use(mainMenu);

// Use it
bot.command("menu", (ctx) => ctx.reply("Pick:", { reply_markup: mainMenu }));
```

For dynamic menus (e.g., a list of products), use the `dynamic` API:

```ts
const productsMenu = new Menu<MyContext>("products")
  .dynamic(async (ctx, range) => {
    const items = await db.query.products.findMany({ limit: 10 });
    for (const p of items) {
      range.text(p.title, async (ctx) => ctx.reply(`Selected ${p.sku}`)).row();
    }
  });
```

---

## 8. Markdown / HTML — never hand-craft

Use `@grammyjs/parse-mode`:

```ts
import { fmt, bold, italic, code, link } from "@grammyjs/parse-mode";

await ctx.reply(...fmt`
  Hello ${bold("world")}!
  Visit ${link("our site", "https://example.com")}.
  Order ID: ${code(orderId)}
`);
```

This safely escapes user input and emits the right parse mode. Never
concatenate user input into a MarkdownV2 string by hand — `_*[]()~` will
break or enable injection.

For HTML mode, use `parseMode("HTML")` on the bot's API config (set
above) and use `fmt` HTML helpers similarly.

---

## 9. i18n with `@grammyjs/i18n`

Fluent files (`.ftl`):

```fluent
# locales/en.ftl
welcome = Welcome, { $name }!
buy_button = Buy now ⭐ { $price }

# locales/he.ftl
welcome = ברוך הבא, { $name }!
buy_button = קנה עכשיו ⭐ { $price }
```

Setup:

```ts
const i18n = new I18n<MyContext>({
  defaultLocale: "en",
  directory: "src/locales",
  useSession: true,
  fluentBundleOptions: { useIsolating: false },  // disable LTR/RTL marks
  globalTranslationContext: (ctx) => ({ name: ctx.from?.first_name ?? "" }),
});
bot.use(i18n.middleware());

// Locale negotiation order: session → from.language_code → default
bot.command("start", async (ctx) => {
  const userLocale = ctx.session.locale ?? ctx.from?.language_code ?? "en";
  await ctx.i18n.setLocale(userLocale);
  await ctx.reply(ctx.t("welcome"));
});
```

For Mini App side, use the same locale via the `language_code` from
`initData.user`.

---

## 10. Error handling

```ts
import { GrammyError, HttpError } from "grammy";

bot.catch(({ error, ctx }) => {
  if (error instanceof GrammyError) {
    // Telegram returned an error response
    console.error(`Telegram error ${error.error_code}: ${error.description}`);
    if (error.error_code === 403) {
      // User blocked bot — mark inactive
      markUserInactive(ctx.from?.id);
    }
  } else if (error instanceof HttpError) {
    // Network error reaching Telegram
    console.error("Network error", error.error);
  } else {
    // Bug in your code
    Sentry.captureException(error);
    console.error("Unexpected error", error);
  }
});
```

**Don't re-throw from `bot.catch`** — grammY has no further handler.

For per-route error boundaries:

```ts
async function safeHandler(ctx: MyContext, next: NextFunction) {
  try { await next(); }
  catch (e) { /* per-route logic */ }
}
bot.use(safeHandler);
```

---

## 11. Webhooks

```ts
// Cloudflare Workers + Hono
import { Hono } from "hono";
import { webhookCallback } from "grammy";
import { bot } from "./bot";

const app = new Hono<{ Bindings: Env }>();
app.post("/webhook/:secret", async (c) => {
  if (c.req.param("secret") !== c.env.WEBHOOK_SECRET) return c.text("forbidden", 403);
  return webhookCallback(bot, "hono", { secretToken: c.env.WEBHOOK_SECRET })(c);
});
export default app;
```

Then set the webhook once (use `scripts/set-webhook.ts`):

```ts
await bot.api.setWebhook(`${WEBHOOK_URL}/webhook/${WEBHOOK_SECRET}`, {
  secret_token: WEBHOOK_SECRET,
  allowed_updates: [
    "message", "callback_query", "inline_query", "pre_checkout_query",
    "successful_payment", "my_chat_member", "chat_member", "chat_join_request",
  ],
  drop_pending_updates: false,
});
```

**Rules:**
- `secret_token` must be ≥1 char, ≤256 chars, A-Z/a-z/0-9/_/-. Use a
  long random string distinct from `BOT_TOKEN`.
- grammY's `webhookCallback` verifies the secret token in
  constant time when you pass it.
- Set `botInfo` (cached `getMe` result) to skip a round-trip on every cold start.
- Always set `allowed_updates` to the minimal set you handle.

---

## 12. Long polling (when not serverless)

For VPS/Fly Machines/Render with persistent runtime:

```ts
import { run, sequentialize } from "@grammyjs/runner";

// MUST sequentialize per chat if you use sessions
bot.use(sequentialize((ctx) => ctx.chat?.id.toString()));

// Then start the runner
const runner = run(bot);
await runner.task();  // blocks until stopped
```

`run(bot)` defaults to concurrent processing. `sequentialize` forces
in-order processing per chat to prevent session race conditions.

For **massive scale** (>50M updates/day), use `distribute(__dirname + "/worker")`
with bot workers. Otherwise, plain `run(bot)` is enough.

---

## 13. Rate limiting & throttling — three layers

| Layer | Plugin | Purpose |
|-------|--------|---------|
| Outbound API | `@grammyjs/transformer-throttler` | Don't exceed Telegram's per-chat (1/s) and global (30/s) limits |
| Outbound retry | `@grammyjs/auto-retry` | Wait `retry_after` on 429; back off on 5xx |
| Inbound spam | `@grammyjs/ratelimiter` | Drop high-frequency user spam early |

All three are needed in production. Compose in this order on the API
side: `throttler` → `auto-retry` (auto-retry calls the API, throttler
gates the call).

---

## 14. Common grammY pitfalls

1. **`bot.start()` AND `setWebhook` running together** → grammY throws
   409 conflict. Pick one: long polling OR webhooks.
2. **Registering callback handlers inside command handlers** → leaks. Always
   register at module load.
3. **Forgetting `botInfo`** in serverless → `getMe` round-trip per cold start.
4. **Using `apiThrottler` without `auto-retry`** or vice versa → either
   exceed limits or fail flaky calls.
5. **Mutating `ctx.session` and then awaiting an unrelated promise** in
   conversations → state lost on replay. Use `conversation.external` or
   `conversation.session` deliberately.
6. **`bot.catch` re-throwing** → no further handler.
7. **Not calling `answerCallbackQuery`** → user sees a hanging spinner.
8. **`ctx.reply` from a `pre_checkout_query` handler** → wrong context;
   use `ctx.api.sendMessage`.
9. **Setting `parse_mode` per-call AND globally via `parseMode("HTML")`**
   → conflicts. Pick one.
10. **`MemorySessionStorage` in production** → state lost on every cold
    start. Always use a real adapter.

---

## 15. Where to look when stuck

- grammY website: https://grammy.dev
- API reference: https://deno.land/x/grammy/mod.ts
- Plugins: https://grammy.dev/plugins
- Community: https://t.me/grammyjs
- Source: https://github.com/grammyjs/grammY
