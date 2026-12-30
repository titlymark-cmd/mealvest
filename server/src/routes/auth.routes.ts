import { Router } from "express";
import {
  login,
  logout,
  refresh,
  registerHotel,
  registerStudent,
  registerParent,
  googleLogin,
  setPin,
  verifyPin,
  verifyLoginPin,
  setLoginPin,
  forgotPassword,
  resetPassword,
  linkGoogle,
  getVerificationStatus,
  requestEmailVerification,
  confirmEmailVerification,
  requestPhoneVerification,
  confirmPhoneVerification,
} from "../controllers/auth.controller";
import { authRateLimiter, accountRateLimiter, refreshRateLimiter, verificationRateLimiter } from "../middleware/rateLimit";
import { requireVerifiedEmailForSensitiveOps } from "../middleware/verification";
import { requireAuth } from "../middleware/auth";

export const authRouter = Router();

// mealvest_admin is deliberately absent from this router — there is no
// self-registration path for admins anywhere in the API. Admin
// accounts are created only via scripts/seedAdmin.js against the DB
// directly (see README "Creating an admin account").
authRouter.post("/register/student", authRateLimiter, registerStudent);
authRouter.post("/register/parent", authRateLimiter, registerParent);
authRouter.post("/register/hotel", authRateLimiter, registerHotel);
authRouter.post("/login", authRateLimiter, accountRateLimiter, login);
// Step 2 of login — mandatory PIN second factor. No requireAuth (see
// verifyLoginPin/setLoginPin doc comments); rate-limited the same way
// step 1 is, on top of the per-account PIN lockout underneath.
authRouter.post("/login/verify-pin", authRateLimiter, verifyLoginPin);
authRouter.post("/login/set-pin", authRateLimiter, setLoginPin);
authRouter.post("/google", authRateLimiter, googleLogin);
authRouter.post("/google/link", requireAuth, requireVerifiedEmailForSensitiveOps, authRateLimiter, linkGoogle);
authRouter.post("/refresh", refreshRateLimiter, refresh);
authRouter.post("/logout", refreshRateLimiter, logout);

// PIN quick-unlock. /pin (set/change) requires a real session +
// current password; /pin/verify deliberately does not (see
// controller doc comment) but shares the login/register rate limiter
// as defense-in-depth on top of the per-account timed lockout that
// authService.verifyPinAndRefresh already enforces.
authRouter.post("/pin", requireAuth, authRateLimiter, setPin);
authRouter.post("/pin/verify", authRateLimiter, verifyPin);

// No requireAuth on either — by definition, a caller here doesn't
// (or can't) hold a valid session. Rate-limited the same as login,
// since /forgot-password is the same "attacker fishes for valid
// accounts" surface login itself is.
authRouter.post("/forgot-password", authRateLimiter, accountRateLimiter, forgotPassword);
authRouter.post("/reset-password", authRateLimiter, resetPassword);

// Email / phone verification — every endpoint rate limited (fail-closed).
// Read-only status (authenticated) — deliberately NOT under verificationRateLimiter, so loading a screen can
// never burn the budget the actual send/confirm calls need.
authRouter.get("/verification-status", requireAuth, getVerificationStatus);
authRouter.post("/verify-email/request", requireAuth, verificationRateLimiter, requestEmailVerification);
authRouter.post("/verify-email/confirm", verificationRateLimiter, confirmEmailVerification);
authRouter.post("/verify-phone/request", requireAuth, verificationRateLimiter, requestPhoneVerification);
authRouter.post("/verify-phone/confirm", requireAuth, verificationRateLimiter, confirmPhoneVerification);
