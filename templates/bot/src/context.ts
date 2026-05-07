import type { Context, SessionFlavor } from "grammy";
import type { ConversationFlavor } from "@grammyjs/conversations";
import type { I18nFlavor } from "@grammyjs/i18n";
import type { ParseModeFlavor } from "@grammyjs/parse-mode";
import type { HydrateFlavor } from "@grammyjs/hydrate";
import type { Env } from "./env";

export interface SessionData {
  // Shape your session here. Keep it small — large objects belong in DB.
  step?: string;
  cart?: Array<{ sku: string; qty: number }>;
  locale?: string;
}

type Base = Context & SessionFlavor<SessionData>;

export type MyContext =
  & ConversationFlavor<HydrateFlavor<ParseModeFlavor<Base>>>
  & I18nFlavor
  & {
    env: Env;
  };
