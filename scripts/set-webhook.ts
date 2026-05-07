/**
 * Set the webhook with secret_token + minimal allowed_updates.
 * Run: pnpm tsx scripts/set-webhook.ts
 *
 * Required env: BOT_TOKEN, WEBHOOK_URL, WEBHOOK_SECRET
 */
import "dotenv/config";

// Default Tailscale domain for this environment
const TAILSCALE_DOMAIN = "https://arm-vnic.tail1d02cb.ts.net";

let { BOT_TOKEN, WEBHOOK_URL, WEBHOOK_SECRET } = process.env;

// Fallback to Tailscale if WEBHOOK_URL is not provided
if (!WEBHOOK_URL && process.env.NODE_ENV !== "production") {
  console.log(`ℹ️  WEBHOOK_URL not set. Falling back to Tailscale domain: ${TAILSCALE_DOMAIN}`);
  WEBHOOK_URL = TAILSCALE_DOMAIN;
}

if (!BOT_TOKEN || !WEBHOOK_URL || !WEBHOOK_SECRET) {
  console.error("Missing required env: BOT_TOKEN, WEBHOOK_URL, WEBHOOK_SECRET");
  process.exit(1);
}

const fullUrl = `${WEBHOOK_URL.replace(/\/$/, "")}/webhook/${WEBHOOK_SECRET}`;

const allowed_updates = [
  "message",
  "callback_query",
  "inline_query",
  "pre_checkout_query",
  "successful_payment",
  "my_chat_member",
  "chat_member",
  "chat_join_request",
  // Add more as your bot handles them. NOTE: 'chat_member' is NOT default.
];

async function call<T>(method: string, body: unknown): Promise<T> {
  const res = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = await res.json();
  if (!json.ok) throw new Error(`${method} failed: ${json.description}`);
  return json.result;
}

async function main() {
  console.log(`Setting webhook to: ${fullUrl}`);
  await call("setWebhook", {
    url: fullUrl,
    secret_token: WEBHOOK_SECRET,
    allowed_updates,
    drop_pending_updates: false,
    max_connections: 40,
  });
  const info = await call<any>("getWebhookInfo", {});
  console.log("Webhook set:");
  console.log(JSON.stringify(info, null, 2));

  if (info.last_error_date) {
    console.warn(
      `⚠️  Last error at ${new Date(info.last_error_date * 1000).toISOString()}: ${info.last_error_message}`,
    );
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
