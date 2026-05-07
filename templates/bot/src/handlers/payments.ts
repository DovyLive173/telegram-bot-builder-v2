import type { Context } from "grammy";
import type { MyContext } from "../context";

/**
 * pre_checkout_query: MUST answer within 10 seconds. Always answer
 * immediately, even on failure — never let it time out.
 */
export async function handlePreCheckout(ctx: Context) {
  try {
    const q = ctx.preCheckoutQuery!;
    const payload = JSON.parse(q.invoice_payload);

    // Validate fast: product exists, price unchanged, user is allowed.
    // Fail closed: only OK if everything checks out.
    const product = await getProduct(payload.sku);
    if (!product) {
      return ctx.answerPreCheckoutQuery(false, "Item no longer available.");
    }
    if (product.stars !== q.total_amount) {
      return ctx.answerPreCheckoutQuery(false, "Price changed. Please retry.");
    }

    await ctx.answerPreCheckoutQuery(true);
  } catch (e) {
    console.error("pre_checkout_query failed", e);
    try {
      await ctx.answerPreCheckoutQuery(false, "Internal error. Please contact support.");
    } catch {}
  }
}

/**
 * successful_payment: MUST be idempotent on telegram_payment_charge_id.
 * Telegram may redeliver this on network errors.
 */
export async function handleSuccessfulPayment(ctx: MyContext) {
  const sp = ctx.message?.successful_payment;
  if (!sp) return;

  let payload: { user_id: number; sku: string };
  try {
    payload = JSON.parse(sp.invoice_payload);
  } catch {
    console.error("invalid invoice_payload", sp.invoice_payload);
    return;
  }

  // Idempotent insert: unique constraint on charge_id; conflicts → noop
  const inserted = await recordPayment({
    charge_id: sp.telegram_payment_charge_id,
    provider_charge_id: sp.provider_payment_charge_id ?? null,
    user_id: payload.user_id,
    sku: payload.sku,
    stars: sp.total_amount,
    currency: sp.currency,
  });

  if (!inserted) {
    // Already processed (redelivery). Do nothing.
    return;
  }

  await fulfillEntitlement(payload.user_id, payload.sku);
  await ctx.reply("✅ Thank you! Your purchase is confirmed.");
}

// ─── Stubs for the agent to wire to its DB ───────────────────────

async function getProduct(sku: string): Promise<{ stars: number } | null> {
  return { stars: 100 }; // replace with DB lookup
}

async function recordPayment(p: {
  charge_id: string;
  provider_charge_id: string | null;
  user_id: number;
  sku: string;
  stars: number;
  currency: string;
}): Promise<boolean> {
  // Replace with:
  //   await db.insert(payments).values(p)
  //     .onConflictDoNothing({ target: payments.charge_id });
  // Return true if a new row was inserted, false if conflict.
  return true;
}

async function fulfillEntitlement(userId: number, sku: string) {
  // Replace with your business logic: grant feature, extend subscription, etc.
}
