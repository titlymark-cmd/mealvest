import { z } from "zod";

/**
 * Support-team management (admin only). The password is the initial one the
 * agent types on their first login; the normal PIN second factor is set at
 * that point, so no PIN is ever handled here.
 */
export const createSupportAgentSchema = z.object({
  fullName: z.string().min(2, "Enter the agent's full name.").max(120),
  email: z.string().email("Enter a valid email address.").max(254),
  phoneNumber: z.string().min(9, "Enter a phone number.").max(20),
  password: z
    .string()
    .min(8, "The temporary password must be at least 8 characters.")
    .max(128, "Keep the password under 128 characters."),
});

export const updateSupportAgentSchema = z
  .object({
    fullName: z.string().min(2, "Enter the agent's full name.").max(120).optional(),
    isActive: z.boolean().optional(),
  })
  .refine((v) => v.fullName !== undefined || v.isActive !== undefined, {
    message: "Nothing to update.",
  });

/**
 * Hand-written output types. Under this project's `strict: false` tsconfig,
 * zod's parse results are narrowed to optional properties, so the controllers
 * assert these shapes at the boundary; runtime validation is still the zod
 * schemas above.
 */
export type CreateSupportAgentInput = {
  fullName: string;
  email: string;
  phoneNumber: string;
  password: string;
};

export type UpdateSupportAgentInput = {
  fullName?: string;
  isActive?: boolean;
};
