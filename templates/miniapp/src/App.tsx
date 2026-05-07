import { useState } from "react";
import { hapticFeedback, invoice } from "@telegram-apps/sdk-react";
import { Cell, List, Section, Button, Placeholder } from "@telegram-apps/telegram-ui";

import { useTelegramUser, useStartParam } from "./hooks/useTelegramUser";
import { useMainButton } from "./hooks/useMainButton";
import { api } from "./lib/api";

export function App() {
  const user = useTelegramUser();
  const startParam = useStartParam();
  const [busy, setBusy] = useState(false);

  useMainButton({
    text: busy ? "Processing…" : "Buy Pro ⭐ 100",
    isEnabled: !busy,
    isLoaderVisible: busy,
    onClick: async () => {
      if (busy) return;
      setBusy(true);
      try {
        if (hapticFeedback.impactOccurred.isAvailable()) hapticFeedback.impactOccurred("medium");
        const { url } = await api<{ url: string }>("POST", "/api/checkout", { sku: "pro" });
        if (!invoice.open.isAvailable()) {
          alert("Update Telegram to make purchases.");
          return;
        }
        const status = await invoice.open(url, "url");
        if (status === "paid") {
          if (hapticFeedback.notificationOccurred.isAvailable()) {
            hapticFeedback.notificationOccurred("success");
          }
        } else if (status === "failed") {
          if (hapticFeedback.notificationOccurred.isAvailable()) {
            hapticFeedback.notificationOccurred("error");
          }
        }
      } catch (e) {
        console.error(e);
        alert("Something went wrong. Please try again.");
      } finally {
        setBusy(false);
      }
    },
  });

  if (!user) {
    return (
      <Placeholder
        header="Open in Telegram"
        description="This app must be opened from inside Telegram."
      />
    );
  }

  return (
    <List>
      <Section header="Welcome">
        <Cell subtitle={user.username ? `@${user.username}` : "no username"}>
          {user.first_name} {user.last_name ?? ""}
        </Cell>
      </Section>

      {startParam ? (
        <Section header="Deep link">
          <Cell subtitle="?startapp=">{startParam}</Cell>
        </Section>
      ) : null}

      <Section header="Pro features">
        <Cell subtitle="Tap the Buy button below to purchase">Pro Plan ⭐ 100</Cell>
      </Section>
    </List>
  );
}
