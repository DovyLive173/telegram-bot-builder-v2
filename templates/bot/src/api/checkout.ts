import { Hono } from "hono";
import { z } from "zod";
import { Bot } from "grammy";
import { rateLimit } from "../middleware/rate-limit";
import { telegramAuth } from "../middleware/auth";
import type { Env } from "../env";
import type { Variables } from "../middleware/auth";

export const checkoutRoute = new Hono<{ Bindings: Env; Variables: Variables }>();

const CheckoutSchema = z.object({
  sku: z.string().min(1).max(64).regex(/^[a-z0-9_-]+$/),
});

// Note the tighter expiresIn for payment endpoints (5 min vs 1 hour default)
checkoutRoute.use("*", telegramAuth({ expiresIn: 300 }));
checkoutRoute.use("*", rateLimit({ window: 60, max: 5, scope: "checkout" }));

checkoutRoute.post("/", async (c) => {
  const body = CheckoutSchema.safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ error: "bad_input" }, 400);

  const user = c.get("tgUser");

  // Look up the product (replace with real DB)
  const product = await getProduct(body.data.sku);
  if (!product) return c.json({ error: "not_found" }, 404);

  const bot = new Bot(c.env.BOT_TOKEN, { botInfo: JSON.parse(c.env.BOT_INFO) });

  const url = await bot.api.createInvoiceLink(
    product.title,
    product.description,
    JSON.stringify({ user_id: user.id, sku: body.data.sku, ts: Date.now() }),
    "", // provider_token: empty for Stars
    "XTR",
    [{ label: product.title, amount: product.stars }],
  );

  return c.json({ url });
});

async function getProduct(sku: string) {
  // Replace with DB query: db.query.products.findFirst({ where: eq(products.sku, sku) })
  const products: Record<string, { title: string; description: string; stars: number }> = {
    pro: { title: "Pro Plan", description: "All features unlocked", stars: 100 },
  };
  return products[sku] ?? null;
}
