# Recipe: Subscription Paywall

## When to use
Premium features, gated content, recurring revenue. Stars subscriptions
are 30-day fixed period (Telegram requirement).

## Architecture
- **Bot:** subscription middleware gates premium commands; renewal
  handler extends `paid_until` on every successful_payment redelivery
  (since Telegram fires it again each renewal).
- **Mini App:** show subscription status; offer cancel/restore.
- **Backend:** `/api/subscriptions` to check status; `/api/subscriptions/cancel`
  to soft-cancel.

## Backend — invoice creation

```ts
const url = await bot.api.createInvoiceLink(
  "Pro Monthly",
  "All features, all month.",
  JSON.stringify({ user_id, plan: "pro_monthly" }),
  "",
  "XTR",
  [{ label: "Pro Monthly", amount: 500 }],
  { subscription_period: 2592000 }, // 30 days, the only allowed value
);
```

## Renewal handling — extend paid_until

```ts
bot.on(":successful_payment", async (ctx) => {
  const sp = ctx.message!.successful_payment!;
  const payload = JSON.parse(sp.invoice_payload);
  if (!payload.plan) return; // not a subscription

  // First payment OR renewal — Telegram redelivers with the SAME charge_id
  await db.insert(subscriptions).values({
    charge_id: sp.telegram_payment_charge_id,
    user_id: payload.user_id,
    plan: payload.plan,
    paid_until: new Date(Date.now() + 30 * 86400_000),
    is_active: true,
    is_canceled: false,
  }).onConflictDoUpdate({
    target: subscriptions.charge_id,
    set: {
      paid_until: sql`subscriptions.paid_until + interval '30 days'`,
      is_active: true,
    },
  });
});
```

## Bot — gate premium commands

```ts
import { requireSubscription } from "./middleware/subscription";

bot.command("premium_feature", requireSubscription, async (ctx) => {
  await ctx.reply("Welcome to the Pro feature!");
});
```

```ts
// middleware/subscription.ts
export const requireSubscription: Middleware<MyContext> = async (ctx, next) => {
  const sub = await db.query.subscriptions.findFirst({
    where: and(
      eq(subscriptions.user_id, ctx.from!.id),
      eq(subscriptions.is_active, true),
      gt(subscriptions.paid_until, new Date()),
    ),
  });
  if (!sub) {
    await ctx.reply("Pro required. Use /pay to upgrade.");
    return;
  }
  await next();
};
```

## Cancel / restore

```ts
// Mini App calls /api/subscriptions/cancel
app.post("/api/subscriptions/cancel", telegramAuth({ expiresIn: 300 }), async (c) => {
  const user = c.get("tgUser");
  const sub = await getActiveSub(user.id);
  if (!sub) return c.json({ error: "no_active_sub" }, 404);

  // Telegram-level cancel — user keeps access until paid_until
  const bot = new Bot(c.env.BOT_TOKEN, { botInfo: JSON.parse(c.env.BOT_INFO) });
  await bot.api.editUserStarSubscription(user.id, sub.charge_id, { is_canceled: true });

  // Mark in our DB too
  await db.update(subscriptions).set({ is_canceled: true })
    .where(eq(subscriptions.charge_id, sub.charge_id));

  return c.json({ ok: true });
});
```

## Pitfalls
- **`subscription_period` must be 2592000 exactly.** Other values rejected.
- **Renewals fire `successful_payment` again** with the same `charge_id`.
  Idempotent upsert that extends `paid_until` by 30 days.
- **Failed renewal (insufficient stars):** Telegram does NOT retry.
  Don't dunning-email; let `paid_until` lapse and gate naturally.
- **Multiple concurrent subs per user:** allowed. Don't dedup by user_id;
  store each `charge_id`.
- **Refunding the latest charge** does NOT cancel future renewals. Pair
  refund with `editUserStarSubscription({ is_canceled: true })`.

## Variants
- **Tiered:** different plans with different prices and feature sets.
  Encode `plan` in payload and gate features per-tier.
- **Trial:** grant 7-day free entitlement on `/start`; mark `trial_used`.
- **Family/team:** parent subscription with `seats` count; share via
  invite link.
