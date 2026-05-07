# Recipe: Referral / Affiliate

## When to use
Reward existing users for bringing new ones; viral loops; affiliate
commissions on Stars purchases.

## Architecture
- Each user has a unique `ref_code` (short, opaque).
- Share URL: `https://t.me/<bot>/<app>?startapp=ref_<code>`.
- New user opens → `tgWebAppStartParam = "ref_<code>"` → backend
  attributes idempotently (first wins).
- On purchase, look up the referrer and credit commission.

## Generate ref codes

```ts
import { customAlphabet } from "nanoid";
const code = customAlphabet("23456789ABCDEFGHJKLMNPQRSTUVWXYZ", 8); // no 0/O/1/I

await db.insert(refCodes).values({ user_id, code: code() });
```

## Mini App — capture on first launch

```tsx
import { useEffect } from "react";
import { useStartParam } from "./hooks/useTelegramUser";
import { api } from "./lib/api";

export function useReferralAttribution() {
  const startParam = useStartParam();
  useEffect(() => {
    if (!startParam?.startsWith("ref_")) return;
    api("POST", "/api/attribute", { ref_code: startParam.slice(4) }).catch(() => {});
  }, [startParam]);
}
```

## Backend — idempotent attribution

```ts
app.post("/api/attribute", telegramAuth(), async (c) => {
  const user = c.get("tgUser");
  const { ref_code } = await c.req.json();

  // First-touch attribution — never overwrite
  await db.insert(referrals).values({
    user_id: user.id,
    ref_code,
  }).onConflictDoNothing({ target: referrals.user_id });

  return c.json({ ok: true });
});
```

## Commission on purchase

```ts
bot.on(":successful_payment", async (ctx) => {
  const sp = ctx.message!.successful_payment!;
  const payload = JSON.parse(sp.invoice_payload);

  // Idempotent payment insert (as before)
  const inserted = await recordPayment(...);
  if (!inserted) return;

  // Look up referrer
  const ref = await db.query.referrals.findFirst({
    where: eq(referrals.user_id, payload.user_id),
  });
  if (!ref) return;

  // Find the referrer's user_id from ref_code
  const referrer = await db.query.refCodes.findFirst({
    where: eq(refCodes.code, ref.ref_code),
  });
  if (!referrer || referrer.user_id === payload.user_id) return; // no self-refer

  // Credit commission (e.g. 10% of stars)
  const commission = Math.floor(sp.total_amount * 0.10);
  await db.insert(commissions).values({
    referrer_user_id: referrer.user_id,
    referee_user_id: payload.user_id,
    payment_charge_id: sp.telegram_payment_charge_id,
    stars: commission,
  });

  // Notify referrer (catch 403 — they might have blocked us)
  try {
    await ctx.api.sendMessage(
      referrer.user_id,
      `🎉 You earned ${commission} ⭐ from a referral!`,
    );
  } catch { /* user blocked bot */ }
});
```

## DB additions

```ts
export const refCodes = pgTable("ref_codes", {
  user_id: bigint("user_id", { mode: "number" }).primaryKey(),
  code: text("code").notNull().unique(),
  created_at: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const commissions = pgTable("commissions", {
  id: text("id").primaryKey(), // uuid
  referrer_user_id: bigint("referrer_user_id", { mode: "number" }).notNull(),
  referee_user_id: bigint("referee_user_id", { mode: "number" }).notNull(),
  payment_charge_id: text("payment_charge_id").notNull(),
  stars: integer("stars").notNull(),
  paid_out_at: timestamp("paid_out_at", { withTimezone: true }),
  created_at: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});
```

## Sharing UX in Mini App

```tsx
import { shareURL } from "@telegram-apps/sdk-react";

async function shareRef() {
  const { ref_url } = await api<{ ref_url: string }>("GET", "/api/me/ref-url");
  if (shareURL.isAvailable()) {
    shareURL(ref_url, "Join me on this bot!");
  } else {
    await navigator.clipboard.writeText(ref_url);
    alert("Link copied!");
  }
}
```

## Pitfalls
- **Self-refer:** check `referrer.user_id !== payload.user_id`.
- **Multi-account abuse:** consider a minimum spend threshold before
  paying commission.
- **`ref_code` chars:** `?startapp=` only allows `[A-Za-z0-9_-]`. Use
  base64url or a custom alphabet (no `=` `+` `/`).
- **Use Telegram's native affiliate program** (launched late 2024) for
  Mini App Store-listed apps — it handles commission accounting at the
  platform level.
