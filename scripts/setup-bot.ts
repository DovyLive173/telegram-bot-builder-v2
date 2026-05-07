/**
 * Configures bot name, description, short description, and command list
 * via the Bot API — replaces several manual BotFather steps.
 * Run: pnpm tsx scripts/setup-bot.ts
 *
 * Required env: BOT_TOKEN
 */
import "dotenv/config";

const { BOT_TOKEN } = process.env;
if (!BOT_TOKEN) { console.error("BOT_TOKEN required"); process.exit(1); }

const NAME = "Acme Store Bot";                                   // ≤64 chars
const ABOUT = "Shop and pay inside Telegram.";                  // ≤120 chars
const DESCRIPTION = "Browse the catalog, add to cart, and pay with Stars — all without leaving Telegram. Tap the button below to start.";  // ≤512

const COMMANDS = [
  { command: "start", description: "Start the bot" },
  { command: "help", description: "Show help" },
  { command: "privacy", description: "Privacy policy" },
  { command: "pay", description: "Make a purchase" },
  { command: "settings", description: "Settings" },
];

async function call(method: string, body: unknown) {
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
  await call("setMyName", { name: NAME });
  console.log("✓ Name set");
  await call("setMyShortDescription", { short_description: ABOUT });
  console.log("✓ About text set");
  await call("setMyDescription", { description: DESCRIPTION });
  console.log("✓ Description set");
  await call("setMyCommands", { commands: COMMANDS });
  console.log("✓ Commands set:", COMMANDS.map(c => "/" + c.command).join(", "));

  // Print BotInfo for caching
  const me = await call("getMe", {});
  console.log("");
  console.log("Save this as BOT_INFO env (skips getMe round-trip on cold starts):");
  console.log("");
  console.log(JSON.stringify(me));
}

main().catch((e) => { console.error(e); process.exit(1); });
