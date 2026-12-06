import { Router } from "express";
import { requireAuth, requireRole } from "../middleware/auth";
import { auditAdminMutations } from "../services/auditLog";
import {
  getAdminOverview,
  createHotel,
  listDefaultMenuCatalogue,
  createDefaultMenuCategory,
  updateDefaultMenuCategory,
  deleteDefaultMenuCategory,
  createDefaultMenuItem,
  updateDefaultMenuItem,
  deleteDefaultMenuItem,
  initializeEmptyHotelMenuForAdmin,
  suspendHotel,
  reactivateHotel,
  updateHotelPayoutSettings,
  listHotels,
  listAllOrders,
  listWithdrawals,
  getDailyLedger,
  getTopHotels,
  getAlerts,
  listStudents,
  getStudentDetail,
  getHotelDetail,
  deleteHotel,
  getRevenueAnalytics,
  listTransactions,
  updateWithdrawalStatus,
  retryStudentWithdrawal,
  refreshStudentWithdrawal,
} from "../controllers/admin.controller";
import { updateCustomerCarePhone } from "../controllers/settings.controller";
import { adminGetTicket, adminListTickets, adminReply, adminUpdateTicket } from "../controllers/support.controller";
import {
  createSupportAgent,
  listSupportAgents,
  updateSupportAgent,
} from "../controllers/supportAgent.controller";
import {
  listAnnouncements,
  createAnnouncement,
  updateAnnouncement,
  deleteAnnouncement,
} from "../controllers/announcements.controller";
import { adminBroadcast, adminTestSend } from "../controllers/notifications.controller";
import {
  listPendingPayouts,
  triggerPayout,
  listPayoutHistory,
  retryFailedPayout,
  refreshPayoutStatus,
  previewPayoutFee,
  getCyzoraWalletBalances,
  approvePayout,
  cancelPayout,
} from "../controllers/hotelPayouts.controller";
import { getPaymentVerification, verifyPaymentDetails } from "../controllers/hotelVerification.controller";
import {
  adminNotificationRateLimiter,
  financialActionRateLimiter,
  staffManagementRateLimiter,
} from "../middleware/rateLimit";

export const adminRouter = Router();
// Audit runs BEFORE the role guard so denied attempts are recorded too (M8).
adminRouter.use(requireAuth, auditAdminMutations, requireRole("mealvest_admin"));

adminRouter.get("/overview", getAdminOverview);
adminRouter.get("/alerts", getAlerts);
adminRouter.get("/ledger", getDailyLedger);
adminRouter.get("/analytics/revenue", getRevenueAnalytics);
adminRouter.get("/hotels/top", getTopHotels);
adminRouter.get("/students", listStudents);
adminRouter.get("/students/:userId", getStudentDetail);
adminRouter.get("/default-menu", listDefaultMenuCatalogue);
adminRouter.post("/default-menu/categories", createDefaultMenuCategory);
adminRouter.patch("/default-menu/categories/:categoryId", updateDefaultMenuCategory);
adminRouter.delete("/default-menu/categories/:categoryId", deleteDefaultMenuCategory);
adminRouter.post("/default-menu/items", createDefaultMenuItem);
adminRouter.patch("/default-menu/items/:itemId", updateDefaultMenuItem);
adminRouter.delete("/default-menu/items/:itemId", deleteDefaultMenuItem);
adminRouter.post("/hotels/:hotelId/default-menu/init", initializeEmptyHotelMenuForAdmin);
adminRouter.get("/hotels", listHotels);
adminRouter.post("/hotels", createHotel);
adminRouter.get("/hotels/:hotelId", getHotelDetail);
adminRouter.delete("/hotels/:hotelId", deleteHotel);
adminRouter.patch("/hotels/:hotelId/suspend", suspendHotel);
adminRouter.patch("/hotels/:hotelId/reactivate", reactivateHotel);
adminRouter.patch("/hotels/:hotelId/payout-settings", updateHotelPayoutSettings);
adminRouter.get("/hotels/:hotelId/payment-verification", getPaymentVerification);
adminRouter.patch("/hotels/:hotelId/payment-verification/verify", financialActionRateLimiter, verifyPaymentDetails);
adminRouter.get("/orders", listAllOrders);
adminRouter.get("/withdrawals", listWithdrawals);
adminRouter.patch("/withdrawals/:withdrawalId", financialActionRateLimiter, updateWithdrawalStatus);
adminRouter.post("/withdrawals/:withdrawalId/retry", financialActionRateLimiter, retryStudentWithdrawal);
adminRouter.post("/withdrawals/:withdrawalId/refresh", financialActionRateLimiter, refreshStudentWithdrawal);
adminRouter.get("/transactions", listTransactions);
adminRouter.patch("/settings/customer-care", updateCustomerCarePhone);
adminRouter.get("/support/tickets", adminListTickets);
adminRouter.get("/support/tickets/:id", adminGetTicket);
adminRouter.post("/support/tickets/:id/messages", adminReply);
adminRouter.patch("/support/tickets/:id", adminUpdateTicket);
// Support team accounts (role support_agent). Creation is admin-only and
// audited; the password is the agent's first-login password, not a PIN.
adminRouter.get("/support-agents", listSupportAgents);
adminRouter.post("/support-agents", staffManagementRateLimiter, createSupportAgent);
adminRouter.patch("/support-agents/:agentId", staffManagementRateLimiter, updateSupportAgent);
adminRouter.get("/announcements", listAnnouncements);
adminRouter.post("/announcements", createAnnouncement);
adminRouter.patch("/announcements/:id", updateAnnouncement);
adminRouter.delete("/announcements/:id", deleteAnnouncement);
adminRouter.post("/notifications/broadcast", adminNotificationRateLimiter, adminBroadcast);
adminRouter.post("/notifications/test-send", adminNotificationRateLimiter, adminTestSend);
adminRouter.post("/payouts/trigger", financialActionRateLimiter, triggerPayout);
adminRouter.get("/payouts/pending", listPendingPayouts);
adminRouter.get("/payouts/fee-preview", previewPayoutFee);
adminRouter.get("/payouts/cyzora-wallets", getCyzoraWalletBalances);
adminRouter.get("/payouts", listPayoutHistory);
adminRouter.post("/payouts/:payoutId/retry", financialActionRateLimiter, retryFailedPayout);
adminRouter.post("/payouts/:payoutId/refresh", financialActionRateLimiter, refreshPayoutStatus);
adminRouter.post("/payouts/:payoutId/approve", financialActionRateLimiter, approvePayout);
adminRouter.post("/payouts/:payoutId/cancel", financialActionRateLimiter, cancelPayout);