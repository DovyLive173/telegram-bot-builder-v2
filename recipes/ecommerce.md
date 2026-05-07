# Recipe: E-commerce + Stars Checkout

## When to use
Selling digital goods (themes, skins, ebooks, codes) or simple physical
goods inside Telegram with native payments. Catalog browsing in the Mini
App, checkout via Telegram Stars (XTR).

## Architecture
- **Bot:** `/start` opens Main Mini App; handles `pre_checkout_query`
  (within 10s) and `successful_payment` (idempotent on
  `telegram_payment_charge_id`); sends post-purchase confirmations.
- **Mini App:** Product grid → product detail → cart in `cloudStorage`
  (synced cross-device) → mainButton "Buy ⭐ N" → `invoice.open`.
- **Backend API:** `/api/products`, `/api/cart` (optional server-side),
  `/api/checkout` returns `{ url }` from `createInvoiceLink`.
- **DB:** `products` (sku, title, description, stars, image_url, stock),
  `payments` (idempotent), `users`.

## Bot side

```ts
// Already covered in templates/bot/src/handlers/payments.ts
// Key rule: pre_checkout MUST answer within 10s. Validate quickly:
bot.on("pre_checkout_query", async (ctx) => {
  const q = ctx.preCheckoutQuery!;
  const payload = JSON.parse(q.invoice_payload);
  const product = await db.query.products.findFirst({
    where: eq(products.sku, payload.sku),
  });
  if (!product || product.stars !== q.total_amount || product.stock <= 0) {
    return ctx.answerPreCheckoutQuery(false, "Item unavailable.");
  }
  await ctx.answerPreCheckoutQuery(true);
});
```

## Mini App side

```tsx
// Cart in cloudStorage — synced across devices
import { cloudStorage } from "@telegram-apps/sdk-react";

async function getCart(): Promise<CartItem[]> {
  if (!cloudStorage.getItem.isAvailable()) return JSON.parse(localStorage.getItem("cart") ?? "[]");
  const raw = await cloudStorage.getItem("cart");
  return raw ? JSON.parse(raw) : [];
}

async function setCart(items: CartItem[]) {
  const json = JSON.stringify(items);
  if (cloudStorage.setItem.isAvailable()) await cloudStorage.setItem("cart", json);
  else localStorage.setItem("cart", json);
}
```

```tsx
// Cart MainButton drives checkout
const cart = useCart();
const total = cart.reduce((s, i) => s + i.stars * i.qty, 0);

useMainButton(cart.length > 0 ? {
  text: `Buy · ⭐ ${total}`,
  onClick: async () => {
    const { url } = await api<{url:string}>("POST", "/api/checkout", { items: cart });
    const status = await invoice.open(url, "url");
    if (status === "paid") {
      hapticFeedback.notificationOccurred("success");
      await setCart([]);
      navigate("/orders");
    }
  },
} : null);
```

## DB additions

```ts
export const products = pgTable("products", {
  sku: text("sku").primaryKey(),
  title: text("title").notNull(),
  description: text("description").notNull(),
  stars: integer("stars").notNull(),
  image_url: text("image_url"),
  stock: integer("stock").default(-1).notNull(), // -1 = unlimited
  is_active: boolean("is_active").default(true).notNull(),
});
```

For multi-item carts, store `items: jsonb` on payments and process each
SKU on `successful_payment`.

## Pitfalls
- **Multi-use invoice URL** can be paid by multiple users. Encode
  `user_id` in `payload` and dedup by `(user_id, charge_id)`.
- **Don't decrement stock in `pre_checkout_query`** — payment may still
  fail. Decrement on `successful_payment` inside the same transaction
  as the idempotent insert.
- **Cart in `cloudStorage`** is per-user but limited (1024 keys, 4096
  chars/value). For large carts, store cart_id in cloudStorage and
  contents in DB.

## Variants
- **Subscriptions/loyalty:** combine with `paywall.md`.
- **Physical goods:** add a shipping address step with
  `request_contact` + `request_location` and use a classic Bot Payments
  provider (Stripe etc.) instead of Stars.
- **Discount codes:** apply server-side in `createInvoiceLink`'s prices
  (negative line item, Telegram allows it).
