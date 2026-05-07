import { Placeholder } from "@telegram-apps/telegram-ui";

/**
 * Shown when the app is opened outside Telegram (no launchParams available).
 * Direct user back to Telegram with a deep link.
 */
export function NoTelegramScreen() {
  return (
    <Placeholder
      header="Open in Telegram"
      description="This is a Telegram Mini App. Please open it inside Telegram."
    >
      <a
        href="https://t.me/{{BOT_USERNAME}}"
        style={{
          color: "var(--tg-theme-link-color)",
          textDecoration: "none",
          fontWeight: 600,
        }}
      >
        Open Telegram →
      </a>
    </Placeholder>
  );
}
