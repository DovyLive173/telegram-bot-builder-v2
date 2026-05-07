import type { Middleware } from "grammy";
import type { MyContext } from "../context";

/**
 * Gate features behind an active subscription (paid_until > now).
 * Replace the stub with a real DB lookup.
 */
export const requireSubscription: Middleware<MyContext> = async (ctx, next) => {
  if (!ctx.from) return;
  const sub = await getActiveSubscription(ctx.from.id);
  if (!sub || sub.paid_until < new Date()) {
    await ctx.reply("This feature requires a Pro subscription. /pay to upgrade.");
    return;
  }
  await next();
};

async function getActiveSubscription(_userId: number): Promise<{ paid_until: Date } | null> {
  // Replace with: db.query.subscriptions.findFirst({ where: ... })
  return null;
}
