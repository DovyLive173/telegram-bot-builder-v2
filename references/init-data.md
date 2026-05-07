# references/init-data.md — initData Validation in Depth

The complete validation surface. **Use `@telegram-apps/init-data-node` v2
in production.** This document explains the algorithms so an agent can
audit, debug, or implement from scratch when needed.

---

## 1. What `initData` is

A URL-encoded query string Telegram passes to your Mini App. It contains:

| Field | Type | Notes |
|-------|------|-------|
| `user` | JSON | `{id, first_name, last_name?, username?, language_code?, is_premium?, photo_url?, allows_write_to_pm?, added_to_attachment_menu?}` |
| `query_id` | string | For `answerWebAppQuery` (inline/menu launches). |
| `chat_type` | string | `"sender"\|"private"\|"group"\|"supergroup"\|"channel"`. |
| `chat_instance` | string | Unique chat identifier, for shared sessions. |
| `start_param` | string | Value of `?startapp=...`. |
| `auth_date` | int (unix) | When Telegram issued the data. **Validate freshness.** |
| `hash` | hex | HMAC-SHA256 signature (standard validation). |
| `signature` | base64url | Ed25519 signature (Bot API 8.0+, third-party validation). |
| `receiver` | JSON | Other chat partner (attachment menu launches). |
| `chat` | JSON | Chat object (attachment menu / shared sessions). |
| `can_send_after` | int | Seconds until bot may send another message. |

**Always send the raw string** to the backend. Decoding once changes the
signature; decoding twice corrupts characters in `user.first_name`. The
canonical pattern:

```ts
// frontend
fetch("/api/me", {
  headers: { Authorization: "tma " + initDataRaw },
});
```

```ts
// backend
const auth = req.headers.authorization;
if (!auth?.startsWith("tma ")) reject();
const initData = auth.slice(4); // raw, unmodified
```

---

## 2. Validation algorithm — Standard (HMAC-SHA256)

You hold the bot token. This is the default path.

1. Parse the query string into key-value pairs (use `URLSearchParams`,
   never manual splitting — `+` and `%` would be corrupted).
2. Extract and remove `hash` from the working set. Memoise it.
3. Sort remaining keys **alphabetically**.
4. Build the data-check-string: `key1=value1\nkey2=value2\n...` joined by
   `\n` (LF, 0x0A — never `\r\n`).
5. Compute `secret_key = HMAC_SHA256(key="WebAppData", msg=BOT_TOKEN)`.
6. Compute `expected = hex(HMAC_SHA256(key=secret_key, msg=data_check_string))`.
7. Constant-time compare `expected` to the received `hash`.
8. Verify `auth_date` is within freshness window.

Pass: data is authentic. Trust `user`, `query_id`, etc.

### Reference Node implementation (zero-deps)

```ts
import { createHmac, timingSafeEqual } from "node:crypto";

export function validateInitData(initData: string, botToken: string, maxAgeSec = 3600) {
  const params = new URLSearchParams(initData);
  const receivedHash = params.get("hash");
  if (!receivedHash) throw new Error("missing hash");

  const entries: [string, string][] = [];
  for (const [k, v] of params) if (k !== "hash") entries.push([k, v]);
  entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const dcs = entries.map(([k, v]) => `${k}=${v}`).join("\n");

  const secret = createHmac("sha256", "WebAppData").update(botToken).digest();
  const expectedHex = createHmac("sha256", secret).update(dcs).digest("hex");

  const a = Buffer.from(expectedHex, "hex");
  const b = Buffer.from(receivedHash, "hex");
  if (a.length !== b.length || !timingSafeEqual(a, b)) throw new Error("bad signature");

  const authDate = Number(params.get("auth_date"));
  if (!Number.isFinite(authDate)) throw new Error("missing auth_date");
  if (Date.now() / 1000 - authDate > maxAgeSec) throw new Error("expired");

  return Object.fromEntries(entries);
}
```

### Recommended: `@telegram-apps/init-data-node`

```ts
import { validate, parse } from "@telegram-apps/init-data-node";

validate(initData, BOT_TOKEN, { expiresIn: 3600 });
const data = parse(initData);
// data.user.id, data.queryId, data.startParam, …
```

The library handles edge cases: optional fields, percent-decoded special
characters, base64url/base64 confusion in `signature`, and timing-safe
compare. **Use it instead of rolling your own.**

For Cloudflare Workers / edge runtimes use the `/web` subpath:

```ts
import { validate } from "@telegram-apps/init-data-node/web";
await validate(initData, BOT_TOKEN, { expiresIn: 3600 }); // returns Promise
```

The `/web` variant uses Web Crypto APIs (no Node `Buffer`).

---

## 3. Validation algorithm — Ed25519 third-party (Bot API 8.0+)

Use this when your validation server does **not** have the bot token —
e.g., a multi-tenant SaaS validating bots it doesn't own.

1. Parse the query string.
2. Extract and remove **both** `hash` and `signature`.
3. Sort remaining keys alphabetically.
4. Build the data-check-string with a bot-id prefix:
   ```
   <bot_id>:WebAppData\nkey1=value1\nkey2=value2\n...
   ```
5. Decode `signature` from base64url (NOT base64) to bytes.
6. Verify with Telegram's Ed25519 public key:
   - **Production:** `e7bf03a2fa4602af4580703d88dda5bb59f32ed8b02a56c187fe7d34caed242d`
   - **Test:** `40055058a4ee38156a06562e52eece92a771bcd8346a8c4615cb7376eddf72ec`
7. Verify `auth_date` freshness as in standard path.

### With `@telegram-apps/init-data-node`

```ts
import { validate3rd } from "@telegram-apps/init-data-node";
await validate3rd(initData, BOT_ID, { expiresIn: 3600 });
```

### Reference Node implementation (zero-deps for Ed25519)

```ts
import { createPublicKey, verify } from "node:crypto";

const TELEGRAM_PUBLIC_KEY_PROD =
  "e7bf03a2fa4602af4580703d88dda5bb59f32ed8b02a56c187fe7d34caed242d";

function ed25519FromRawHex(hex: string) {
  // Wrap raw 32-byte Ed25519 public key in DER SubjectPublicKeyInfo
  const der = Buffer.concat([
    Buffer.from("302a300506032b6570032100", "hex"),
    Buffer.from(hex, "hex"),
  ]);
  return createPublicKey({ key: der, format: "der", type: "spki" });
}

function base64UrlToBase64(s: string): string {
  return s.replace(/-/g, "+").replace(/_/g, "/") +
    "=".repeat((4 - (s.length % 4)) % 4);
}

export function validateInitDataThirdParty(initData: string, botId: number, maxAgeSec = 3600) {
  const params = new URLSearchParams(initData);
  const signature = params.get("signature");
  if (!signature) throw new Error("missing signature");

  const entries: [string, string][] = [];
  for (const [k, v] of params) if (k !== "hash" && k !== "signature") entries.push([k, v]);
  entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));

  const dcs = `${botId}:WebAppData\n${entries.map(([k, v]) => `${k}=${v}`).join("\n")}`;
  const pub = ed25519FromRawHex(TELEGRAM_PUBLIC_KEY_PROD);
  const sigBytes = Buffer.from(base64UrlToBase64(signature), "base64");
  if (!verify(null, Buffer.from(dcs), pub, sigBytes)) throw new Error("bad signature");

  const authDate = Number(params.get("auth_date"));
  if (Date.now() / 1000 - authDate > maxAgeSec) throw new Error("expired");
}
```

---

## 4. Freshness windows by risk tier

`initData` is reusable until `auth_date + window` expires. **Stolen
`initData` replays for the entire window.** Tier accordingly:

| Operation | `expiresIn` | Reason |
|-----------|------------|--------|
| Payment confirmation, profile changes, password reset | **300** (5 min) | Stolen data has no time to be replayed. |
| Mutating API calls (create order, send message, etc.) | **3600** (1 hour) | Balances UX with risk. |
| Read-only / cached responses | **86400** (1 day) | Convenience for long-lived sessions. |

**Never set `expiresIn: 0` (no expiry).** Even if you trust the network,
the Telegram client itself caches `initData`; once it leaks, only the
expiry stops the bleeding.

---

## 5. The session pattern — don't validate on every call

Validating `initData` on every API call is wasteful and surfaces
freshness friction (your user gets logged out after 1 hour). The
canonical pattern:

```
1. Mini App boot
2. Mini App → Backend: POST /auth   (header: Authorization: tma <raw>)
3. Backend validates initData (5-min freshness if sensitive, 1-hour else)
4. Backend mints JWT (15-30 min) + refresh token (7-30 days)
5. Mini App stores JWT in memory + refresh token in SecureStorage
6. Subsequent calls: header: Authorization: Bearer <jwt>
7. On 401: re-call /auth with fresh initData
```

JWT claims should include: `user_id`, `bot_id`, `iat`, `exp`, and a
`session_id` for revocation. Sign with HS256 using a server-only secret
distinct from `BOT_TOKEN`.

```ts
import { sign, verify } from "jsonwebtoken";

function issueSession(userId: number) {
  return sign(
    { sub: userId, bot_id: BOT_ID, sid: crypto.randomUUID() },
    SESSION_SECRET,
    { expiresIn: "30m" },
  );
}
```

Refresh token: store the `sid` server-side with `expires_at` and `last_used`,
issue on `/auth`, revoke on `/logout`.

---

## 6. Hono middleware (Cloudflare Workers)

```ts
import { Context, Next } from "hono";
import { validate, parse } from "@telegram-apps/init-data-node/web";

export function telegramAuth(opts: { expiresIn?: number } = {}) {
  return async (c: Context, next: Next) => {
    const auth = c.req.header("Authorization");
    if (!auth?.startsWith("tma ")) return c.json({ error: "missing_init_data" }, 401);
    const initData = auth.slice(4);
    try {
      await validate(initData, c.env.BOT_TOKEN, { expiresIn: opts.expiresIn ?? 3600 });
      const parsed = parse(initData);
      c.set("tgUser", parsed.user);
      c.set("tgInit", parsed);
      await next();
    } catch (e) {
      return c.json({ error: "invalid_init_data", reason: String(e) }, 401);
    }
  };
}

// Usage
app.use("/api/payments/*", telegramAuth({ expiresIn: 300 })); // 5 min
app.use("/api/*", telegramAuth({ expiresIn: 3600 }));         // 1 hour
```

---

## 7. Frontend pattern — sending initData

```ts
import { retrieveRawInitData } from "@telegram-apps/sdk-react";

export class ApiError extends Error {
  constructor(public status: number, public code: string, public body: unknown) {
    super(`API ${status}: ${code}`);
  }
}

const initData = retrieveRawInitData();
if (!initData) throw new Error("Open this app inside Telegram");

export async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method,
    headers: {
      "Content-Type": "application/json",
      "Authorization": "tma " + initData,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new ApiError(res.status, (await res.json())?.error ?? "http_error", res);
  return res.json();
}
```

Once you've swapped to JWT after first auth:

```ts
let jwt: string | null = null;

async function authenticate() {
  const res = await fetch("/api/auth", {
    method: "POST",
    headers: { Authorization: "tma " + initData },
  });
  jwt = (await res.json()).jwt;
}

export async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  if (!jwt) await authenticate();
  let res = await fetch(path, {
    method,
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + jwt },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (res.status === 401) {
    await authenticate();
    res = await fetch(path, { /* retry once */ });
  }
  if (!res.ok) throw new ApiError(res.status, "http_error", await res.text());
  return res.json();
}
```

---

## 8. Failure-mode reference

| Symptom | Likely cause |
|---------|-------------|
| All requests 401 with `bad signature` | Wrong `BOT_TOKEN`, double URL-decoding, wrong sort order, or `\r\n` instead of `\n`. |
| Works for Latin users, fails for Cyrillic/CJK | Manual decoding mangling UTF-8 in `user.first_name`. Use `URLSearchParams`. |
| Works on iOS/Android, fails on Desktop | Desktop sometimes URL-encodes differently. Don't regex; use a real URL parser. |
| Random 401s after 1 hour | `auth_date` aged out. Implement the JWT swap. |
| Works in production, fails in dev | Forgot to use `mockTelegramEnv` or pointed at the wrong bot token. |
| Third-party path fails | Confusing base64 vs base64url for `signature`. Replace `-→+`, `_→/`, pad with `=`. |
| Keyboard-button launch returns 401 | Keyboard-button launches don't include `initData`. They use `sendData` → `web_app_data`. |

---

## 9. Security rules

1. **Constant-time compare** the hash. Use `crypto.timingSafeEqual`. Plain
   `==` leaks via timing.
2. **Don't decode `initData` yourself** — let `URLSearchParams` do it.
3. **Sort lexicographically** (alphabetically). Not by value, not by
   insertion order.
4. **Use `\n` (LF, 0x0A)** as the separator. Not `\r\n`.
5. **JSON-parse `user` after** signature validation, not before.
6. **Log auth failures** with limited context. **Never log `initData`
   itself** (it's a credential) or the bot token.
7. **Set freshness windows by risk tier** (see §4).
8. **Issue a server session** after first `initData` validation.
9. **For multi-tenant validators without bot tokens**, use the Ed25519
   path. **Never** ask the integrator to share their bot token with you.
10. **Add `X-Telegram-Init-Data` and `Authorization` to your APM/log
    redaction list.**
