import { z } from "zod";
import { settlementMethodSchema } from "./settlementMethodSchema";
import { payoutConfigSchema } from "./payoutModeSchema";

// Simple, non-aggressive password rule per the spec: length only.
// Max length (M5/L6): bcrypt only uses the first 72 BYTES of its input
// and silently ignores the rest, so a longer password would give a false
// sense of strength (two passwords sharing a 72-byte prefix are equal).
export const PASSWORD_MAX_BYTES = 72;
const passwordSchema = z
  .string()
  .min(8, "Password must be at least 8 characters.")
  .refine((v) => Buffer.byteLength(v, "utf8") <= PASSWORD_MAX_BYTES, {
    message: `Password must be at most ${PASSWORD_MAX_BYTES} bytes (about 72 plain characters).`,
  });

export const emailSchema = z.string().trim().max(254, "Email address is too long.").email("Enter a valid email address.");
export const phoneSchema = z.string().trim().min(9, "Enter a valid phone number.").max(20, "Enter a valid phone number.");

// Exactly 4 digits, nothing else — same "simple, non-aggressive" rule
// as the password above. The 4-attempt lockout (see authService
// PIN_MAX_ATTEMPTS) is what actually limits brute-forcing a 4-digit
// space, not a complexity requirement on the PIN itself.
export const pinSchema = z.string().regex(/^\d{4}$/, "PIN must be exactly 4 digits.");

export const registerStudentSchema = z.object({
  fullName: z.string().trim().min(1, "Full name is required.").max(120),
  email: emailSchema,
  phoneNumber: phoneSchema,
  password: passwordSchema,
  pin: pinSchema,
  institution: z.string().trim().min(2, "University or college name is required.").max(160),
  admissionNumber: z.string().trim().max(60).optional(),
});

/**
 * Full hotel partner registration schema exists (business details,
 * contact person, settlement, commercial plan) — but per MVP1 scope,
 * only the KEY fields are actually REQUIRED here. Everything else
 * stays optional/defaulted, so the frontend form only has to collect
 * what genuinely matters to get a hotel operating: identity, who to
 * contact, and how to pay them. The richer optional fields (KRA PIN,
 * opening hours, branch count, etc.) are still accepted if sent —
 * nothing was removed from the data model — they're just not
 * required to complete registration. Filling those in becomes an
 * MVP2 "complete your hotel profile" flow, same pattern as the
 * student profile-completeness screen.
 */
export const registerParentSchema = z.object({
  fullName: z.string().trim().min(1, "Full name is required.").max(120),
  email: emailSchema, phoneNumber: phoneSchema, password: passwordSchema, pin: pinSchema,
});
export type RegisterParentInput = z.infer<typeof registerParentSchema>;
export const registerHotelSchema = z.object({
  // Login credentials — required
  email: emailSchema,
  phoneNumber: phoneSchema,
  password: passwordSchema,
  pin: pinSchema,

  // Key business identity — required
  hotelName: z.string().trim().min(1, "Hotel name is required.").max(120),
  businessType: z.enum(["hotel", "restaurant", "cafeteria", "canteen", "food_kiosk", "cafe", "catering", "other"]),
  location: z.string().trim().max(160).optional(),

  // Everything below this line: MVP2 profile-completion fields.
  businessRegistrationNumber: z.string().trim().max(60).optional(),
  kraPin: z.string().trim().max(20).optional(),
  county: z.string().trim().max(80).optional(),
  town: z.string().trim().max(80).optional(),
  landmark: z.string().trim().max(160).optional(),
  whatsappNumber: z.string().trim().max(20).optional(),
  description: z.string().trim().max(500).optional(),
  openingTime: z.string().trim().max(10).optional(),
  closingTime: z.string().trim().max(10).optional(),
  daysOpen: z.array(z.enum(["mon", "tue", "wed", "thu", "fri", "sat", "sun"])).optional().default([]),
  branchesCount: z.number().int().min(1).optional(),
  employeesCount: z.number().int().min(0).optional(),

  // Owner/contact details — the person's NAME is a key detail
  // (needed for the account to mean anything); position/ID/preferred
  // contact channel are MVP2 refinements with sensible defaults.
  contactFullName: z.string().trim().min(1, "Owner's full name is required.").max(120),
  contactPosition: z.enum(["owner", "manager", "director", "authorized_representative"]).optional().default("owner"),
  contactPhone: phoneSchema.optional(), // falls back to the login phoneNumber if omitted — see authService.registerHotel
  contactEmail: emailSchema.optional(),
  contactIdNumber: z.string().trim().max(30).optional(),
  preferredContactMethod: z.enum(["sms", "whatsapp", "email"]).optional().default("sms"),

  // Settlement/payment details — a key detail (how the hotel actually
  // gets paid), kept required. The frontend form only exposes one
  // method (M-Pesa Till) for MVP1, but the schema still accepts any
  // of the 5 — nothing here was trimmed from the backend's side.
  settlement: settlementMethodSchema,

  // Daily payout time. Optional so older clients receive the default
  // daily schedule on the server.
  // There is deliberately NO payout-fee field here — the backend applies
  // the fixed rate (src/lib/hotelCommission.ts); a registrant can
  // never choose it. (.strict() inside payoutConfigSchema rejects any
  // extra key such as commissionPercent.)
  payout: payoutConfigSchema.optional(),

  // Commercial plan — optional. Omitting it assigns the lowest-fee
  // active plan automatically (see authService.registerHotel), so a
  // hotel isn't blocked on picking a plan during MVP1 sign-up; an
  // admin or the hotel itself can change it later.
  commercialPlanId: z.string().uuid("Choose a valid commercial plan.").optional(),
});

// `identifier` accepts either email or phone number — see migration
// 009 for why phone_number is the primary identifier while email
// stays supported as a secondary login path.
export const loginSchema = z.object({
  identifier: z.string().trim().min(1, "Email or phone number is required.").max(254, "Email or phone number is too long."),
  password: z.string().min(1, "Password is required.").max(1024, "Incorrect email/phone or password."),
});

export const refreshSchema = z.object({
  refreshToken: z.string().min(1, "Refresh token is required.").max(256, "Invalid refresh token."),
});

// Set/replace the caller's PIN — always via an authenticated request
// (requireAuth), never anonymously. currentPassword is required so a
// PIN can't be silently swapped by whoever is holding an already-open
// session (e.g. someone else picks up an unlocked phone) — same
// re-authentication principle a bank app applies to changing a PIN.
export const setPinSchema = z.object({
  pin: pinSchema,
  currentPassword: z.string().min(1, "Enter your current password to confirm this change."),
});

// PIN-unlock — trades a still-valid refresh token + PIN for a fresh
// token pair, without needing the full password again. See
// authService.verifyPinAndRefresh.
export const verifyPinSchema = z.object({
  refreshToken: z.string().min(1, "Refresh token is required.").max(256, "Invalid refresh token."),
  pin: pinSchema,
});

// Step 2 of a fresh password login — redeems the opaque pendingToken
// from step 1 (see authService.login) plus the 4-digit PIN. Used by
// both /auth/login/verify-pin (account already has a PIN) and
// /auth/login/set-pin (account doesn't have one yet, this pin becomes
// it) — same shape either way.
export const loginPinSchema = z.object({
  pendingToken: z.string().min(1, "pendingToken is required."),
  pin: pinSchema,
});

export const forgotPasswordSchema = z.object({
  identifier: z.string().trim().min(1, "Email or phone number is required.").max(254, "Email or phone number is too long."),
});

export const resetPasswordSchema = z.object({
  token: z.string().min(1, "Reset token is required.").max(256, "Invalid reset token."),
  newPassword: passwordSchema,
});

export type RegisterStudentInput = z.infer<typeof registerStudentSchema>;
export type RegisterHotelInput = z.infer<typeof registerHotelSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type SetPinInput = z.infer<typeof setPinSchema>;
export type VerifyPinInput = z.infer<typeof verifyPinSchema>;
