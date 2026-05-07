import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

/**
 * Telegram users. Keyed by Telegram user ID (bigint — IDs can exceed 2^32).
 * Store the minimum needed; add columns as your bot evolves.
 */
export const users = pgTable("users", {
  id: bigint("id", { mode: "number" }).primaryKey(),
  username: text("username"),
  first_name: text("first_name").notNull(),
  last_name: text("last_name"),
  language_code: text("language_code"),
  is_premium: boolean("is_premium").default(false).notNull(),
  is_active: boolean("is_active").default(true).notNull(), // false if user blocked the bot (403)
  created_at: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  last_seen_at: timestamp("last_seen_at", { withTimezone: true }).defaultNow().notNull(),
});

/**
 * Star payments. Idempotent on telegram_payment_charge_id.
 * Telegram may redeliver successful_payment on network errors.
 */
export const payments = pgTable("payments", {
  charge_id: text("charge_id").primaryKey(),         // telegram_payment_charge_id
  provider_charge_id: text("provider_charge_id"),    // empty for Stars
  user_id: bigint("user_id", { mode: "number" }).references(() => users.id).notNull(),
  sku: text("sku").notNull(),
  stars: integer("stars").notNull(),
  currency: text("currency").notNull(),              // "XTR" for Stars
  refunded_at: timestamp("refunded_at", { withTimezone: true }),
  created_at: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

/**
 * Star subscriptions. One charge_id per subscription. Renewal generates
 * another successful_payment with the SAME charge_id — extend paid_until.
 */
export const subscriptions = pgTable("subscriptions", {
  charge_id: text("charge_id").primaryKey(),
  user_id: bigint("user_id", { mode: "number" }).references(() => users.id).notNull(),
  plan: text("plan").notNull(),
  paid_until: timestamp("paid_until", { withTimezone: true }).notNull(),
  is_active: boolean("is_active").default(true).notNull(),
  is_canceled: boolean("is_canceled").default(false).notNull(),
  created_at: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

/**
 * Referral attribution. Idempotent on user_id — first attribution wins.
 */
export const referrals = pgTable("referrals", {
  user_id: bigint("user_id", { mode: "number" }).primaryKey().references(() => users.id),
  ref_code: text("ref_code").notNull(),
  attributed_at: timestamp("attributed_at", { withTimezone: true }).defaultNow().notNull(),
});

/**
 * Webhook update audit (optional — useful for debugging redeliveries).
 * Keep retention short (e.g. 7 days) to avoid unbounded growth.
 */
export const updates_audit = pgTable("updates_audit", {
  update_id: bigint("update_id", { mode: "number" }).primaryKey(),
  kind: text("kind").notNull(),
  user_id: bigint("user_id", { mode: "number" }),
  received_at: timestamp("received_at", { withTimezone: true }).defaultNow().notNull(),
  raw: jsonb("raw"),
});
