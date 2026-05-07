import type { MiddlewareHandler } from "hono";
import type { Env } from "../env";
import type { Variables } from "./auth";

interface RateLimitOpts {
  /** seconds */
  window: number;
  max: number;
  scope?: string;
}

/**
 * Token-bucket rate limit on Mini App API endpoints. Uses Cloudflare KV;
 * for finer granularity (per-second resolution) use Durable Objects or
 * Upstash Redis with INCR + EXPIRE.
 */
export function rateLimit(opts: RateLimitOpts): MiddlewareHandler<{
  Bindings: Env;
  Variables: Variables;
}> {
  return async (c, next) => {
    const userId = c.get("tgUser")?.id ?? c.req.header("CF-Connecting-IP") ?? "anon";
    const scope = opts.scope ?? c.req.path;
    const key = `rl:${scope}:${userId}`;

    const raw = await c.env.CACHE.get(key);
    const count = raw ? parseInt(raw, 10) + 1 : 1;
    await c.env.CACHE.put(key, String(count), { expirationTtl: opts.window });

    if (count > opts.max) {
      return c.json({ error: "rate_limited", retry_after: opts.window }, 429);
    }
    await next();
  };
}
