import type { Middleware } from "grammy";
import type { MyContext } from "../context";

const ADMIN_IDS: ReadonlySet<number> = new Set([
  // Replace with your real admin user IDs
]);

/** Gate handlers behind admin status. Use as middleware on /admin* commands. */
export const adminOnly: Middleware<MyContext> = async (ctx, next) => {
  if (!ctx.from || !ADMIN_IDS.has(ctx.from.id)) {
    return; // silently drop — don't reveal that admin commands exist
  }
  await next();
};

/** Gate by group/channel admin role (live check). */
export function chatAdminOnly(): Middleware<MyContext> {
  return async (ctx, next) => {
    if (!ctx.chat || !ctx.from) return;
    const m = await ctx.api.getChatMember(ctx.chat.id, ctx.from.id);
    if (m.status === "creator" || m.status === "administrator") {
      await next();
    }
  };
}
