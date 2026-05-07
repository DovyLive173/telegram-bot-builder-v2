import { Menu } from "@grammyjs/menu";
import type { MyContext } from "../context";

/**
 * Stateful interactive menu. Register with `bot.use(mainMenu)` BEFORE
 * the handlers that use it. Reply with `{ reply_markup: mainMenu }`.
 */
export const mainMenu = new Menu<MyContext>("main")
  .text("🛒 Catalog", async (ctx) => {
    await ctx.editMessageText("Opening catalog…");
  })
  .text("📦 Orders", async (ctx) => {
    await ctx.editMessageText("Your orders…");
  })
  .row()
  .text("⚙️ Settings", async (ctx) => {
    await ctx.editMessageText("Settings…");
  })
  .text("ℹ️ Help", async (ctx) => {
    await ctx.editMessageText(ctx.t("help"));
  });
