import { Hono } from "hono";
import type { Env } from "../env";
import type { Variables } from "../middleware/auth";

export const meRoute = new Hono<{ Bindings: Env; Variables: Variables }>();

meRoute.get("/", (c) => {
  const user = c.get("tgUser");
  return c.json({
    id: user.id,
    first_name: user.first_name,
    last_name: user.last_name,
    username: user.username,
    language_code: user.language_code,
    is_premium: user.is_premium ?? false,
    photo_url: user.photo_url,
  });
});
