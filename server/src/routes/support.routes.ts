import { Router } from "express";
import { requireAuth, requireRole } from "../middleware/auth";
import { supportActionRateLimiter } from "../middleware/rateLimit";
import {
  createMyTicket,
  getMyTicket,
  listMyTickets,
  markMyTicketSolved,
  rateMyTicket,
  replyToMyTicket,
} from "../controllers/support.controller";

/**
 * Student self-service support. Admin endpoints live under /api/admin/support
 * (admin.routes.ts) so they inherit the admin audit log and role guard.
 * Hotel partners can be added here later: the service and schema already
 * record reporter_role.
 */
export const supportRouter = Router();
supportRouter.use(requireAuth, requireRole("student"));

supportRouter.get("/tickets", listMyTickets);
supportRouter.post("/tickets", supportActionRateLimiter, createMyTicket);
supportRouter.get("/tickets/:id", getMyTicket);
supportRouter.post("/tickets/:id/messages", supportActionRateLimiter, replyToMyTicket);
supportRouter.post("/tickets/:id/solved", markMyTicketSolved);
supportRouter.post("/tickets/:id/rating", rateMyTicket);
