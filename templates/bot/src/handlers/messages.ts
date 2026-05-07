import type { Filter } from "grammy";
import type { MyContext } from "../context";

export async function handleText(ctx: Filter<MyContext, "message:text">) {
  await ctx.reply(`You said: ${ctx.message.text}`);
}
