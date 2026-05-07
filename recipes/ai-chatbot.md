# Recipe: AI Chatbot with Streaming + History Mini App

## When to use
LLM-powered chatbot where users converse in DM, with a Mini App showing
full conversation history, settings (model, system prompt), and
exports.

## Architecture
- Bot streams replies via `sendMessageDraft` (Bot API 9.3+) — token-by-token
  rendering in the actual chat message.
- Each turn is persisted; Mini App reads history.
- Settings (model, temperature, system prompt) in the Mini App; persisted
  per user.

## Bot — streaming reply

```ts
import { OpenAI } from "openai"; // or your LLM client

bot.on("message:text", async (ctx) => {
  // Skip if it's a command
  if (ctx.message.text.startsWith("/")) return;

  const userMsg = ctx.message.text;
  await db.insert(messages).values({
    user_id: ctx.from!.id,
    role: "user",
    content: userMsg,
  });

  // Show typing indicator while we set up
  await ctx.replyWithChatAction("typing");

  // Open a draft we can edit token-by-token (Bot API 9.3+)
  const draft = await ctx.api.sendMessageDraft(ctx.chat.id, "");

  const history = await db.query.messages.findMany({
    where: eq(messages.user_id, ctx.from!.id),
    orderBy: desc(messages.created_at),
    limit: 20,
  });

  let buf = "";
  let lastEdit = 0;
  const EDIT_THROTTLE_MS = 1100; // Telegram caps edits at ~1/s

  const stream = await openai.chat.completions.create({
    model: "gpt-4o-mini",
    stream: true,
    messages: history.reverse().map(m => ({ role: m.role, content: m.content })),
  });

  for await (const chunk of stream) {
    const token = chunk.choices[0]?.delta?.content ?? "";
    if (!token) continue;
    buf += token;
    const now = Date.now();
    if (now - lastEdit > EDIT_THROTTLE_MS) {
      await ctx.api.editMessageDraft(ctx.chat.id, draft.message_id, buf).catch(() => {});
      lastEdit = now;
    }
  }

  // Final edit and commit
  await ctx.api.editMessageDraft(ctx.chat.id, draft.message_id, buf);
  await ctx.api.commitMessageDraft(ctx.chat.id, draft.message_id);

  await db.insert(messages).values({
    user_id: ctx.from!.id,
    role: "assistant",
    content: buf,
  });
});
```

## Fallback for clients < 9.3

If `sendMessageDraft` isn't available, fall back to `editMessageText` on
a regular sent message. Same throttling rules — Telegram caps message
edits at ~1/s.

## Mini App — history view

```tsx
// /api/messages?cursor=...
const { messages } = useMessages();

<List>
  {messages.map(m => (
    <Cell
      key={m.id}
      subtitle={m.role}
      multiline
    >
      {m.content}
    </Cell>
  ))}
</List>
```

## Settings persisted in DeviceStorage

```tsx
import { deviceStorage } from "@telegram-apps/sdk-react";

async function saveSettings(s: Settings) {
  if (deviceStorage.setItem.isAvailable()) {
    await deviceStorage.setItem("settings", JSON.stringify(s));
  } else {
    await cloudStorage.setItem("settings", JSON.stringify(s));
  }
  // Also POST to backend so the bot uses them
  await api("PATCH", "/api/settings", s);
}
```

## DB additions

```ts
export const messages = pgTable("messages", {
  id: text("id").primaryKey(), // uuid
  user_id: bigint("user_id", { mode: "number" }).notNull(),
  role: text("role").notNull(), // user, assistant, system
  content: text("content").notNull(),
  tokens_in: integer("tokens_in"),
  tokens_out: integer("tokens_out"),
  created_at: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const aiSettings = pgTable("ai_settings", {
  user_id: bigint("user_id", { mode: "number" }).primaryKey(),
  model: text("model").default("gpt-4o-mini").notNull(),
  temperature: integer("temperature").default(7).notNull(), // *10 for int storage
  system_prompt: text("system_prompt"),
});
```

## Pitfalls
- **Telegram message edit cap = ~1/sec.** Throttle stream edits.
- **`sendMessageDraft` is 9.3+.** Gate with `try`/version check.
- **Long messages exceed 4096 chars.** Split into multiple messages or
  truncate with "…continue" button.
- **Token costs blow up:** rate-limit per user (e.g. max 50 messages/day
  on free tier; combine with `paywall.md` for paid tiers).
- **Privacy:** AI conversations contain PII. Add `/forgetme` command:
  ```ts
  bot.command("forgetme", async (ctx) => {
    await db.delete(messages).where(eq(messages.user_id, ctx.from!.id));
    await ctx.reply("Your conversation history has been deleted.");
  });
  ```

## Variants
- **Voice messages:** transcribe with Whisper, reply in text or TTS.
- **Image input:** handle `:photo` updates, pass to multimodal models.
- **System prompt presets:** "Translator", "Tutor", "Code reviewer" —
  switchable from Mini App.
