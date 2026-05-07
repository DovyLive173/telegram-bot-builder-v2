import type { CommandContext } from "grammy";
import { InlineKeyboard } from "grammy";
import type { MyContext } from "../context";

export async function handleStart(ctx: CommandContext<MyContext>) {
  const startParam = ctx.match.trim();

  // Handle deep links like /start ref_abc123
  if (startParam.startsWith("ref_")) {
    const code = startParam.slice(4);
    ctx.session.step = "referred";
    // attribute referral here (idempotent)
  }

  const kb = new InlineKeyboard()
    .webApp("🛒 Open Store", "{{MINIAPP_URL}}/")
    .row()
    .text("ℹ️ Help", "help");

  await ctx.reply(ctx.t("welcome"), { reply_markup: kb });
}

export async function handleHelp(ctx: CommandContext<MyContext>) {
  await ctx.reply(ctx.t("help"));
}

/**
 * Apple guideline 5.1.1(i) — bots that handle user data MUST respond
 * to /privacy with a privacy policy. Don't skip this.
 */
export async function handlePrivacy(ctx: CommandContext<MyContext>) {
  await ctx.reply(
    "Read our privacy policy: https://example.com/privacy",
    { link_preview_options: { is_disabled: true } },
  );
}
