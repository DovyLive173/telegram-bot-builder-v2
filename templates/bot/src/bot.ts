import { Bot, session } from "grammy";
import { autoRetry } from "@grammyjs/auto-retry";
import { apiThrottler } from "@grammyjs/transformer-throttler";
import { limit } from "@grammyjs/ratelimiter";
import { conversations, createConversation } from "@grammyjs/conversations";
import { hydrate } from "@grammyjs/hydrate";
import { hydrateReply, parseMode } from "@grammyjs/parse-mode";
import { I18n } from "@grammyjs/i18n";
import { KvAdapter } from "@grammyjs/storage-cloudflare";

import type { MyContext, SessionData } from "./context";
import type { Env } from "./env";

import { handleStart, handleHelp, handlePrivacy } from "./handlers/commands";
import { handlePreCheckout, handleSuccessfulPayment } from "./handlers/payments";
import { handleCallback } from "./handlers/callbacks";
import { handleText } from "./handlers/messages";
import { handleWebAppData } from "./handlers/web-app-data";
import { onboarding } from "./conversations/onboarding";

export interface BotOpts {
  token: string;
  botInfo: import("grammy/types").UserFromGetMe;
  env: Env;
}

export function createBot({ token, botInfo, env }: BotOpts) {
  const bot = new Bot<MyContext>(token, { botInfo });

  // Inject env into ctx so handlers can reach Workers bindings
  bot.use(async (ctx, next) => {
    ctx.env = env;
    await next();
  });

  // 1. Outbound: throttle + retry + default parse mode
  bot.api.config.use(autoRetry({ maxRetryAttempts: 3, maxDelaySeconds: 30 }));
  bot.api.config.use(apiThrottler());
  bot.api.config.use(parseMode("HTML"));

  // 2. Inbound rate limit (drop spam early)
  bot.use(
    limit({
      timeFrame: 2000,
      limit: 3,
      keyGenerator: (ctx) => ctx.from?.id.toString() ?? "anon",
      onLimitExceeded: async (ctx) => {
        try { await ctx.reply("Slow down, please."); } catch {}
      },
    }),
  );

  // 3. Sessions in Cloudflare KV
  bot.use(
    session<SessionData, MyContext>({
      initial: () => ({}),
      storage: new KvAdapter<SessionData>(env.SESSIONS),
      getSessionKey: (ctx) => ctx.from?.id.toString(),
    }),
  );

  // 4. Conversations
  bot.use(conversations());
  bot.use(createConversation(onboarding));

  // 5. Reply helpers
  bot.use(hydrate());
  bot.use(hydrateReply);

  // 6. i18n (locale negotiation: session → from.language_code → default)
  const i18n = new I18n<MyContext>({
    defaultLocale: "{{DEFAULT_LOCALE}}",
    directory: "src/locales",
    useSession: true,
    fluentBundleOptions: { useIsolating: false },
    globalTranslationContext: (ctx) => ({ name: ctx.from?.first_name ?? "" }),
  });
  bot.use(i18n.middleware());

  // 7. Handlers
  bot.command("start", handleStart);
  bot.command("help", handleHelp);
  bot.command("privacy", handlePrivacy);
  bot.command("onboard", (ctx) => ctx.conversation.enter("onboarding"));

  bot.on("callback_query:data", handleCallback);
  bot.on("pre_checkout_query", handlePreCheckout);
  bot.on(":successful_payment", handleSuccessfulPayment);
  bot.on(":web_app_data", handleWebAppData);
  bot.on("message:text", handleText);

  // 8. Global error handler — never re-throw
  bot.catch(({ error, ctx }) => {
    console.error("Bot error", { error, update_id: ctx.update.update_id });
    // Sentry.captureException(error)
  });

  return bot;
}
