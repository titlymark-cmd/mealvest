import { Router } from "express";
import { requireAuth, requireRole } from "../middleware/auth";
import { auditAdminMutations } from "../services/auditLog";
import {
  adminGetTicket,
  adminListTickets,
  adminReply,
  adminUpdateTicket,
} from "../controllers/support.controller";

/**
 * Central support desk.
 *
 * Deliberately a separate router from /api/admin: a support_agent may reach
 * the support queue and nothing else, so the blast radius of a compromised
 * support login is the tickets themselves. Admins keep every /api/admin
 * route, including the same four support endpoints.
 *
 * Mounted at /api/support-desk. The web console calls this path for both
 * roles so the screen does not need to know which role is signed in.
 */
export const supportDeskRouter = Router();

supportDeskRouter.use(
  requireAuth,
  auditAdminMutations,
  requireRole("mealvest_admin", "support_agent")
);

supportDeskRouter.get("/tickets", adminListTickets);
supportDeskRouter.get("/tickets/:id", adminGetTicket);
supportDeskRouter.post("/tickets/:id/messages", adminReply);
supportDeskRouter.patch("/tickets/:id", adminUpdateTicket);
