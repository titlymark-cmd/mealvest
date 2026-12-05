import { z } from "zod";

/**
 * Self-service support (student "Help & support" page, admin queue).
 * The ambassador desk keeps its own schemas in ambassadorSchemas.ts; the
 * category list here must stay in step with migration 059's CHECK.
 */
export const SUPPORT_CATEGORIES = [
  "payment_issues",
  "refund_or_transaction",
  "qr_meal_pass_issues",
  "meal_plan_issues",
  "hotel_complaints",
  "login_problems",
  "account_issues",
  "bug_report",
  "general_inquiries",
] as const;

export type SupportCategory = (typeof SUPPORT_CATEGORIES)[number];

/** Free text from users is stored and later rendered as plain text only. */
const text = (min: number, max: number, tooShort: string) =>
  z
    .string()
    .trim()
    .min(min, tooShort)
    .max(max, `Please keep this under ${max} characters.`)
    // Strip control characters (except newline/tab) so stored text can't
    // carry terminal escapes into logs or exports.
    .transform((s) => s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ""));

export const createSupportTicketSchema = z.object({
  category: z.enum(SUPPORT_CATEGORIES),
  subject: text(3, 120, "Add a short title for your issue."),
  description: text(10, 3000, "Tell us a bit more (at least 10 characters)."),
  relatedOrderId: z.string().uuid().optional(),
  // The in-app route the student was on. Never a full URL.
  pagePath: z
    .string()
    .trim()
    .max(200)
    .regex(/^\/[A-Za-z0-9/_\-]*$/, "Invalid page path.")
    .optional(),
});

export const supportReplySchema = z.object({
  message: text(1, 3000, "Write a message first."),
});

export const supportRatingSchema = z.object({
  rating: z.number().int().min(1).max(5),
});

export const adminSupportReplySchema = z.object({
  message: text(1, 3000, "Write a message first."),
  isInternalNote: z.boolean().default(false),
});

export const adminSupportUpdateSchema = z
  .object({
    status: z.enum(["open", "assigned", "in_progress", "escalated", "resolved", "closed"]).optional(),
    priority: z.enum(["low", "medium", "high", "urgent"]).optional(),
  })
  .refine((v) => v.status !== undefined || v.priority !== undefined, { message: "Nothing to update." });

export const adminSupportListSchema = z.object({
  status: z.enum(["open", "assigned", "in_progress", "escalated", "resolved", "closed", "active"]).optional(),
  search: z.string().trim().max(100).optional(),
});

export type CreateSupportTicketInput = z.infer<typeof createSupportTicketSchema>;
