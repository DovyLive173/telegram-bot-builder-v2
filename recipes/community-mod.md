# Recipe: Community Moderation Bot + Admin Mini App

## When to use
Group/channel moderation — anti-spam, captchas, member management, with
an admin Mini App for moderation queues, banlists, audit logs.

## Architecture
- Bot is added as admin in groups; receives all updates (set
  `/setprivacy → Disable` if you need full message access).
- Mini App is the moderator workbench (queues, ban/unban, view audit log).
- DB tracks bans, warnings, audit actions per group.

## Bot — anti-spam basics

```ts
import { chatAdminOnly } from "./middleware/admin";

// Captcha for new members
bot.on("chat_member", async (ctx) => {
  const update = ctx.chatMember;
  if (update.new_chat_member.status !== "member") return;
  if (update.old_chat_member.status === "member") return; // no transition

  // Restrict and send captcha
  await ctx.api.restrictChatMember(ctx.chat.id, update.new_chat_member.user.id, {
    can_send_messages: false,
  });
  const sent = await ctx.api.sendMessage(
    ctx.chat.id,
    `${update.new_chat_member.user.first_name}, prove you're human within 60s.`,
    {
      reply_markup: new InlineKeyboard().text("✅ I'm human", `verify:${update.new_chat_member.user.id}`),
    },
  );

  // Schedule kick via Cloudflare Queues / setTimeout in long-poll dev
  setTimeout(async () => {
    const m = await ctx.api.getChatMember(ctx.chat.id, update.new_chat_member.user.id);
    if (m.status === "restricted") {
      await ctx.api.banChatMember(ctx.chat.id, update.new_chat_member.user.id);
      await ctx.api.deleteMessage(ctx.chat.id, sent.message_id).catch(() => {});
    }
  }, 60_000);
});

bot.callbackQuery(/^verify:(\d+)$/, async (ctx) => {
  const userId = Number(ctx.match[1]);
  if (ctx.from!.id !== userId) {
    return ctx.answerCallbackQuery({ text: "Not your captcha.", show_alert: true });
  }
  await ctx.api.restrictChatMember(ctx.chat!.id, userId, {
    can_send_messages: true,
    can_send_media_messages: true,
  });
  await ctx.deleteMessage().catch(() => {});
  await ctx.answerCallbackQuery();
});
```

## Admin commands (group admins only)

```ts
bot.command("ban", chatAdminOnly(), async (ctx) => {
  const replyTo = ctx.message?.reply_to_message;
  if (!replyTo) return ctx.reply("Reply to a message to ban that user.");
  await ctx.api.banChatMember(ctx.chat!.id, replyTo.from!.id);
  await db.insert(modActions).values({
    chat_id: ctx.chat!.id,
    target_user_id: replyTo.from!.id,
    actor_user_id: ctx.from!.id,
    action: "ban",
    reason: ctx.match,
  });
  await ctx.reply("Banned.");
});

bot.command("warn", chatAdminOnly(), async (ctx) => {
  const replyTo = ctx.message?.reply_to_message;
  if (!replyTo) return;
  const count = await db.insert(warnings).values({
    chat_id: ctx.chat!.id,
    user_id: replyTo.from!.id,
    reason: ctx.match,
  }).returning();
  // Auto-ban after N warnings
  // ...
});
```

## Mini App — moderator queue

```tsx
// /api/mod/queue returns pending reports
const reports = useQueue();

<List>
  {reports.map(r => (
    <Section key={r.id}>
      <Cell subtitle={r.reason}>{r.message_preview}</Cell>
      <ButtonGroup>
        <Button onClick={() => act(r.id, "approve")}>Approve</Button>
        <Button mode="destructive" onClick={() => act(r.id, "ban")}>Ban</Button>
        <Button mode="plain" onClick={() => act(r.id, "ignore")}>Ignore</Button>
      </ButtonGroup>
    </Section>
  ))}
</List>
```

Gate `/api/mod/*` to verified admins:

```ts
app.use("/api/mod/*", telegramAuth(), async (c, next) => {
  const user = c.get("tgUser");
  // Check the user is admin in at least one group the bot is in
  const isMod = await db.query.modAdmins.findFirst({
    where: eq(modAdmins.user_id, user.id),
  });
  if (!isMod) return c.json({ error: "forbidden" }, 403);
  await next();
});
```

## DB additions

```ts
export const modActions = pgTable("mod_actions", {
  id: text("id").primaryKey(),
  chat_id: bigint("chat_id", { mode: "number" }).notNull(),
  target_user_id: bigint("target_user_id", { mode: "number" }).notNull(),
  actor_user_id: bigint("actor_user_id", { mode: "number" }).notNull(),
  action: text("action").notNull(), // ban, kick, mute, warn, unban
  reason: text("reason"),
  created_at: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const warnings = pgTable("warnings", { /* … */ });
export const reports = pgTable("reports", { /* … */ });
```

## Pitfalls
- **`chat_member` updates require `chat_member` in `allowed_updates`** —
  default config does NOT include it.
- **`setTimeout` in serverless** doesn't survive cold starts. Use
  Cloudflare Queues, scheduled triggers, or Durable Objects for delayed
  actions.
- **Privacy mode default** restricts what the bot sees in groups. Either
  disable it via BotFather or only act on commands and replies to the
  bot.
- **403 on banned users is normal** — wrap moderation actions in
  try/catch.

## Variants
- **Stars-gated entry** to premium groups: combine with `paywall.md`,
  add user to invite link only after `successful_payment`.
- **Reputation system:** every helpful answer → +1 to user; gate posting
  rights on rep score.
