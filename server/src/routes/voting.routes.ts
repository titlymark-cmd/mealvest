import { Router } from "express";
import { requestVoteOtp, castVote, listVotableHotels, getVoteStats, activateVotersForHotel, createVotingHotel, getVotesVisibility, setVotesVisibility } from "../controllers/voting.controller";
import { requireAuth, requireRole } from "../middleware/auth";
import { voteCastRateLimiter, voteOtpRateLimiter } from "../middleware/rateLimit";
import { auditAdminMutations } from "../services/auditLog";

export const votingRouter = Router();

// Public voting endpoints (phone OTP is the proof)
votingRouter.post("/otp", voteOtpRateLimiter, requestVoteOtp);
votingRouter.post("/cast", voteCastRateLimiter, castVote);
votingRouter.get("/hotels", listVotableHotels);
votingRouter.get("/stats", getVoteStats);

// Admin: activate voters when a hotel is partnered
votingRouter.post("/hotels/:hotelId/activate", requireAuth, auditAdminMutations, requireRole("mealvest_admin"), activateVotersForHotel);
votingRouter.post("/admin/hotels", requireAuth, auditAdminMutations, requireRole("mealvest_admin"), createVotingHotel);
votingRouter.get("/admin/visibility", requireAuth, auditAdminMutations, requireRole("mealvest_admin"), getVotesVisibility);
votingRouter.post("/admin/visibility", requireAuth, auditAdminMutations, requireRole("mealvest_admin"), setVotesVisibility);
