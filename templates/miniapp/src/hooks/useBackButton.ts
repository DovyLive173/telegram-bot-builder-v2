import { useEffect } from "react";
import { backButton } from "@telegram-apps/sdk-react";

/**
 * Show the native Back button + register a handler. Auto-cleans up.
 * Pass `null` to hide.
 */
export function useBackButton(onBack: (() => void) | null) {
  useEffect(() => {
    if (!backButton.isAvailable()) return;
    if (!onBack) {
      backButton.hide();
      return;
    }
    backButton.show();
    const unsub = backButton.onClick(onBack);
    return () => {
      unsub();
      backButton.hide();
    };
  }, [onBack]);
}
