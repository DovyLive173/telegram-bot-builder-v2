# references/stars-payments.md — Telegram Stars (XTR) Payments

For digital goods inside bots and Mini Apps, Telegram **requires** Stars
(XTR currency). Classic providers (Stripe etc.) are for physical goods
and out of scope for most use cases this skill targets.

> Verified against https://core.telegram.org/api/stars and Bot API 9.6.

---

## 1. The full flow at a glance

```
[Mini App]                  [Backend / Bot]            [Telegram]
    |                              |                       |
    | POST /api/checkout           |                       |
    |----------------------------->|                       |
    |                              | createInvoiceLink     |
    |                              |---------------------->|
    |                              |<- invoice URL --------|
    |<- invoice URL ---------------|                       |
    | openInvoice(url, cb)         |                       |
    |----------------------------------------------------->|
    |                              |                       |
    |                              | pre_checkout_query    |
    |                              |<----------------------|
    |                              | answerPreCheckoutQuery|
    |                              | (ok=true) within 10s  |
    |                              |---------------------->|
    |                              |                       |
    |                              | successful_payment    |
    |                              |<----------------------|
    |                              | persist + fulfill     |
    |                              | (idempotent on        |
    |                              | telegram_payment_charge_id) |
    |                              |                       |
    | callback(status="paid")      |                       |
    |<-----------------------------------------------------|
```

**Critical:**
- **`answerPreCheckoutQuery` MUST be called within 10 seconds.** Telegram
  cancels the payment if you miss this. Always answer immediately, even
  if you need a longer fulfillment task.
- **Fulfilment must be idempotent on `telegram_payment_charge_id`.** It's
  the only refund key, and Telegram may redeliver `successful_payment` on
  network glitches.
- **Multi-use invoices can be paid by multiple users.** Only mark "fulfilled"
  on a per-user-per-charge basis, not per-invoice.

---

## 2. One-time payment

### Backend — create the invoice

```ts
// apps/bot/src/routes/checkout.ts
import { Hono } from "hono";
import { telegramAuth } from "../middleware/auth";

const app = new Hono();

app.post("/api/checkout", telegramAuth({ expiresIn: 300 }), async (c) => {
  const user = c.get("tgUser");
  const { sku } = await c.req.json();
  const product = await db.query.products.findFirst({ where: eq(products.sku, sku) });
  if (!product) return c.json({ error: "not_found" }, 404);

  const url = await bot.api.createInvoiceLink({
    title: product.title,
    description: product.description,
    payload: JSON.stringify({ user_id: user.id, sku, ts: Date.now() }),
    currency: "XTR",
    provider_token: "",                           // empty for Stars
    prices: [{ label: product.title, amount: product.stars }],
  });
  return c.json({ url });
});
```

### Mini App — open the invoice

```tsx
import { invoice, hapticFeedback } from "@telegram-apps/sdk-react";
import { api } from "@/lib/api";

async function buy(sku: string) {
  const { url } = await api<{ url: string }>("POST", "/api/checkout", { sku });

  if (!invoice.open.isAvailable()) {
    alert("Update Telegram to make purchases.");
    return;
  }

  const status = await invoice.open(url, "url");
  if (status === "paid") {
    hapticFeedback.notificationOccurred("success");
    await refreshEntitlements();
  } else if (status === "failed") {
    hapticFeedback.notificationOccurred("error");
    alert("Payment failed. Please try again.");
  }
  // "cancelled" and "pending" are silent
}
```

### Bot — answer pre-checkout (within 10s)

```ts
// apps/bot/src/handlers/payments.ts
bot.on("pre_checkout_query", async (ctx) => {
  try {
    const { user_id, sku } = JSON.parse(ctx.preCheckoutQuery.invoice_payload);

    // Validate everything you need to validate BEFORE answering
    const product = await db.query.products.findFirst({ where: eq(products.sku, sku) });
    if (!product) {
      return ctx.answerPreCheckoutQuery(false, "Item no longer available.");
    }
    if (product.stars !== ctx.preCheckoutQuery.total_amount) {
      return ctx.answerPreCheckoutQuery(false, "Price changed. Please retry.");
    }

    await ctx.answerPreCheckoutQuery(true);
  } catch (e) {
    console.error("pre_checkout_query", e);
    await ctx.answerPreCheckoutQuery(false, "Internal error. Please contact support.");
  }
});
```

### Bot — fulfil on success

```ts
bot.on(":successful_payment", async (ctx) => {
  const sp = ctx.message!.successful_payment!;
  const { user_id, sku } = JSON.parse(sp.invoice_payload);

  // IDEMPOTENT: unique constraint on telegram_payment_charge_id
  try {
    await db.insert(payments).values({
      charge_id: sp.telegram_payment_charge_id,
      provider_charge_id: sp.provider_payment_charge_id ?? null,
      user_id,
      sku,
      stars: sp.total_amount,
      currency: sp.currency,                  // "XTR"
      created_at: new Date(),
    }).onConflictDoNothing({ target: payments.charge_id });
  } catch (e) {
    console.error("payment write failed", e);
    await ctx.reply("⚠️ Your payment succeeded but we hit a snag recording it. Contact support with code: " + sp.telegram_payment_charge_id);
    return;
  }

  await fulfillEntitlement(user_id, sku);
  await ctx.reply("✅ Thank you! Your purchase is confirmed.");
});
```

### DB schema

```ts
// packages/db/schema.ts
export const payments = pgTable("payments", {
  charge_id: text("charge_id").primaryKey(),               // telegram_payment_charge_id
  provider_charge_id: text("provider_charge_id"),
  user_id: bigint("user_id", { mode: "number" }).notNull(),
  sku: text("sku").notNull(),
  stars: integer("stars").notNull(),
  currency: text("currency").notNull(),
  refunded_at: timestamp("refunded_at"),
  created_at: timestamp("created_at").notNull().defaultNow(),
});
```

---

## 3. Subscriptions (recurring)

Add `subscription_period` to `createInvoiceLink`. **The only allowed value
is `2592000` (30 days).** Telegram handles renewal; your bot only needs to
honour the `paid_until` and respond to cancellations.

```ts
const url = await bot.api.createInvoiceLink({
  title: "Pro Monthly",
  description: "All features, all month.",
  payload: JSON.stringify({ user_id, plan: "pro_monthly" }),
  currency: "XTR",
  provider_token: "",
  prices: [{ label: "Pro Monthly", amount: 500 }],
  subscription_period: 2592000,   // 30 days, the only allowed value
});
```

On `successful_payment`, store the subscription:

```ts
await db.insert(subscriptions).values({
  charge_id: sp.telegram_payment_charge_id,
  user_id,
  plan: "pro_monthly",
  paid_until: new Date(Date.now() + 30 * 86400_000),
  is_active: true,
  is_canceled: false,
}).onConflictDoUpdate({
  target: subscriptions.charge_id,
  set: { paid_until: sql`paid_until + interval '30 days'`, is_active: true },
});
```

### Cancel / uncancel a subscription

```ts
// User soft-cancels (still active until period end)
await bot.api.editUserStarSubscription(user_id, charge_id, { is_canceled: true });

// User reactivates within the active period
await bot.api.editUserStarSubscription(user_id, charge_id, { is_canceled: false });
```

### Telegram-driven events you must handle

Telegram sends `successful_payment` again at each renewal — your handler
must be idempotent and extend `paid_until` by 30 days each time.

If renewal fails (user has insufficient Stars), Telegram does NOT retry;
the user must manually resubscribe. Don't dunning-email — Telegram
surfaces this in their UI. Just check `paid_until` to gate features.

### Multiple concurrent subscriptions

A user can have multiple active subscriptions (e.g., Pro + Add-on Pack).
Don't dedup by user; store each `charge_id` separately.

---

## 4. Refunds

Available for ~21 days post-purchase (Telegram's policy).

```ts
// Refund command (admin only)
bot.command("refund", isAdmin, async (ctx) => {
  const chargeId = ctx.match.trim();
  const payment = await db.query.payments.findFirst({ where: eq(payments.charge_id, chargeId) });
  if (!payment) return ctx.reply("Charge not found.");
  if (payment.refunded_at) return ctx.reply("Already refunded.");

  await ctx.api.refundStarPayment(payment.user_id, chargeId);
  await db.update(payments).set({ refunded_at: new Date() }).where(eq(payments.charge_id, chargeId));
  await revokeEntitlement(payment.user_id, payment.sku);
  await ctx.reply(`✅ Refunded ${payment.stars} ⭐ to user ${payment.user_id}`);
});
```

For subscriptions, refunding the latest charge does NOT cancel future
renewals — call `editUserStarSubscription({ is_canceled: true })` first.

---

## 5. Audit & reconciliation

```ts
// List recent star transactions for the bot
const txs = await bot.api.getStarTransactions({ offset: 0, limit: 100 });
// txs.transactions: { id, amount, date, source?: { type, user? }, receiver?: { type, user? } }
```

Use this for monthly reconciliation against your `payments` table. Any
transaction in Telegram's view but missing from yours is a webhook miss
(or a successful_payment your handler crashed on).

---

## 6. UX patterns

### Pricing display

Render Star prices using the ⭐ emoji. Don't try to convert to USD — Star
exchange rates fluctuate and Telegram's UI always shows Stars to the user
anyway.

```tsx
<div className="text-xl font-bold">
  {product.stars} <span className="opacity-70">⭐</span>
</div>
```

### Pre-purchase preview

Show a clear summary BEFORE opening the invoice:
- Product title, description, price.
- "You'll be redirected to Telegram's payment screen."
- A clear "Buy" `mainButton` that calls `invoice.open()`.

### Post-purchase

Use `hapticFeedback.notificationOccurred("success")`. Show a thank-you
state with the entitlement explicitly visible (e.g., "Pro plan active
until April 30").

### Subscription cancellation in the Mini App

```tsx
import { popup } from "@telegram-apps/sdk-react";

async function cancelSub() {
  const id = await popup.open({
    title: "Cancel subscription?",
    message: "You'll keep access until the end of the current period.",
    buttons: [
      { id: "cancel", type: "cancel" },
      { id: "confirm", type: "destructive", text: "Cancel subscription" },
    ],
  });
  if (id === "confirm") {
    await api("POST", "/api/subscriptions/cancel");
    hapticFeedback.notificationOccurred("warning");
  }
}
```

---

## 7. Affiliate / referral patterns

Pass a referrer code via `start_param`:

```
t.me/<bot>/<app>?startapp=ref_abc123
```

In the Mini App:

```tsx
import { retrieveLaunchParams } from "@telegram-apps/sdk-react";

const lp = retrieveLaunchParams();
const start = lp.tgWebAppStartParam;
if (start?.startsWith("ref_")) {
  await api("POST", "/api/attribute", { ref_code: start.slice(4) });
}
```

Backend attribution (idempotent — only first conversion counts):

```ts
app.post("/api/attribute", telegramAuth(), async (c) => {
  const user = c.get("tgUser");
  const { ref_code } = await c.req.json();

  // Only attribute on first contact; never overwrite
  await db.insert(referrals).values({
    user_id: user.id,
    ref_code,
    attributed_at: new Date(),
  }).onConflictDoNothing({ target: referrals.user_id });

  return c.json({ ok: true });
});
```

On `successful_payment`, look up the referrer and credit Stars
commission via `bot.api.sendStars` or the affiliate program (Telegram
launched native affiliate APIs in late 2024).

---

## 8. Common payment pitfalls

1. **Missing the 10-second `pre_checkout_query` deadline.** Always answer
   immediately. Move heavy validation to `successful_payment`.
2. **Non-idempotent fulfilment.** Telegram redelivers
   `successful_payment` on network errors. Idempotent on
   `telegram_payment_charge_id`.
3. **Rejecting `pre_checkout_query` too aggressively.** If you `false`,
   the user sees a hard error. Only reject if fulfilment is genuinely
   impossible (item gone, price changed).
4. **Ignoring `provider_payment_charge_id`.** For Stars it may be empty;
   for classic providers it's the only refund key on the provider's side.
5. **Hardcoding currency check.** Always verify `successful_payment.currency
   === "XTR"` before treating it as a Stars payment.
6. **Storing the invoice URL as the dedup key.** It's not unique enough;
   multi-use invoices reuse URLs. Use `telegram_payment_charge_id`.
7. **Forgetting `subscription_period` is fixed.** `2592000` is the only
   allowed value as of April 2026.
8. **Not handling renewal `successful_payment`.** Each renewal fires the
   same handler. Idempotency matters more than ever.
9. **Logging the full payment object.** Contains user names; redact PII.
10. **Refunding without revoking.** Always pair `refundStarPayment` with
    your in-app entitlement revocation.

---

## 9. Where to look when stuck

- Telegram Stars API: https://core.telegram.org/api/stars
- Bot Payments API: https://core.telegram.org/bots/payments
- Sending invoices: https://core.telegram.org/bots/api#sendinvoice
- `createInvoiceLink`: https://core.telegram.org/bots/api#createinvoicelink
- `refundStarPayment`: https://core.telegram.org/bots/api#refundstarpayment
- `editUserStarSubscription`: https://core.telegram.org/bots/api#edituserstarsubscription
