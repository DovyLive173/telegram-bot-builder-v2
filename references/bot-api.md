# references/bot-api.md — Bot API 9.6 Surface

What an autonomous agent needs to know about the Telegram **Bot API** (the
*server-side* API the bot calls). For the Mini App `WebApp` surface (the
client-side API the Mini App calls), see `mini-app-api.md`.

> Verified against https://core.telegram.org/bots/api-changelog as of
> April 2026. Latest version: **9.6 (April 3, 2026)**.

---

## 1. Versioning rules for autonomous codegen

- **Always check `getMe` once** at startup, cache `BotInfo` as the
  `BOT_INFO` env var (JSON-stringified). grammY's `Bot` constructor accepts
  `{ botInfo }` — without this, every cold start in serverless costs a
  round-trip.
- **Set `allowed_updates`** on `setWebhook`. Default to:
  ```ts
  ["message", "callback_query", "inline_query", "chosen_inline_result",
   "pre_checkout_query", "successful_payment", "my_chat_member",
   "chat_member", "chat_join_request"]
  ```
  Add `business_connection`, `business_message`, etc. only if the bot
  actually handles them. Receiving updates you don't handle wastes CPU and
  hits free-tier quotas.
- **Don't pin handlers to specific Bot API versions on the client.** Gate
  Mini App methods with `.isAvailable()`. On the bot side, `bot.api.raw`
  lets you call methods the framework doesn't have typings for yet.

---

## 2. Bot API changelog highlights — last 18 months

Read these to know what's available. Each entry is a feature autonomous
codegen may need to use.

### 9.6 (April 3, 2026)
- **Managed bots:** API for letting one bot manage another bot programmatically.
- **`requestChat` (Mini App method):** Mini App can open a native chat picker.
- **`savePreparedKeyboardButton`:** Pre-save a button with `web_app` payload that the bot can later attach.
- **Multi-correct quizzes:** `correct_option_ids: number[]` in `sendPoll`.

### 9.5 (March 1, 2026)
- `BottomButton.iconCustomEmojiId` (Mini App): custom emoji icon on the primary action.
- New MessageEntity: `date_time` (auto-formatted dates).
- Member tags via `MessageEntity.member_tag`.
- `sendMessageDraft` opened to all bots.

### 9.4 (Feb 2026)
- Custom emoji and styles on inline keyboard buttons.
- Profile photo control (rotate, set, delete) for bots.

### 9.3 (Dec 2025)
- **`sendMessageDraft`** — token-by-token streaming for AI replies (you
  edit a draft message that hasn't been sent yet, then commit). Critical
  for AI chatbots.
- Forum topics in private chats.

### 9.2 (Nov 2025)
- **Suggested posts** in channels.
- **Direct message topics** in groups.

### 9.1 (July 3, 2025)
- **Mini App: `hideKeyboard`** — programmatic keyboard dismissal.
- **Checklists** as a new message kind.

### 9.0 (April 2025)
- **Mini App: `DeviceStorage` and `SecureStorage`** — local persistent and
  encrypted storage.

### 8.3 (Feb 2025)
- More business features (replies, calendar).

### 8.2 (Jan 2025)
- Gifts API expanded.

### 8.1 (Dec 2024)
- Paid media: send paid photos/videos.

### 8.0 (Nov 5, 2024) — the largest single drop in years
- **Telegram Stars** (XTR currency) for bots and Mini Apps.
- **Mini App: fullscreen mode** + `safeAreaInset` / `contentSafeAreaInset`.
- **Mini App: `addToHomeScreen`** + `checkHomeScreenStatus`.
- **Mini App: `LocationManager`, `Accelerometer`, `DeviceOrientation`, `Gyroscope`.**
- **Mini App: emoji status setting** + `requestEmojiStatusAccess`.
- **Mini App: `shareMessage`** + `savePreparedInlineMessage` (Bot API method).
- **Third-party Ed25519 initData validation** (no bot token needed).
- **Android performance class** signaled via User-Agent.
- **Mini App loading-screen customization** in BotFather.

### 7.10 (Sep 2024)
- `MainButton` renamed to `BottomButton` (alias kept).
- **`SecondaryButton`** (Mini App).
- `setBottomBarColor` (Mini App).
- Subscription period: `subscription_period: 2592000` on `createInvoiceLink`.

### 7.8 (Jul 31, 2024)
- **Main Mini App** (the profile-button entry point).
- `shareToStory`.

### 7.7 (Jun 2024)
- Mini App: `enableVerticalSwipes` / `disableVerticalSwipes`.

### 7.6 (May 2024)
- Direct-link Mini Apps and Main Mini App default to full-height.
- `--tg-theme-section-separator-color`.

### 7.5 (Apr 2024)
- `getStarTransactions` for star payment audit.

### 7.4 (Mar 2024)
- Bot replies in topics.

### 7.3 (Feb 2024)
- Per-user emoji status reading.

### 7.2 (Feb 2024)
- **Mini App: `BiometricManager`.**

### 7.1 (Jan 2024)
- Multiple background customizations.

### 7.0 (Dec 2023)
- Reactions.
- `SettingsButton` (Mini App).
- 4 new theme colours.

---

## 3. The methods autonomous codegen calls most

### Sending content
| Method | Notes |
|--------|-------|
| `sendMessage(chat_id, text, …)` | Basic text message. Use `parse_mode: "HTML"` or `"MarkdownV2"` (escape with `@grammyjs/parse-mode`). |
| `sendPhoto`, `sendVideo`, `sendDocument`, `sendAudio`, `sendVoice` | `caption` supports same parse mode rules. |
| `sendMediaGroup` | Album of 2-10 photos/videos. |
| `sendChatAction` | "typing", "upload_photo", etc. — call before long ops. |
| `editMessageText`, `editMessageReplyMarkup`, `editMessageMedia` | `chat_id` + `message_id` from prior reply. |
| `deleteMessage` | Within 48 hours of sending. |
| `forwardMessage`, `copyMessage` | `copyMessage` strips forward header. |
| `sendMessageDraft` (9.3+) | For AI streaming replies — see "AI streaming" below. |

### Inline keyboards & callbacks
- `InlineKeyboardMarkup` is `inline_keyboard: InlineKeyboardButton[][]`. Each button is one of:
  - `text` + `callback_data` (max 64 bytes)
  - `text` + `url`
  - `text` + `web_app: { url }` (opens Mini App, `initData` auth)
  - `text` + `login_url` (Telegram Login Widget for web)
  - `text` + `switch_inline_query`
  - `text` + `pay: true` (must be first button when `XTR` invoices)
- **Callback queries**: `bot.on("callback_query:data", handler)` in grammY.
  Always `ctx.answerCallbackQuery()` to remove the loading state.
- **Use `@grammyjs/menu`** for stateful interactive menus instead of
  hand-rolled `callback_data` parsing.

### Reply keyboards
- `ReplyKeyboardMarkup`: `keyboard: KeyboardButton[][]`. Buttons:
  - `text` (plain text → user sends as message)
  - `text` + `web_app: { url }` (opens Mini App, `sendData` flow)
  - `text` + `request_contact: true`
  - `text` + `request_location: true`
  - `text` + `request_chat: KeyboardButtonRequestChat` (since 6.5)
  - `text` + `request_user: KeyboardButtonRequestUser` (since 6.5)
- Set `resize_keyboard: true` and `is_persistent` for app-like UX.
- Set `selective: true` to show only to the replied-to user in groups.

### Payments (Stars-first)
| Method | Notes |
|--------|-------|
| `createInvoiceLink` | Returns a `t.me/$<...>` link. `currency: "XTR"`, `provider_token: ""` for Stars. |
| `sendInvoice` | Send invoice directly to chat. Same params. |
| `answerPreCheckoutQuery(query_id, ok, error_message?)` | **Within 10 seconds.** |
| `refundStarPayment(user_id, telegram_payment_charge_id)` | Within ~21 days. |
| `editUserStarSubscription(user_id, charge_id, { is_canceled, until_date? })` | Cancel/restore subscription. |
| `getStarTransactions({ offset, limit })` | Audit / reconciliation. |

### Mini App helpers
| Method | Notes |
|--------|-------|
| `setChatMenuButton({ chat_id?, menu_button })` | Per-chat menu button override. Default applies if `chat_id` omitted. |
| `setMenuButton` (alias) | Same. |
| `getChatMenuButton` | Read current. |
| `answerWebAppQuery(query_id, result)` | Reply to inline-button Mini App with an `InlineQueryResult`. `query_id` valid ~30s. |
| `savePreparedInlineMessage(user_id, result, …)` (8.0+) | Returns `prepared_message_id` for `WebApp.shareMessage`. |
| `setMyDescription`, `setMyShortDescription`, `setMyName` | BotFather-equivalent settings programmatically. |
| `setMyCommands(commands, scope?, language_code?)` | Slash-command list shown in `/`-menu. |

### Members & admin
| Method | Notes |
|--------|-------|
| `getChatMember(chat_id, user_id)` | Returns `ChatMember` (status: creator/admin/member/restricted/left/kicked). |
| `getChatAdministrators(chat_id)` | All admins. |
| `banChatMember`, `unbanChatMember` | Group/channel moderation. |
| `restrictChatMember(chat_id, user_id, permissions, until_date?)` | Mute, etc. |
| `promoteChatMember(chat_id, user_id, …)` | Make admin. |

### Files
| Method | Notes |
|--------|-------|
| `getFile(file_id)` | Returns `File` with `file_path`. Download from `https://api.telegram.org/file/bot<TOKEN>/<file_path>`. |
| Use `@grammyjs/files` plugin: `await ctx.getFile().download(localPath)` | |

### Webhook management
| Method | Notes |
|--------|-------|
| `setWebhook({ url, secret_token, allowed_updates, drop_pending_updates? })` | **`secret_token` is mandatory.** Up to 256 chars; verify on every update. |
| `deleteWebhook({ drop_pending_updates? })` | Switch back to polling. |
| `getWebhookInfo` | Debug stuck/pending updates. |

---

## 4. Update types — what the bot receives

Every webhook update is one of these (use `bot.on(...)` filter strings in
grammY):

| Update field | grammY filter | Notes |
|--------------|---------------|-------|
| `message` | `"message"` | New incoming message. |
| `edited_message` | `"edited_message"` | User edited theirs. |
| `channel_post` | `"channel_post"` | Bot is admin in a channel. |
| `callback_query` | `"callback_query"` | Inline-keyboard tap. |
| `inline_query` | `"inline_query"` | User typed `@bot query` in a chat. |
| `chosen_inline_result` | `"chosen_inline_result"` | User picked a result (only with `/setinlinefeedback`). |
| `pre_checkout_query` | `"pre_checkout_query"` | **Answer in 10s.** |
| `shipping_query` | `"shipping_query"` | Physical-goods only. |
| `my_chat_member` | `"my_chat_member"` | Bot's status in a chat changed (added/removed/promoted). |
| `chat_member` | `"chat_member"` | Other user's status changed. **Requires `chat_member` in `allowed_updates`** — not enabled by default. |
| `chat_join_request` | `"chat_join_request"` | User wants to join a private chat. |
| `business_connection`, `business_message`, etc. | various | Telegram Business features. |
| `message_reaction`, `message_reaction_count` | `"message_reaction"` | Reactions added/removed. |

`bot.on("message:text")`, `bot.on("message:photo")`, etc. work as filter
queries — see grammY docs for the full grammar.

---

## 5. AI streaming pattern (Bot API 9.3+)

Use `sendMessageDraft` to stream tokens to a real, visible message:

```ts
// 1. Open the draft
const draft = await ctx.api.sendMessageDraft(ctx.chat.id, "");

// 2. Stream tokens, edit periodically (Telegram caps edits at ~1/s)
let buf = "";
let lastEdit = 0;
for await (const chunk of llmStream) {
  buf += chunk;
  if (Date.now() - lastEdit > 1100) {
    await ctx.api.editMessageDraft(ctx.chat.id, draft.message_id, buf);
    lastEdit = Date.now();
  }
}

// 3. Commit (or discard)
await ctx.api.commitMessageDraft(ctx.chat.id, draft.message_id);
```

Without `sendMessageDraft`, falling back to `editMessageText` is allowed
but Telegram enforces a 1 edit/sec limit; use a buffered scheduler.

---

## 6. Rate limits — the numbers Telegram enforces

| Limit | Number | Mitigation |
|-------|--------|-----------|
| Outgoing messages to one chat | ~1/sec | `@grammyjs/transformer-throttler` |
| Bulk to different chats | ~30/sec | Same |
| Group/channel broadcasts | ~20/min per chat | Schedule with delays |
| Edit message rate | ~1/sec | Buffer streamed AI replies |
| Webhook timeout | 60s | Use queue/serverless background |
| `pre_checkout_query` answer | 10s | Always answer immediately |
| `answerCallbackQuery` | 30s | Always answer (even with no text) |
| `answerWebAppQuery` | ~30s | Don't hold session state in the query handler |
| Telegram backend retry | retries 3x with backoff if 5xx | `auto-retry` matches this |

When you hit a limit, Telegram returns `429` with `parameters.retry_after`.
`@grammyjs/auto-retry` reads this and waits.

---

## 7. Error codes you must handle

| Code | Meaning | What to do |
|------|---------|-----------|
| `400` | Bad Request | Log payload, surface a user-friendly error. |
| `401` | Unauthorized | Token revoked/invalid → alert ops. |
| `403` | Forbidden | User blocked the bot, or kicked from chat. Mark as inactive. |
| `409` | Conflict | Webhook + polling running together. |
| `420` (deprecated → 429) | Flood wait | Use `auto-retry`. |
| `429` | Too many requests | Use `auto-retry`. |

In grammY: `if (err instanceof GrammyError) { err.error_code; err.description; }`.

---

## 8. Permissions matrix — what the bot can/can't do

- Bots **cannot** initiate conversations. The user must `/start` or add
  the bot first. Track this with `:my_chat_member` updates.
- Bots **cannot** read group messages by default. Disable Privacy Mode
  via BotFather → `/setprivacy → Disable` if you need full message access.
- Bots **cannot** delete messages older than 48 hours.
- Bots in channels need to be added as admin.
- Bots can send up to 10 MB of media via API; for larger files, use
  Telegram's MTProto API (out of scope for this skill).

---

## 9. Where to look when stuck

- **Official changelog** — https://core.telegram.org/bots/api-changelog (always start here).
- **Full Bot API reference** — https://core.telegram.org/bots/api.
- **grammY API reference** — https://deno.land/x/grammy/mod.ts.
- **grammY plugin docs** — https://grammy.dev/plugins.
