import type { Conversation } from "@grammyjs/conversations";
import type { MyContext } from "../context";

/**
 * Replay-based conversation. Every incoming update re-runs this function
 * from the top, replaying past waits from a log. Rules:
 *   - No await on plain async I/O. Wrap side effects in conversation.external().
 *   - No closure state outside the conversation. State must come from
 *     conversation.session or be recomputed.
 *   - Local variables are fine — they're recomputed each replay.
 */
export async function onboarding(
  conversation: Conversation<MyContext>,
  ctx: MyContext,
) {
  await ctx.reply("What's your name?");
  const nameMsg = await conversation.waitFor("message:text");
  const name = nameMsg.message.text;

  await ctx.reply(`Nice to meet you, ${name}! What's your email?`);
  const emailMsg = await conversation.waitFor("message:text");
  const email = emailMsg.message.text.trim();

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    await ctx.reply("That doesn't look like an email — let's try again.");
    return;
  }

  await conversation.external(async () => {
    // Side effect: persist to DB. external() ensures it runs once, not on every replay.
    // await db.insert(users).values({ id: ctx.from!.id, name, email });
  });

  await ctx.reply(`All set, ${name}!`);
}
