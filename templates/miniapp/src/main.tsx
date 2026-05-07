import "./mockEnv"; // MUST be imported first; sets up dev mocks before SDK init
import "./index.css";

import React from "react";
import ReactDOM from "react-dom/client";
import {
  init,
  miniApp,
  viewport,
  themeParams,
  mainButton,
  backButton,
  settingsButton,
  retrieveLaunchParams,
} from "@telegram-apps/sdk-react";
import { AppRoot } from "@telegram-apps/telegram-ui";
import "@telegram-apps/telegram-ui/dist/styles.css";

import { App } from "./App";
import { applyPerformanceClass } from "./lib/perf-class";
import { applyEruda } from "./lib/eruda";
import { ErrorScreen } from "./components/ErrorScreen";
import { NoTelegramScreen } from "./components/NoTelegramScreen";

async function boot() {
  // 1. SDK transport
  await init();

  // 2. Mount Mini App + theme (sync — never fails in normal use)
  miniApp.mount();
  themeParams.mount();
  themeParams.bindCssVars();
  miniApp.bindCssVars();

  // 3. Viewport — known to hang on macOS Telegram Desktop. Wrap with timeout.
  try {
    await Promise.race([
      viewport.mount(),
      new Promise<never>((_, rej) => setTimeout(() => rej(new Error("viewport timeout")), 5000)),
    ]);
    viewport.bindCssVars();
  } catch (e) {
    console.warn("viewport mount failed, degrading", e);
  }

  // 4. Optional native UI components — gate by availability
  if (mainButton.isAvailable()) mainButton.mount();
  if (backButton.isAvailable()) backButton.mount();
  if (settingsButton.isAvailable()) settingsButton.mount();

  // 5. Performance class + reduced motion
  applyPerformanceClass();

  // 6. Eruda mobile devtools (gated by ?eruda=1 or startapp=eruda)
  await applyEruda();

  // 7. Tell Telegram we're ready (hides splash) — only after first paint setup
  miniApp.ready();
  viewport.expand();
}

const root = ReactDOM.createRoot(document.getElementById("root")!);

boot()
  .then(() => {
    root.render(
      <React.StrictMode>
        <AppRoot>
          <App />
        </AppRoot>
      </React.StrictMode>,
    );
  })
  .catch((err) => {
    console.error("Boot failed", err);
    // Detect "not running inside Telegram" vs other failures
    try {
      retrieveLaunchParams();
      root.render(<ErrorScreen error={err} />);
    } catch {
      root.render(<NoTelegramScreen />);
    }
  });
