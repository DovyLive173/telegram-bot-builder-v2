import type { Filter } from "grammy";
import type { MyContext } from "../context";

/**
 * Handles WebApp.sendData() from keyboard-button launches.
 *
 * IMPORTANT: keyboard-button launches do NOT include initData. The data
 * here is unsigned and should be treated as user-supplied input. Validate
 * structure with zod and only act on it if it matches expectations.
 *
 * If you need authenticated data, use a different launch method (#1, #3-7)
 * which provide initData.
 */
export async function handleWebAppData(ctx: Filter<MyContext, ":web_app_data">) {
  const data = ctx.message.web_app_data.data;
  const buttonText = ctx.message.web_app_data.button_text;

  let parsed: unknown;
  try {
    parsed = JSON.parse(data);
  } catch {
    return ctx.reply("Could not understand that input.");
  }

  // Validate parsed shape with zod here, then act.
  await ctx.reply(`Received "${buttonText}" data: ${JSON.stringify(parsed)}`);
}
