import { Router } from "express";
import { requireAuth, requireRole } from "../middleware/auth";
import { financialActionRateLimiter } from "../middleware/rateLimit";
import {
  createFamilyRelationship,
  listParentRelationships,
  listStudentFamilyRequests,
  respondToFamilyRequest,
  updateFamilyWalletControls,
  revokeFamilyRelationship,
  getParentProfile,
  updateParentProfile,
} from "../controllers/family.controller";

export const familyRouter = Router();
familyRouter.use(requireAuth);
familyRouter.get("/profile", requireRole("parent"), getParentProfile);
familyRouter.patch("/profile", requireRole("parent"), financialActionRateLimiter, updateParentProfile);
familyRouter.get("/relationships", requireRole("parent"), listParentRelationships);
familyRouter.post("/relationships", requireRole("parent"), financialActionRateLimiter, createFamilyRelationship);
familyRouter.put("/relationships/:relationshipId/controls", requireRole("parent"), financialActionRateLimiter, updateFamilyWalletControls);
familyRouter.patch("/relationships/:relationshipId/revoke", requireRole("parent"), financialActionRateLimiter, revokeFamilyRelationship);
familyRouter.get("/requests", requireRole("student"), listStudentFamilyRequests);
familyRouter.patch("/requests/:relationshipId", requireRole("student"), financialActionRateLimiter, respondToFamilyRequest);
