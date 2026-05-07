import { fmt, bold, italic, code, link } from "@grammyjs/parse-mode";

export { fmt, bold, italic, code, link };

/**
 * Manual MarkdownV2 escape — only when you can't use @grammyjs/parse-mode's
 * `fmt` template. Always prefer `fmt`.
 */
export function escapeMd(s: string): string {
  return s.replace(/[_*[\]()~`>#+\-=|{}.!\\]/g, "\\$&");
}

/**
 * Manual HTML escape — only when not using parseMode("HTML") globally.
 */
export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}
