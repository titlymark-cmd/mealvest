import { Router } from "express";
import multer from "multer";
import { requireAuth, requireRole } from "../middleware/auth";
import { MAX_IMAGE_BYTES } from "../services/storageService";
import {
  getHotelDashboard,
  getHotelWeeklyRevenue,
  getHotelPayouts,
  listHotelStudents,
  updateHotelLocation,
  verifyQr,
  redeemQr,
  listHotelOrders,
  markOrderReady,
  listOwnMenu,
  addMenuItem,
  updateMenuItem,
  deleteMenuItem,
  uploadImage,
} from "../controllers/hotel.controller";
import {
  listStaff,
  getStaffMember,
  createStaff,
  resendStaffInvite,
  deactivateStaff,
  reactivateStaff,
} from "../controllers/hotelStaff.controller";
import { staffManagementRateLimiter } from "../middleware/rateLimit";
import { requireVerifiedEmailForSensitiveOps } from "../middleware/verification";
import { getOnboardingStatus, updateOnboardingStatus } from "../controllers/settings.controller";

// Memory storage — files are small (4MB cap, enforced here AND again
// in storageService as defense in depth) and are streamed straight
// through to Supabase Storage, never written to local disk.
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_IMAGE_BYTES } });

export const hotelRouter = Router();
hotelRouter.use(requireAuth);

/**
 * Split by role:
 *   - hotel_staff: day-to-day counter operations only — view the
 *     dashboard, view incoming orders, scan/verify/redeem QR codes.
 *     hotel_staff does NOT automatically inherit hotel_owner powers.
 *   - hotel_owner only: anything that changes the business itself —
 *     settlement/location details and menu management.
 *   - mealvest_admin: read-only oversight — dashboard, orders, menu
 *     VIEW only, for any hotel (via ?hotelId=, resolved in the
 *     controller). Deliberately NOT granted on QR verify/redeem or
 *     menu editing — an admin can look at any hotel's operations for
 *     oversight, but cannot act as that hotel's own staff (redeem a
 *     meal, change a price) without actually being that hotel's
 *     account. This keeps "admin can see" from silently becoming
 *     "admin can act as," which would blur an audit trail that's
 *     supposed to distinguish the two.
 */
hotelRouter.get("/dashboard", requireRole("hotel_staff", "hotel_owner", "mealvest_admin"), getHotelDashboard);
hotelRouter.get("/onboarding", requireRole("hotel_owner"), getOnboardingStatus);
hotelRouter.patch("/onboarding", requireRole("hotel_owner"), updateOnboardingStatus);
hotelRouter.get("/revenue/weekly", requireRole("hotel_staff", "hotel_owner", "mealvest_admin"), getHotelWeeklyRevenue);
hotelRouter.get("/orders", requireRole("hotel_staff", "hotel_owner", "mealvest_admin"), listHotelOrders);
hotelRouter.get("/menu", requireRole("hotel_staff", "hotel_owner", "mealvest_admin"), listOwnMenu);
hotelRouter.get("/students", requireRole("hotel_owner", "mealvest_admin"), listHotelStudents);
// Money screens are owner-only (staff see the counter-ops dashboard, not settlement history).
hotelRouter.get("/payouts", requireRole("hotel_owner", "mealvest_admin"), getHotelPayouts);

hotelRouter.patch("/orders/:orderId/ready", requireRole("hotel_staff", "hotel_owner"), markOrderReady);
hotelRouter.post("/qr/verify", requireRole("hotel_staff", "hotel_owner"), verifyQr);
hotelRouter.post("/qr/redeem", requireRole("hotel_staff", "hotel_owner"), redeemQr);
hotelRouter.patch("/location", requireRole("hotel_owner"), updateHotelLocation);
hotelRouter.post("/upload-image", requireRole("hotel_owner"), upload.single("image"), uploadImage);
hotelRouter.post("/menu", requireRole("hotel_owner"), addMenuItem);
hotelRouter.patch("/menu/:itemId", requireRole("hotel_staff", "hotel_owner"), updateMenuItem);
hotelRouter.delete("/menu/:itemId", requireRole("hotel_owner"), deleteMenuItem);

// Staff management — OWNER ONLY. Staff accounts can never reach any of these, and the hotel
// is always resolved from the owner's own account (never from the request). Deactivation is
// deliberately NOT behind the verified-email policy: removing someone's access must always work.
hotelRouter.get("/staff", requireRole("hotel_owner"), listStaff);
hotelRouter.post("/staff", requireRole("hotel_owner"), staffManagementRateLimiter, createStaff);
hotelRouter.get("/staff/:staffUserId", requireRole("hotel_owner"), getStaffMember);
hotelRouter.post("/staff/:staffUserId/resend-invite", requireRole("hotel_owner"), staffManagementRateLimiter, requireVerifiedEmailForSensitiveOps, resendStaffInvite);
hotelRouter.post("/staff/:staffUserId/deactivate", requireRole("hotel_owner"), staffManagementRateLimiter, deactivateStaff);
hotelRouter.post("/staff/:staffUserId/reactivate", requireRole("hotel_owner"), staffManagementRateLimiter, requireVerifiedEmailForSensitiveOps, reactivateStaff);
