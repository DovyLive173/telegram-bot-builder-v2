# templates/

Drop-in skeletons. Copy these literally; replace `{{placeholders}}`; run.
**Do NOT regenerate them from memory** — they encode subtle ordering and
configuration that's been validated in production.

## Inventory

```
templates/
├─ monorepo/         pnpm + Turborepo skeleton (root files)
├─ bot/              Cloudflare Worker + Hono + grammY (apps/bot)
├─ miniapp/          Vite + React + TS + @telegram-apps/sdk-react (apps/miniapp)
└─ db/               Drizzle schema + migrations (packages/db)
```

## Placeholders to substitute

The agent must replace these everywhere before deploying:

| Token | Value source |
|-------|--------------|
| `{{BOT_USERNAME}}` | From BotFather (e.g. `acme_store_bot`) |
| `{{BOT_DISPLAY_NAME}}` | From BotFather (e.g. `Acme Store Bot`) |
| `{{PROJECT_NAME}}` | Repo / package name (e.g. `acme-store`) |
| `{{MINIAPP_URL}}` | Deployed Mini App URL (e.g. `https://acme-store.pages.dev`) |
| `{{WEBHOOK_URL}}` | Deployed Worker URL (e.g. `https://acme-bot.workers.dev`) |
| `{{DEFAULT_LOCALE}}` | `"en"`, `"he"`, etc. |

Secrets (never substituted into source — set via `wrangler secret put`):
`BOT_TOKEN`, `BOT_INFO`, `WEBHOOK_SECRET`, `SESSION_SECRET`, `DATABASE_URL`.

## Order of operations

1. `cp -r templates/monorepo my-bot && cd my-bot`
2. `cp -r ../templates/bot apps/bot`
3. `cp -r ../templates/miniapp apps/miniapp`
4. `cp -r ../templates/db packages/db`
5. Substitute placeholders.
6. `pnpm install`.
7. Run the BotFather flow (`references/botfather-flow.md`).
8. Set secrets: `wrangler secret put BOT_TOKEN` etc.
9. `pnpm tsx scripts/setup-bot.ts` (sets name, description, commands).
10. `pnpm --filter miniapp build && wrangler pages deploy apps/miniapp/dist`.
11. `pnpm --filter bot deploy`.
12. `pnpm tsx scripts/set-webhook.ts`.
13. Test in Telegram.
