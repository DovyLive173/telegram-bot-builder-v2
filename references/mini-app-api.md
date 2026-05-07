# references/mini-app-api.md — Mini App WebApp Surface

Everything an autonomous agent needs to know about the *client-side* Mini
App API (`window.Telegram.WebApp` and `@telegram-apps/sdk` v3).

> Verified against https://core.telegram.org/bots/webapps and
> https://docs.telegram-mini-apps.com as of April 2026 (Bot API 9.6).

---

## 1. Two equivalent APIs — pick the SDK

There are two ways to access Mini App functionality:

1. **Raw `window.Telegram.WebApp`** — loaded by the
   `https://telegram.org/js/telegram-web-app.js?62` script. Always
   available; older API style.
2. **`@telegram-apps/sdk`** v3 + `@telegram-apps/sdk-react` — the modern
   wrapper. Provides `.isAvailable()` / `.isSupported()` checks per method,
   reactive signals, browser-dev mocks, structured launch params, CSS-var
   binding helpers.

**Default to the SDK.** Drop to raw `window.Telegram.WebApp` only when:
- You need a method the SDK hasn't bound yet (rare).
- You're writing a tiny widget (<5 KB) where the SDK is overkill.

Both share the same underlying methods; you can mix them.

---

## 2. Boot sequence (mandatory order)

```html
<!-- index.html, FIRST script in <head> -->
<script src="https://telegram.org/js/telegram-web-app.js?62"></script>
```

```ts
// src/main.tsx
import {
  init, miniApp, viewport, themeParams, mainButton,
  backButton, hapticFeedback, cloudStorage, settingsButton,
} from "@telegram-apps/sdk-react";

await init();                // initialize SDK transport
miniApp.mount();              // bind to Telegram chrome
themeParams.mount();          // hook up theme
themeParams.bindCssVars();    // creates --tg-theme-* CSS vars

// Viewport mount can hang on macOS — wrap with timeout
try {
  await Promise.race([
    viewport.mount(),
    new Promise((_, rej) => setTimeout(() => rej("viewport timeout"), 5000)),
  ]);
  viewport.bindCssVars();    // creates --tg-viewport-* CSS vars
} catch (e) {
  console.warn("viewport mount failed, degrading", e);
}

miniApp.bindCssVars();       // creates --tg-bg-color, --tg-text-color etc.

if (mainButton.isAvailable()) mainButton.mount();
if (backButton.isAvailable()) backButton.mount();
if (settingsButton.isAvailable()) settingsButton.mount();

miniApp.ready();              // hide Telegram's splash/loader
viewport.expand();            // request full available height
```

**`miniApp.ready()` MUST be called only after the first paint has happened
and the UI is interactive.** Calling it too early causes Telegram to
dismiss the splash before your app is ready, leading to a flash of
unstyled content.

---

## 3. Launch parameters — what you receive on boot

```ts
import { retrieveLaunchParams } from "@telegram-apps/sdk-react";

const lp = retrieveLaunchParams();
// {
//   tgWebAppData: { user, query_id?, auth_date, hash, signature, start_param?, … },
//   tgWebAppPlatform: "ios" | "android" | "web" | "tdesktop" | "macos" | "weba" | "webk",
//   tgWebAppThemeParams: { bg_color, text_color, … },
//   tgWebAppVersion: "8.0",
//   tgWebAppStartParam: string | undefined,
//   tgWebAppShowSettings: 0 | 1,
//   tgWebAppBotInline: 0 | 1,
// }
```

`tgWebAppData` is the parsed initData. Access `lp.tgWebAppData.user.id`
client-side for display. **For server-side trust, send the raw initData
string (`retrieveRawInitData()`) — never trust parsed `user`.**

`tgWebAppStartParam` is the value of `?startapp=...`. Use it to deep-link:

```ts
const start = lp.tgWebAppStartParam;
if (start?.startsWith("ref_")) router.navigate("/onboard", { ref: start.slice(4) });
else if (start?.startsWith("post_")) router.navigate("/posts/" + start.slice(5));
```

Encode complex payloads as base64url before passing them via `startapp` —
Telegram allows `[A-Za-z0-9_-]` only.

---

## 4. The 7 launch methods — capabilities matrix

| # | Method | initData | sendData | answerWebAppQuery | start_param | chat_type/instance |
|---|--------|:--:|:--:|:--:|:--:|:--:|
| 1 | Main Mini App (profile + `?startapp=`) | ✅ | ❌ | ✅ | ✅ | ✅ |
| 2 | Keyboard button (`KeyboardButton{web_app}`) | ❌ | ✅ | ❌ | ❌ | ❌ |
| 3 | Inline button (`InlineKeyboardButton{web_app}`) | ✅ | ❌ | ✅ | ❌ | ❌ |
| 4 | Bot menu button (chat hamburger) | ✅ | ❌ | ✅ | ❌ | ❌ |
| 5 | Inline mode (`InlineQueryResultsButton{web_app}`) | ✅ | ❌ | ✅ | ❌ | ❌ |
| 6 | Direct link (`t.me/<bot>/<app>?startapp=...`) | ✅ | ❌ | ✅ | ✅ | ✅ |
| 7 | Attachment menu (paperclip) | ✅ | ❌ | ✅ | ❌ | ✅ |

**Critical asymmetries:**
- Only **#2 (keyboard button)** can use `WebApp.sendData()`. It does NOT
  populate `initData`. The bot receives a `web_app_data` field on the
  next message — handle with `bot.on(":web_app_data")`.
- Only **#1 (Main Mini App)** and **#6 (direct link)** populate
  `start_param` and support shared sessions via `chat_type` + `chat_instance`.
- **#5 (inline mode)** has NO chat read access — `WebApp.sendData()` does
  nothing; communication back to the bot must use `answerWebAppQuery`.

---

## 5. The full WebApp method surface

Everything below has an `.isAvailable()` checker via the SDK. Code that
doesn't check breaks on older clients.

### Lifecycle
| Method | Since | Purpose |
|--------|:-:|---------|
| `ready()` | 6.0 | Hide Telegram's splash. Call after first interactive paint. |
| `expand()` | 6.0 | Request full height. Call once at boot. |
| `close()` | 6.0 | Dismiss the Mini App. |
| `enableClosingConfirmation()` | 6.2 | Show "are you sure?" on close. |
| `disableClosingConfirmation()` | 6.2 | Default. |

### Visual / theme
| Method | Since | Purpose |
|--------|:-:|---------|
| `setHeaderColor(color)` | 6.1 | `"bg_color"`, `"secondary_bg_color"`, or `"#RRGGBB"` (8.0+). |
| `setBackgroundColor(color)` | 6.1 | Same accepted values. |
| `setBottomBarColor(color)` | 7.10 | Bottom bar bg colour. |

### Bottom buttons
| Object | Since | Notes |
|--------|:-:|-------|
| `MainButton` | 6.0 | Aliased as `BottomButton` since 7.10. Use the new name. |
| `SecondaryButton` | 7.10 | Below or beside the primary. Position via `setParams({ position })`. |

`BottomButton` API:
```ts
mainButton.setParams({
  text: "Confirm",
  isVisible: true,
  isEnabled: true,
  isLoaderVisible: false,
  hasShineEffect: false,         // 7.10+
  iconCustomEmojiId: "5368...",  // 9.5+
  textColor: "#FFFFFF",          // optional, defaults to theme
  backgroundColor: "#2481CC",    // optional
});
mainButton.onClick(handler);
mainButton.offClick(handler);
```

### Other native controls
| Object | Since | Methods |
|--------|:-:|---------|
| `BackButton` | 6.1 | `show`, `hide`, `onClick(cb)`, `offClick(cb)`. Use for non-root screens. |
| `SettingsButton` | 7.0 | Same as BackButton. Triggered from chat header overflow. |
| `HapticFeedback` | 6.1 | `impactOccurred(style)`, `notificationOccurred(type)`, `selectionChanged()`. |

`HapticFeedback` styles:
- `impactOccurred`: `"light" | "medium" | "heavy" | "rigid" | "soft"`.
- `notificationOccurred`: `"success" | "warning" | "error"`.
- `selectionChanged`: no args. Use on tab/list selection changes.

**Don't trigger haptics on every render or scroll.** Reserve for: primary
button taps, success/error states, deliberate selection changes.

### Popups & dialogs
| Method | Since | Notes |
|--------|:-:|-------|
| `showAlert(message, callback?)` | 6.2 | OK only. |
| `showConfirm(message, callback)` | 6.2 | OK / Cancel. |
| `showPopup(params, callback)` | 6.2 | Up to 3 buttons; types: default, ok, close, cancel, destructive. |
| `showScanQrPopup(params, callback)` | 6.4 | Returns scanned text. |
| `closeScanQrPopup()` | 6.4 | Manual close. |
| `readTextFromClipboard(callback)` | 6.4 | Read user's clipboard. |
| `requestWriteAccess(callback)` | 6.9 | Permission to write a PM. |
| `requestContact(callback)` | 6.9 | Get user's phone number. |
| `requestChat(params, callback)` | 9.6 | Open native chat picker. |

### Storage
| Object | Since | Capacity | Sync? |
|--------|:-:|---------|:-:|
| `CloudStorage` | 6.9 | 1024 keys; key 1-128 chars; value 0-4096 chars | ✅ cross-device |
| `DeviceStorage` | 9.0 | ~5 MB | ❌ device-only |
| `SecureStorage` | 9.0 | 10 items, encrypted (Keychain/Keystore) | ❌ device-only |

```ts
// CloudStorage (callback API)
cloudStorage.setItem("k", "v", (err, ok) => {});
cloudStorage.getItem("k", (err, value) => {});
cloudStorage.getItems(["a", "b"], (err, values) => {});
cloudStorage.getKeys((err, keys) => {});
cloudStorage.removeItem("k", (err) => {});
cloudStorage.removeItems(["a", "b"], (err) => {});
```

### Sensors & hardware (Bot API 8.0+)
| Object | Methods |
|--------|---------|
| `LocationManager` | `init`, `getLocation`, `openSettings` |
| `BiometricManager` (7.2+) | `init`, `requestAccess`, `authenticate`, `updateBiometricToken`, `openSettings` |
| `Accelerometer` | `start({ refresh_rate })`, `stop`, `x/y/z` (event-based) |
| `DeviceOrientation` | `start({ refresh_rate, need_absolute })`, `stop` |
| `Gyroscope` | `start({ refresh_rate })`, `stop` |

```ts
// Biometric example
biometricManager.init(() => {
  if (!biometricManager.isInited) return;
  if (!biometricManager.isBiometricAvailable) return; // device doesn't support
  biometricManager.requestAccess({ reason: "Confirm payment" }, (granted) => {
    if (!granted) return;
    biometricManager.authenticate({ reason: "Confirm payment" }, (ok) => {
      if (ok) finalizePayment();
    });
  });
});
```

### Fullscreen & home screen (Bot API 8.0+)
| Method | Notes |
|--------|-------|
| `requestFullscreen()` | Enter fullscreen. Mini App fills the entire screen. |
| `exitFullscreen()` | Exit. |
| `isFullscreen` | Read state. |
| `isActive` | Whether the Mini App is the active view (not behind another). |
| `lockOrientation(orientation)` | `"portrait"` or `"landscape"`. |
| `unlockOrientation()` | Restore. |
| `addToHomeScreen()` | Prompt user to add app to device home screen. |
| `checkHomeScreenStatus(callback)` | `"unsupported" \| "unknown" \| "added" \| "missed"`. |

In fullscreen, you MUST respect `viewport.contentSafeAreaInsets` — without
it, your UI overlaps Telegram's chrome (close button, drag handle).

### Sharing
| Method | Since | Notes |
|--------|:-:|-------|
| `shareToStory(media_url, params)` | 7.8 | `params.text`, `params.widget_link.{url,name}`. |
| `shareMessage(prepared_message_id, callback)` | 8.0 | Backend creates `prepared_message_id` via `savePreparedInlineMessage`. |
| `switchInlineQuery(query, types?)` | 6.7 | Hand back to inline mode. |

### Misc
| Method | Since | Notes |
|--------|:-:|-------|
| `openLink(url, opts?)` | 6.1 | `try_instant_view`, `try_browser`. |
| `openTelegramLink(url)` | 6.1 | `t.me/...` link without closing the Mini App. |
| `openInvoice(url, callback)` | 6.1 | Open Stars / classic invoice. Status: `"paid" \| "cancelled" \| "failed" \| "pending"`. |
| `enableVerticalSwipes()` / `disableVerticalSwipes()` | 7.7 | Disable if your content scrolls vertically. |
| `hideKeyboard()` | 9.1 | Programmatically dismiss the on-screen keyboard. |
| `requestEmojiStatusAccess()` / `setEmojiStatus()` | 8.0 | Set the user's emoji status. |
| `downloadFile({ url, file_name }, callback)` | 8.0 | Native download UI. |
| `setEmojiStatus(custom_emoji_id, params, callback)` | 8.0 | After permission. |
| `isVersionAtLeast(version)` | 6.1 | Always check before using newer methods. |

---

## 6. Theme — every CSS variable exposed

After `themeParams.bindCssVars()` and `miniApp.bindCssVars()`, these are
all available globally:

| CSS variable | Bot API | Maps to |
|--------------|:-:|---------|
| `--tg-theme-bg-color` | 6.0 | App background |
| `--tg-theme-text-color` | 6.0 | Body text |
| `--tg-theme-hint-color` | 6.0 | Secondary/placeholder text |
| `--tg-theme-link-color` | 6.0 | Links |
| `--tg-theme-button-color` | 6.0 | Primary button bg |
| `--tg-theme-button-text-color` | 6.0 | Primary button text |
| `--tg-theme-secondary-bg-color` | 6.1 | Cards, inputs, surfaces |
| `--tg-theme-header-bg-color` | 7.0 | Telegram header chrome |
| `--tg-theme-accent-text-color` | 7.0 | Accent / highlights |
| `--tg-theme-section-bg-color` | 7.0 | Section background |
| `--tg-theme-section-header-text-color` | 7.0 | Section headers |
| `--tg-theme-subtitle-text-color` | 7.0 | Subtitles in cells |
| `--tg-theme-destructive-text-color` | 7.0 | Destructive actions |
| `--tg-theme-section-separator-color` | 7.6 | Hairline separators |
| `--tg-theme-bottom-bar-bg-color` | 7.10 | Bottom bar bg |

Plus from `viewport.bindCssVars()`:
- `--tg-viewport-height` — live height (px, no unit). Don't use for layout.
- `--tg-viewport-stable-height` — stable height. Use for bottom-pinned UI.
- `--tg-viewport-width` — width.

**Always use these, never hardcoded hex.**

---

## 7. Reactive state with `useSignal`

`@telegram-apps/sdk-react` exposes signals you can subscribe to:

```tsx
import { useSignal, miniApp, viewport, themeParams } from "@telegram-apps/sdk-react";

function MyHeader() {
  const bg = useSignal(themeParams.headerBackgroundColor);
  const isExpanded = useSignal(viewport.isExpanded);
  return <header style={{ background: bg }}>{isExpanded ? "Full" : "Compact"}</header>;
}
```

This is the idiomatic v3 pattern. The pre-v3 `useLaunchParams` hook was
removed; use `retrieveLaunchParams()` directly or wrap it in your own hook.

---

## 8. Performance class & reduced motion

```ts
function androidPerfClass(): "LOW" | "AVERAGE" | "HIGH" | null {
  const m = navigator.userAgent.match(/TelegramAndroid\/[\d.]+ \(([^)]+)\)/);
  if (!m) return null;
  const parts = m[1].split(";").map(s => s.trim());
  const cls = parts[parts.length - 1];
  if (cls === "LOW" || cls === "AVERAGE" || cls === "HIGH") return cls;
  return null;
}

if (androidPerfClass() === "LOW" || matchMedia("(prefers-reduced-motion: reduce)").matches) {
  document.body.classList.add("reduced-motion");
}
```

```css
.reduced-motion *,
.reduced-motion *::before,
.reduced-motion *::after {
  animation-duration: 0.01ms !important;
  animation-iteration-count: 1 !important;
  transition-duration: 0.01ms !important;
}
```

iOS does not expose performance class. Always combine with
`prefers-reduced-motion`.

---

## 9. Mocking the Telegram environment for browser dev

```ts
// src/mockEnv.ts — load only in development
import { mockTelegramEnv, isTMA, parseInitData } from "@telegram-apps/sdk-react";

if (import.meta.env.DEV && !await isTMA("simple")) {
  const initDataRaw = "user=" + encodeURIComponent(JSON.stringify({
    id: 1, first_name: "Dev", last_name: "User", username: "devuser",
    language_code: "en", is_premium: false, allows_write_to_pm: true,
  })) + "&auth_date=" + Math.floor(Date.now() / 1000) + "&hash=mock_hash";

  mockTelegramEnv({
    launchParams: {
      tgWebAppData: parseInitData(initDataRaw),
      tgWebAppVersion: "8.0",
      tgWebAppPlatform: "tdesktop",
      tgWebAppThemeParams: { bg_color: "#ffffff", text_color: "#000000" },
    },
  });
}
```

This lets you develop and test in a normal browser. Backend will reject
the mock initData (no real `hash`) — for E2E with a real backend, start a
local tunnel and open the app inside Telegram.

---

## 10. Mobile devtools — Eruda

```ts
// Gate by URL flag; never load in production by default
if (new URLSearchParams(location.search).has("eruda")) {
  await import("eruda").then(({ default: eruda }) => eruda.init());
}
```

Open `t.me/<bot>/<app>?startapp=eruda%3D1` to enable. Telegram's URL
parser passes through query strings, but `startapp` only allows
`[A-Za-z0-9_-]`, so encode `=` → `%3D` won't survive — instead, navigate
to a route within your app that sets `?eruda=1` on `window.location`.

Simplest pattern: after launch, check
`retrieveLaunchParams().tgWebAppStartParam === "eruda"` and load Eruda.

---

## 11. Common Mini App pitfalls

1. **Calling `miniApp.ready()` too early** — splash dismisses before UI mounts. Call after first paint.
2. **Trusting `initDataUnsafe.user.id` server-side** — it's unsigned client data. Use the validated raw string.
3. **Forgetting `.isAvailable()` checks** — methods silently no-op on old clients; users on Telegram 6.x see nothing happen.
4. **Hardcoded hex colours** — break in dark/custom themes.
5. **Pinning UI to `viewport.height`** — drag/keyboard make it noisy. Use `stableHeight`.
6. **Forgetting `viewport.contentSafeAreaInsets` in fullscreen** — UI overlaps Telegram chrome.
7. **`viewport.mount()` without timeout** — known to hang on macOS Telegram Desktop. Wrap with `Promise.race`.
8. **Loading the script via bundler `import`** — must be a `<script>` tag; the script registers globals on `window`.
9. **Using SSR (Next.js)** — `window.Telegram` is undefined on server, hydration breaks. Stick to CSR.
10. **`shareMessage` without `savePreparedInlineMessage` first** — backend must create the message; the frontend just shares it.
11. **Reading `start_param` after navigation** — only set on initial load. Cache it once.
12. **Not handling `query_id` expiry** — `~30s` window; if your flow takes longer, persist data, finish flow, then call `answerWebAppQuery`.
13. **Forgetting to unmount/offClick** — `BackButton.onClick` handlers stack across renders. Always `offClick` in cleanup.
14. **Setting `themeColor` static `<meta>`** — overrides Telegram's runtime theme. Remove or leave empty.

---

## 12. Where to look when stuck

- Telegram's WebApp docs: https://core.telegram.org/bots/webapps
- SDK docs: https://docs.telegram-mini-apps.com/packages/telegram-apps-sdk/3-x
- React bindings: https://docs.telegram-mini-apps.com/packages/telegram-apps-sdk-react
- Issue tracker: https://github.com/Telegram-Mini-Apps/telegram-apps/issues
