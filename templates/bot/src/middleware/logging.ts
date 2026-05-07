import type { Middleware } from "grammy";
import type { MyContext } from "../context";

/**
 * Lightweight request log. Mask user IDs (last 4 digits) and never log
 * message text (PII). Add Sentry breadcrumbs here if you wire Sentry.
 */
export const logging: Middleware<MyContext> = async (ctx, next) => {
  const start = Date.now();
  const uid = ctx.from?.id;
  const masked = uid ? `…${String(uid).slice(-4)}` : "anon";
  const update = ctx.update;
  const kind = Object.keys(update).filter((k) => k !== "update_id")[0] ?? "unknown";
  try {
    await next();
    console.log(JSON.stringify({
      level: "info",
      uid: masked,
      kind,
      ms: Date.now() - start,
      update_id: update.update_id,
    }));
  } catch (err) {
    console.error(JSON.stringify({
      level: "error",
      uid: masked,
      kind,
      ms: Date.now() - start,
      update_id: update.update_id,
      err: err instanceof Error ? err.message : String(err),
    }));
    throw err;
  }
};
