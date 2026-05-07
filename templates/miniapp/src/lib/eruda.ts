import { retrieveLaunchParams } from "@telegram-apps/sdk-react";

/**
 * Loads Eruda (mobile DevTools) only when explicitly requested via:
 *   - URL: ?eruda=1
 *   - startapp param: t.me/<bot>/<app>?startapp=eruda
 *
 * Never enabled by default in production.
 */
export async function applyEruda() {
  const url = new URLSearchParams(location.search);
  const explicit = url.get("eruda") === "1";
  let viaStart = false;
  try {
    viaStart = retrieveLaunchParams().tgWebAppStartParam === "eruda";
  } catch {
    /* not in TMA */
  }
  if (!explicit && !viaStart) return;
  const { default: eruda } = await import("eruda");
  eruda.init();
}
