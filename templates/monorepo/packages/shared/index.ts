import { z } from "zod";

/**
 * Shared schemas between bot and Mini App. Keep this package tiny — it
 * gets bundled into both ends.
 */

export const CheckoutRequestSchema = z.object({
  sku: z.string().min(1).max(64).regex(/^[a-z0-9_-]+$/),
});
export type CheckoutRequest = z.infer<typeof CheckoutRequestSchema>;

export const CheckoutResponseSchema = z.object({
  url: z.string().url(),
});
export type CheckoutResponse = z.infer<typeof CheckoutResponseSchema>;

export const MeResponseSchema = z.object({
  id: z.number(),
  first_name: z.string(),
  last_name: z.string().optional(),
  username: z.string().optional(),
  language_code: z.string().optional(),
  is_premium: z.boolean().optional(),
  photo_url: z.string().optional(),
});
export type MeResponse = z.infer<typeof MeResponseSchema>;

export const InvoicePayloadSchema = z.object({
  user_id: z.number(),
  sku: z.string(),
  ts: z.number(),
});
export type InvoicePayload = z.infer<typeof InvoicePayloadSchema>;
