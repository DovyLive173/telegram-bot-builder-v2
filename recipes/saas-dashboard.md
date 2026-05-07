# Recipe: SaaS Admin Dashboard / Control Panel

## When to use
Mini App as the control surface for an existing SaaS product — billing,
user management, analytics, notifications. The Mini App is a thin
client; your existing backend stays.

## Architecture
- Mini App authenticates via `initData`, swaps for SaaS JWT.
- Existing SaaS API consumed by the Mini App via that JWT.
- Bot handles notifications and quick commands.

## Auth bridge — initData → SaaS JWT

```ts
// Bot Worker: /api/auth issues your existing SaaS JWT after validating initData
app.post("/api/auth", telegramAuth({ expiresIn: 300 }), async (c) => {
  const user = c.get("tgUser");

  // Look up or create the SaaS user linked to this Telegram user
  const saasUser = await findOrCreateSaasUser({
    telegram_id: user.id,
    name: `${user.first_name} ${user.last_name ?? ""}`.trim(),
    username: user.username,
  });

  // Issue your SaaS JWT (HS256 with your existing secret)
  const jwt = sign(
    { sub: saasUser.id, kind: "tma" },
    c.env.SESSION_SECRET,
    { expiresIn: "30m" },
  );

  return c.json({ jwt, expires_in: 1800, user: saasUser });
});
```

## Mini App calls SaaS API directly

```tsx
// lib/api.ts — set VITE_USE_JWT=1 to enable swap
// (already in templates/miniapp/src/lib/api.ts)

// Now call your existing SaaS API:
const subscribers = await api<Subscriber[]>("GET", "/api/v1/subscribers");
```

## Native UI patterns

Use TelegramUI components for the dashboard:

```tsx
import { Section, Cell, IconButton, Tabbar } from "@telegram-apps/telegram-ui";

<Tabbar>
  <Tabbar.Item text="Stats" selected={tab === "stats"} onClick={() => setTab("stats")} />
  <Tabbar.Item text="Users" selected={tab === "users"} onClick={() => setTab("users")} />
  <Tabbar.Item text="Settings" selected={tab === "settings"} onClick={() => setTab("settings")} />
</Tabbar>
```

## Bot — push notifications

```ts
// On any SaaS event worth notifying
await bot.api.sendMessage(telegram_id, "🎉 New signup!", {
  reply_markup: new InlineKeyboard()
    .webApp("View dashboard", `${MINIAPP_URL}/users`),
});
```

## Pitfalls
- **Don't expose admin endpoints with just initData.** Combine with role
  check on the SaaS user record.
- **Rate-limit per SaaS user**, not per Telegram ID, if multiple
  Telegram users share one SaaS account.
- **CORS:** SaaS API must allow your Mini App origin; both the SaaS
  domain and the Mini App domain need the right `Access-Control-Allow-Origin`.

## Variants
- **Multi-tenant:** prefix all queries with `tenant_id`. Each Telegram
  user maps to a tenant via your linking step.
- **Read-only mode:** for stakeholders without edit permissions.
