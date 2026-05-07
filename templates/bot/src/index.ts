import { Hono } from "hono";
import { cors } from "hono/cors";
import { webhookCallback } from "grammy";

import { createBot } from "./bot";
import { telegramAuth } from "./middleware/auth";
import { rateLimit } from "./middleware/rate-limit";
import { meRoute } from "./api/me";
import { checkoutRoute } from "./api/checkout";
import type { Env } from "./env";

const app = new Hono<{ Bindings: Env }>();

// CORS for Mini App API calls
app.use("/api/*", async (c, next) => {
  return cors({
    origin: ["{{MINIAPP_URL}}"],
    allowMethods: ["GET", "POST", "PATCH", "DELETE"],
    allowHeaders: ["Content-Type", "Authorization"],
    credentials: false,
    maxAge: 600,
  })(c, next);
});

// ─── Webhook ────────────────────────────────────────────────────────
// Random path component + secret_token header. Both must match.
app.post("/webhook/:secret", async (c) => {
  if (c.req.param("secret") !== c.env.WEBHOOK_SECRET) {
    return c.text("forbidden", 403);
  }
  const bot = createBot({
    token: c.env.BOT_TOKEN,
    botInfo: JSON.parse(c.env.BOT_INFO),
    env: c.env,
  });
  return webhookCallback(bot, "hono", { secretToken: c.env.WEBHOOK_SECRET })(c);
});

// ─── Health check ───────────────────────────────────────────────────
app.get("/healthz", (c) => c.json({ ok: true }));

// ─── Mini App API ───────────────────────────────────────────────────
// Auth gates every /api/* route except /api/auth itself
app.use("/api/*", telegramAuth({ expiresIn: 3600 }));

app.route("/api/me", meRoute);
app.route("/api/checkout", checkoutRoute);

export default app;
