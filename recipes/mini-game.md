# Recipe: Mini-Game (Clicker / P2E)

## When to use
Tap-to-earn, idle clickers, leaderboards, P2E games inside Telegram.

## Architecture
- **Mini App:** game loop, animations, optimistic UI; cross-device state
  in `cloudStorage` for resilience.
- **Backend:** authoritative state (anti-cheat), leaderboards in Redis,
  `successful_payment` to grant in-game items.
- **Bot:** announce achievements, send reminders, broadcast leaderboard
  resets.

## State management — server-authoritative

The Mini App must never be the source of truth for in-game currency.
Always validate ticks server-side:

```tsx
// Mini App: optimistic increment, server validates on flush
const [coins, setCoins] = useState(0);
const pendingTicks = useRef(0);

function tap() {
  if (hapticFeedback.selectionChanged.isAvailable()) hapticFeedback.selectionChanged();
  setCoins(c => c + 1);
  pendingTicks.current += 1;
  scheduleFlush();
}

const scheduleFlush = useDebouncedCallback(async () => {
  const ticks = pendingTicks.current;
  pendingTicks.current = 0;
  const { coins: serverCoins } = await api<{coins:number}>("POST", "/api/tap", { ticks });
  setCoins(serverCoins); // reconcile with server truth
}, 1000);
```

```ts
// Backend: rate-limit ticks per second
app.post("/api/tap", telegramAuth(), rateLimit({ window: 1, max: 5 }), async (c) => {
  const user = c.get("tgUser");
  const { ticks } = await c.req.json();
  if (typeof ticks !== "number" || ticks < 0 || ticks > 50) {
    return c.json({ error: "bad_ticks" }, 400);
  }
  // Cap per second on top of rate limit
  const updated = await db.update(gameState)
    .set({ coins: sql`coins + ${Math.min(ticks, 50)}` })
    .where(eq(gameState.user_id, user.id))
    .returning();
  return c.json({ coins: updated[0].coins });
});
```

## Anti-cheat with Biometric for cash-out

```tsx
import { biometricManager } from "@telegram-apps/sdk-react";

async function cashOut() {
  if (!biometricManager.isAvailable()) {
    return api("POST", "/api/cashout");
  }
  await biometricManager.mount();
  if (!biometricManager.isBiometricAvailable()) return api("POST", "/api/cashout");
  const granted = await biometricManager.requestAccess({ reason: "Confirm cash-out" });
  if (!granted) return;
  const ok = await biometricManager.authenticate({ reason: "Confirm cash-out" });
  if (ok) await api("POST", "/api/cashout");
}
```

## Leaderboard via Redis

```ts
// On every score update
await redis.zadd("leaderboard:weekly", { score: coins, member: String(user.id) });

// Top 100
const top = await redis.zrange("leaderboard:weekly", 0, 99, { rev: true, withScores: true });
```

## In-game purchases (Stars)

Same as `ecommerce.md` flow — `createInvoiceLink` → `pre_checkout_query`
within 10s → idempotent fulfilment. Encode `item_id` and `user_id` in
payload. Grant items only on `successful_payment`.

## Pitfalls
- **Reduced-motion mode:** game animations are jank on Android `LOW`
  perf class. Provide a "lite" mode or disable particle effects.
- **Tab visibility:** stop game loops when `viewport.isActive` is false.
  Pause animations and timers; resume on `activated` event.
- **Cheaters spoofing `initData`:** validate server-side (already in
  template). Add server-side rate limits on `/api/tap` and item grants.
- **Battery drain on low-end devices:** keep frame rate ≤30 fps.
  Use `requestAnimationFrame` + skip frames if delta < target.

## Variants
- **Idle clicker:** server computes accumulated coins on each
  `/api/sync` call based on `last_seen` time.
- **PvP leaderboards:** weekly resets; reward top N with Stars or items.
- **Quests:** complete N taps + share to story → bonus.
