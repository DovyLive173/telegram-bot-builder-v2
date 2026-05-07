import { useEffect } from "react";
import { mainButton } from "@telegram-apps/sdk-react";

interface MainButtonState {
  text: string;
  isVisible?: boolean;
  isEnabled?: boolean;
  isLoaderVisible?: boolean;
  onClick: () => void;
}

/**
 * Driven from React state. Always cleans up via offClick on unmount,
 * preventing handler leaks across renders.
 */
export function useMainButton(state: MainButtonState | null) {
  useEffect(() => {
    if (!mainButton.isAvailable() || !state) {
      if (mainButton.isAvailable()) mainButton.setParams({ isVisible: false });
      return;
    }
    mainButton.setParams({
      text: state.text,
      isVisible: state.isVisible ?? true,
      isEnabled: state.isEnabled ?? true,
      isLoaderVisible: state.isLoaderVisible ?? false,
    });
    const unsub = mainButton.onClick(state.onClick);
    return () => {
      unsub();
      mainButton.setParams({ isVisible: false });
    };
  }, [state?.text, state?.isVisible, state?.isEnabled, state?.isLoaderVisible, state?.onClick]);
}
