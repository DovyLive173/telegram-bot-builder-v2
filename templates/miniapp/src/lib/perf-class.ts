/**
 * Detects Android performance class from Telegram's User-Agent and applies
 * a `reduced-motion` class to the body. iOS doesn't expose perf class —
 * we fall back to `prefers-reduced-motion`.
 */
export function applyPerformanceClass() {
  const cls = androidPerfClass();
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (cls === "LOW" || reduced) {
    document.body.classList.add("reduced-motion");
  }
}

export function androidPerfClass(): "LOW" | "AVERAGE" | "HIGH" | null {
  const m = navigator.userAgent.match(/TelegramAndroid\/[\d.]+ \(([^)]+)\)/);
  if (!m || !m[1]) return null;
  const parts = m[1].split(";").map((s) => s.trim());
  const last = parts[parts.length - 1] ?? "";
  if (last === "LOW" || last === "AVERAGE" || last === "HIGH") return last;
  return null;
}
