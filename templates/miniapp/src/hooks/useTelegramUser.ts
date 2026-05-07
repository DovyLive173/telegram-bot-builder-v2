import { useMemo } from "react";
import { retrieveLaunchParams } from "@telegram-apps/sdk-react";

/**
 * Returns the unsigned user object for DISPLAY purposes only. NEVER trust
 * this for authorization — always validate the raw initData server-side.
 */
export function useTelegramUser() {
  return useMemo(() => {
    try {
      const lp = retrieveLaunchParams();
      return lp.tgWebAppData?.user ?? null;
    } catch {
      return null;
    }
  }, []);
}

/**
 * Returns the start_param from `?startapp=<value>`. Cache once at boot —
 * Telegram only populates this on initial load.
 */
export function useStartParam(): string | null {
  return useMemo(() => {
    try {
      return retrieveLaunchParams().tgWebAppStartParam ?? null;
    } catch {
      return null;
    }
  }, []);
}
