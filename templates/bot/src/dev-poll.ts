/**
 * Local development entry — uses long polling instead of webhook.
 * Run with: pnpm --filter bot dev:poll
 *
 * For production, the entry is src/index.ts (Cloudflare Worker webhook).
 */
import "dotenv/config";
import { createBot } from "./bot";

const token = process.env.BOT_TOKEN!;
if (!token) throw new Error("BOT_TOKEN not set");

// Mock Env-like shape for dev
const env = {
  BOT_TOKEN: token,
  BOT_INFO: process.env.BOT_INFO ?? "",
  WEBHOOK_SECRET: "dev",
  SESSION_SECRET: "dev",
  DATABASE_URL: process.env.DATABASE_URL ?? "",
  BOT_USERNAME: process.env.BOT_USERNAME ?? "",
  SESSIONS: makeMemoryKv(),
  CACHE: makeMemoryKv(),
} as any;

async function main() {
  // Fetch botInfo if not provided
  if (!env.BOT_INFO) {
    const me = await fetch(`https://api.telegram.org/bot${token}/getMe`).then(r => r.json());
    env.BOT_INFO = JSON.stringify(me.result);
  }

  // Delete any webhook before polling
  await fetch(`https://api.telegram.org/bot${token}/deleteWebhook`);

  const bot = createBot({
    token,
    botInfo: JSON.parse(env.BOT_INFO),
    env,
  });

  console.log("Bot starting in long-polling mode…");
  await bot.start({ drop_pending_updates: true });
}

function makeMemoryKv() {
  const m = new Map<string, string>();
  return {
    get: async (k: string) => m.get(k) ?? null,
    put: async (k: string, v: string) => { m.set(k, v); },
    delete: async (k: string) => { m.delete(k); },
    list: async () => ({ keys: [...m.keys()].map((name) => ({ name })) }),
  };
}

main().catch((e) => { console.error(e); process.exit(1); });
