import { isTMA, mockTelegramEnv, parseInitData } from "@telegram-apps/sdk-react";

/**
 * Browser dev mock. Only runs in development. Backend will reject the
 * mock initData (no real signature) — for E2E with a real backend, use
 * cloudflared/ngrok and open the app inside Telegram.
 */
if (import.meta.env.DEV) {
  // Synchronous best-effort detection
  const insideTelegram = (await isTMA("simple").catch(() => false));
  if (!insideTelegram) {
    const initDataRaw = new URLSearchParams([
      ["user", JSON.stringify({
        id: 99281932,
        first_name: "Andrew",
        last_name: "Rogue",
        username: "rogue",
        language_code: "en",
        is_premium: true,
        allows_write_to_pm: true,
      })],
      ["hash", "89d6079ad6762351f38c6dbbc41bb53048019256a9443988af7a48bcad16ba31"],
      ["auth_date", String(Math.floor(Date.now() / 1000))],
      ["start_param", "debug"],
      ["chat_type", "sender"],
      ["chat_instance", "8428209589180549439"],
      ["signature", "6fbdaab833d39f54518bd5c3eb3f511880fae3a0c4e0cbbafb2cea3f0fd35b08"],
    ]).toString();

    mockTelegramEnv({
      launchParams: {
        tgWebAppData: parseInitData(initDataRaw),
        tgWebAppVersion: "8.0",
        tgWebAppPlatform: "tdesktop",
        tgWebAppThemeParams: {
          bg_color: "#ffffff",
          text_color: "#000000",
          hint_color: "#999999",
          link_color: "#2481cc",
          button_color: "#2481cc",
          button_text_color: "#ffffff",
          secondary_bg_color: "#f4f4f5",
        },
      },
    });
    console.warn("⚠️ Running outside Telegram — using mock environment.");
  }
}

// Marker export so this file is treated as a module
export {};
