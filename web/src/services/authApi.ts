import { API_BASE_URL } from "./config";

export type Role =
  | "student"
  | "hotel_staff"
  | "hotel_owner"
  | "mealvest_admin"
  | "university_ambassador"
  | "team_member"
  | "parent";

export interface AuthUser {
  id: string;
  role: Role;
  roles?: Role[];
  fullName: string;
  email: string;
}

export interface AuthResult {
  accessToken: string;
  refreshToken: string;
  user: AuthUser;
}

export class ApiError extends Error {
  code: string;
  status: number;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function parseErrorOrThrow(res: Response): Promise<never> {
  let body: { error?: { code?: string; message?: string } } = {};
  try {
    body = await res.json();
  } catch {
    // non-JSON error body — fall through to generic message
  }
  throw new ApiError(res.status, body.error?.code || "UNKNOWN", body.error?.message || "Something went wrong.");
}

export async function registerStudent(input: {
  fullName: string;
  email: string;
  phoneNumber: string;
  password: string;
  pin: string;
  institution: string;
  admissionNumber?: string;
}): Promise<AuthResult> {
  const res = await fetch(`${API_BASE_URL}/api/auth/register/student`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  if (!res.ok) return parseErrorOrThrow(res);
  return res.json();
}

export async function registerParent(input: { fullName: string; email: string; phoneNumber: string; password: string; pin: string }): Promise<AuthResult> {
  const res = await fetch(`${API_BASE_URL}/api/auth/register/parent`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input),
  });
  if (!res.ok) return parseErrorOrThrow(res);
  return res.json();
}

// Mirrors server/src/schemas/settlementMethodSchema.ts exactly — the
// backend is the source of truth for which fields each method needs;
// this type just keeps the frontend request shape honest against it.
export type SettlementInput =
  | { method: "mpesa_till"; tillNumber: string; tillName: string; registeredPhoneNumber: string }
  | { method: "paybill"; paybillNumber: string; accountNumber: string; paybillBusinessName: string; registeredPhoneNumber: string }
  | { method: "send_money"; phoneNumber: string; accountHolderName: string }
  | { method: "pochi_la_biashara"; pochiPhoneNumber: string; businessAccountName: string; registeredName: string }
  | { method: "bank"; bankName: string; accountName: string; accountNumber: string; branch?: string; branchCode?: string };

export async function registerHotel(input: {
  email: string;
  phoneNumber: string;
  password: string;
  pin: string;
  hotelName: string;
  businessType: string;
  location?: string;
  contactFullName: string;
  settlement: SettlementInput;
  /** Daily payout time; the server applies the fixed payout fee. */
  payout?: { mode: "daily"; payoutTime: string };
}): Promise<AuthResult & { applicationId: string }> {
  const res = await fetch(`${API_BASE_URL}/api/auth/register/hotel`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  if (!res.ok) return parseErrorOrThrow(res);
  return res.json();
}

export interface LoginPendingResult {
  status: "pending_pin";
  pendingToken: string;
  pinSet: boolean;
}

/**
 * Step 1 of 2 — password only. Never returns real tokens; the
 * mandatory PIN second factor (see verifyLoginPin/setLoginPin below)
 * is what actually completes the login.
 */
export async function login(identifier: string, password: string): Promise<LoginPendingResult> {
  const res = await fetch(`${API_BASE_URL}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ identifier, password }),
  });
  if (!res.ok) return parseErrorOrThrow(res);
  return res.json();
}

/** Step 2 — account already has a PIN. */
export async function verifyLoginPin(pendingToken: string, pin: string): Promise<AuthResult> {
  const res = await fetch(`${API_BASE_URL}/api/auth/login/verify-pin`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ pendingToken, pin }),
  });
  if (!res.ok) return parseErrorOrThrow(res);
  return res.json();
}

/** Step 2 — account has no PIN yet; this pin becomes it. */
export async function setLoginPin(pendingToken: string, pin: string): Promise<AuthResult> {
  const res = await fetch(`${API_BASE_URL}/api/auth/login/set-pin`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ pendingToken, pin }),
  });
  if (!res.ok) return parseErrorOrThrow(res);
  return res.json();
}

export async function refreshTokens(refreshToken: string): Promise<AuthResult> {
  const res = await fetch(`${API_BASE_URL}/api/auth/refresh`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ refreshToken }),
  });
  if (!res.ok) return parseErrorOrThrow(res);
  return res.json();
}

/**
 * App-lock unlock: trades the stored refresh token + the account PIN for a
 * rotated session via POST /api/auth/pin/verify. The server enforces the
 * per-account attempt lockout and rate limiting; a wrong PIN never consumes
 * the session. The PIN is only ever sent in this request body.
 */
export async function unlockWithPin(refreshToken: string, pin: string): Promise<AuthResult> {
  const res = await fetch(`${API_BASE_URL}/api/auth/pin/verify`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ refreshToken, pin }),
  });
  if (!res.ok) return parseErrorOrThrow(res);
  return res.json();
}

export async function loginWithGoogle(idToken: string, institution: string): Promise<AuthResult> {
  const res = await fetch(`${API_BASE_URL}/api/auth/google`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ idToken, institution }),
  });
  if (!res.ok) return parseErrorOrThrow(res);
  return res.json();
}

/** Always resolves — the backend responds identically whether or not the identifier matched a real account. */
export async function forgotPassword(identifier: string): Promise<{ message: string }> {
  const res = await fetch(`${API_BASE_URL}/api/auth/forgot-password`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ identifier }),
  });
  if (!res.ok) return parseErrorOrThrow(res);
  return res.json();
}

export async function resetPassword(token: string, newPassword: string): Promise<void> {
  const res = await fetch(`${API_BASE_URL}/api/auth/reset-password`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token, newPassword }),
  });
  if (!res.ok) return parseErrorOrThrow(res);
}

/** Sets or changes the signed-in user's 4-digit PIN. The server requires the current password as proof. */
export async function changePin(
  authFetch: (path: string, init?: RequestInit) => Promise<Response>,
  pin: string,
  currentPassword: string
): Promise<void> {
  const res = await authFetch("/api/auth/pin", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ pin, currentPassword }),
  });
  if (!res.ok) return parseErrorOrThrow(res);
}

export async function logoutRequest(refreshToken: string): Promise<void> {
  await fetch(`${API_BASE_URL}/api/auth/logout`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ refreshToken }),
  }).catch(() => {
    // Best-effort — even if this fails (e.g. offline), the local
    // session is cleared by the caller regardless.
  });
}

/** Redeems a one-time email-verification link token (public; the token is the proof). */
export async function confirmEmailVerification(token: string): Promise<void> {
  const res = await fetch(`${API_BASE_URL}/api/auth/verify-email/confirm`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token }),
  });
  if (!res.ok) return parseErrorOrThrow(res);
}

/** What the server reports about the signed-in user's contact verification (any role). */
export interface VerificationStatus {
  email: string;
  emailVerified: boolean;
  emailVerifiedAt: string | null;
  phoneNumber: string | null;
  phoneVerified: boolean;
  authProvider: "password" | "google";
  /** False when the server can't currently deliver that kind of message (e.g. provider not configured). */
  emailDeliveryAvailable: boolean;
  smsDeliveryAvailable: boolean;
  resendCooldownSeconds: number;
}

export interface VerificationRequestResult {
  sent: boolean;
  alreadyVerified: boolean;
  resendAfterSeconds?: number;
}

export async function getVerificationStatus(
  authFetch: (path: string, init?: RequestInit) => Promise<Response>
): Promise<VerificationStatus> {
  const res = await authFetch("/api/auth/verification-status");
  if (!res.ok) return parseErrorOrThrow(res);
  return res.json();
}

/** Sends a verification link to the signed-in user's own email. */
export async function requestEmailVerification(
  authFetch: (path: string, init?: RequestInit) => Promise<Response>
): Promise<VerificationRequestResult> {
  const res = await authFetch("/api/auth/verify-email/request", { method: "POST" });
  if (!res.ok) return parseErrorOrThrow(res);
  return res.json();
}

/** Sends a 6-digit code by SMS to the signed-in user's own phone. */
export async function requestPhoneVerification(
  authFetch: (path: string, init?: RequestInit) => Promise<Response>
): Promise<VerificationRequestResult> {
  const res = await authFetch("/api/auth/verify-phone/request", { method: "POST" });
  if (!res.ok) return parseErrorOrThrow(res);
  return res.json();
}

export async function confirmPhoneVerification(
  authFetch: (path: string, init?: RequestInit) => Promise<Response>,
  code: string
): Promise<void> {
  const res = await authFetch("/api/auth/verify-phone/confirm", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code }),
  });
  if (!res.ok) return parseErrorOrThrow(res);
}
