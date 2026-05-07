/// <reference types="@cloudflare/workers-types" />

export interface Env {
  // Secrets
  BOT_TOKEN: string;
  BOT_INFO: string; // JSON of getMe()
  WEBHOOK_SECRET: string;
  SESSION_SECRET: string;
  DATABASE_URL: string;
  SENTRY_DSN_BOT?: string;
  UPSTASH_REDIS_REST_URL?: string;
  UPSTASH_REDIS_REST_TOKEN?: string;

  // Vars
  BOT_USERNAME: string;

  // Bindings
  SESSIONS: KVNamespace;
  CACHE: KVNamespace;
}
