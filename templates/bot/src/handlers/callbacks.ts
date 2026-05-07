import type { CallbackQueryContext } from "grammy";
import type { MyContext } from "../context";

export async function handleCallback(ctx: CallbackQueryContext<MyContext>) {
  const data = ctx.callbackQuery.data;

  // Always answer the callback — otherwise the user sees a hanging spinner.
  // Empty answer just removes the loading state.
  await ctx.answerCallbackQuery();

  switch (data) {
    case "help":
      await ctx.reply(ctx.t("help"));
      break;
    default:
      await ctx.reply(`Unknown action: ${data}`);
  }
}
