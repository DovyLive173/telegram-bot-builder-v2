# references/botfather-flow.md — The One-Time Manual Setup

> **There is no public BotFather automation API.** Bots cannot
> programmatically create or configure other bots. You must guide the
> user through this once, then capture the credentials and proceed.

This file contains the exact script the agent should output when a user
needs to set up a new bot.

---

## 1. The script (output this verbatim to the user)

```
You need to do this once, manually, in Telegram. Open @BotFather
(https://t.me/BotFather) and follow these steps:

────────────────────────────────────────────────────────────
PART 1 — Create the bot
────────────────────────────────────────────────────────────
1. Send /newbot to BotFather
2. Pick a display name (e.g. "Acme Store Bot")
3. Pick a username ending in "bot" (e.g. "acme_store_bot")
4. BotFather replies with a token. It looks like:
       1234567890:ABCdefGHIjkl-MNOpqrsTUV-WXyz_1234abcd
   Save this. It is the secret. Paste it as BOT_TOKEN in your .env.
   NEVER commit it to git. NEVER put it in your frontend.

────────────────────────────────────────────────────────────
PART 2 — Get your bot ID and verify
────────────────────────────────────────────────────────────
5. Send /token to BotFather, pick your bot — confirms the token works.
6. Note the numeric prefix of your token (the part before ":") — that's
   your bot_id. Save it as BOT_ID.

────────────────────────────────────────────────────────────
PART 3 — Set the Mini App URL
────────────────────────────────────────────────────────────
7. Send /mybots
8. Pick your bot
9. Go to: Bot Settings → Configure Mini App
10. Tap: Enable Mini App
11. Tap: Edit Mini App URL
12. Paste your deployed Mini App URL (e.g. https://acme-store.pages.dev/)

────────────────────────────────────────────────────────────
PART 4 — Optional: Direct-link Mini App + Main Mini App
────────────────────────────────────────────────────────────
13. To enable t.me/<bot>/<short_name> direct links:
    /mybots → your bot → Bot Settings → Configure Mini App →
       Edit Mini App Short Name → set a short name (e.g. "shop")
14. To enable the profile-button "Launch app":
    /mybots → your bot → Bot Settings → Configure Mini App →
       Set the URL above. The Launch button appears automatically.

────────────────────────────────────────────────────────────
PART 5 — Splash screen / loading customization (recommended)
────────────────────────────────────────────────────────────
15. /mybots → your bot → Bot Settings → Configure Mini App →
       Configure Splash Screen
16. Upload a 512×512 PNG icon and pick light/dark loading colours.

────────────────────────────────────────────────────────────
PART 6 — Bot description and command list
────────────────────────────────────────────────────────────
17. /mybots → your bot → Edit Bot:
    - Edit Description (≤512 chars, shown above the Start button)
    - Edit About (≤120 chars, shown in the bot's profile)
    - Edit Botpic (square photo, recommended 512×512)
18. /mybots → your bot → Edit Bot → Edit Commands:
    Paste this list (one per line):
        start - Start the bot
        help - Show help
        privacy - Privacy policy
        pay - Make a purchase
        settings - Settings

────────────────────────────────────────────────────────────
PART 7 — Privacy and permissions (group bots only)
────────────────────────────────────────────────────────────
19. If your bot is meant to read all messages in groups (not just
    commands), send /setprivacy and choose "Disable". Otherwise leave it
    on (default).
20. To allow your bot to be added to groups: /setjoingroups → Enable.

────────────────────────────────────────────────────────────
PART 8 — Inline mode (only if your bot supports inline queries)
────────────────────────────────────────────────────────────
21. /setinline → set placeholder text shown in inline mode.
22. /setinlinegeo → enable if your bot uses location in inline mode.
23. /setinlinefeedback → enable to receive `chosen_inline_result` updates.

────────────────────────────────────────────────────────────
PART 9 — Domain authorization (Telegram Login Widget — optional)
────────────────────────────────────────────────────────────
24. /setdomain → set your web domain if you use the Telegram Login Widget.
   Not needed for Mini Apps; only for websites using the JS login widget.

────────────────────────────────────────────────────────────
DONE
────────────────────────────────────────────────────────────
Now provide the following to your bot's deployment:

    BOT_TOKEN=<the token from step 4>
    BOT_ID=<numeric prefix from step 6>
    BOT_USERNAME=<the username from step 3, without @>

The bot is ready. The build will take it from here.
```

---

## 2. What to capture from the user

After they complete the script, you need:

```env
BOT_TOKEN=1234567890:ABCdef…
BOT_ID=1234567890
BOT_USERNAME=acme_store_bot
```

Optional (depending on features):
```env
BOT_SHORT_NAME=shop                    # if direct-link Mini App enabled
```

---

## 3. After-the-fact configuration via the Bot API (no BotFather needed)

Once you have the token, the following are settable programmatically and
should NOT require the user to revisit BotFather:

| BotFather command | Bot API equivalent |
|-------------------|-------------------|
| /setname | `setMyName` |
| /setdescription | `setMyDescription` |
| /setabouttext | `setMyShortDescription` |
| /setcommands | `setMyCommands` |
| /setjoingroups | (not in Bot API) |
| /setprivacy | (not in Bot API; default mode is fine for most bots) |

So during deployment, your `scripts/setup-bot.ts` should call:

```ts
await bot.api.setMyName({ name: "Acme Store Bot" });
await bot.api.setMyDescription({
  description: "Browse, order, and pay — all without leaving Telegram.",
});
await bot.api.setMyShortDescription({
  short_description: "Shop in Telegram",
});
await bot.api.setMyCommands([
  { command: "start", description: "Start the bot" },
  { command: "help", description: "Show help" },
  { command: "privacy", description: "Privacy policy" },
  { command: "pay", description: "Make a purchase" },
  { command: "settings", description: "Settings" },
]);
```

---

## 4. Webhook setup (programmatic)

After deploying the bot, set the webhook (your `scripts/set-webhook.ts`):

```ts
const url = `${process.env.WEBHOOK_URL}/webhook/${process.env.WEBHOOK_SECRET}`;
await bot.api.setWebhook(url, {
  secret_token: process.env.WEBHOOK_SECRET!,
  allowed_updates: [
    "message",
    "callback_query",
    "inline_query",
    "pre_checkout_query",
    "successful_payment",
    "my_chat_member",
    "chat_member",
    "chat_join_request",
  ],
  drop_pending_updates: false,
});
```

If you switch from polling → webhook (or vice versa), call `deleteWebhook`
first.

---

## 5. Test environment

For development, create a separate test bot:

1. In Telegram, log into the **test environment** (Settings → tap header
   10× on iOS, or Shift+Alt+Right-click "Add Account" on Desktop → Test
   Server).
2. Talk to **@BotFather on the test server** — it's a different account
   in a different environment. Create a new bot there.
3. Test bots run against `https://api.telegram.org/bot<TOKEN>/test/<METHOD>`.
   In grammY:
   ```ts
   const bot = new Bot(TEST_TOKEN, { client: { environment: "test" } });
   ```

Use a separate `BOT_TOKEN_TEST` and a separate database for test runs.

---

## 6. Listing in the Mini App Store (optional, but recommended)

After your Mini App is live and stable:

1. Submit via @BotFather → /mybots → your bot → Mini App Store → Apply.
2. Eligibility requirements (as of April 2026):
   - Stars monetization enabled (at least one paid feature).
   - Main Mini App configured.
   - Splash screen configured (icon + colours).
   - Demo media (screenshots / video).
   - Privacy policy URL (and `/privacy` command).
   - Conform to design guidelines (native theme, no fake Telegram UI).
3. Bundle: keep initial JS under ~650 KB or expect rejection.
4. Review takes typically 1-3 weeks.

---

## 7. Where to look when stuck

- BotFather commands reference: https://core.telegram.org/bots/features
- Mini App configuration guide: https://core.telegram.org/bots/webapps#initializing-mini-apps
- Telegram Mini App Store: https://t.me/MiniAppsCenterBot
