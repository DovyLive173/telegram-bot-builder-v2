import type { MiddlewareHandler } from "hono";
import { validate, parse, type InitData } from "@telegram-apps/init-data-node/web";
import type { Env } from "../env";

export type Variables = {
  tgUser: NonNullable<InitData["user"]>;
  tgInit: InitData;
};

interface AuthOpts {
  /** seconds; 300 for payments, 3600 default, 86400 max */
  expiresIn?: number;
}

/**
 * Validates `Authorization: tma <raw>` per request. Use this as a Hono
 * middleware on every privileged route. After first auth, prefer issuing
 * a JWT to avoid re-validating initData on every call.
 */
export function telegramAuth(opts: AuthOpts = {}): MiddlewareHandler<{
  Bindings: Env;
  Variables: Variables;
}> {
  const expiresIn = opts.expiresIn ?? 3600;

  return async (c, next) => {
    const auth = c.req.header("Authorization") ?? "";
    if (!auth.startsWith("tma ")) {
      return c.json({ error: "missing_init_data" }, 401);
    }
    const initData = auth.slice(4);
    try {
      await validate(initData, c.env.BOT_TOKEN, { expiresIn });
      const parsed = parse(initData);
      if (!parsed.user) return c.json({ error: "no_user" }, 401);
      c.set("tgUser", parsed.user);
      c.set("tgInit", parsed);
      await next();
    } catch (e) {
      return c.json({ error: "invalid_init_data", reason: String(e) }, 401);
    }
  };
}
