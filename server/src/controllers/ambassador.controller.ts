import { Response, NextFunction } from "express";
import { AuthedRequest, invalidateUserStatusCache } from "../middleware/auth";
import { ApiError } from "../middleware/errorHandler";
import { pool } from "../config/db";
import * as ambassadorService from "../services/ambassadorService";
import * as ambassadorInviteService from "../services/universityAmbassadorInviteService";
import {
  universityQuerySchema,
  createCampaignSchema,
  updateCampaignSchema,
  submitPerformanceSchema,
  createLeadSchema,
  updateLeadSchema,
  createTicketSchema,
  updateTicketSchema,
  createTicketMessageSchema,
  addTeamMemberSchema,
  updateTeamMemberSchema,
  createTaskSchema,
  updateTaskSchema,
  generateReportSchema,
  createAnnouncementSchema,
} from "../schemas/ambassadorSchemas";

function assertDepartmentAccess(scope: { role: string; department?: string; isCentralAdmin: boolean }, department: string) {
  if (scope.isCentralAdmin || scope.role === "university_ambassador") return;
  if (scope.role !== "team_member" || scope.department !== department) {
    throw new ApiError(403, "FORBIDDEN", `You do not have permission to manage ${department.replace("_", " ")} operations.`);
  }
}

export async function getMe(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const scope = await ambassadorService.resolveUniversityScope(
      req.user!,
      req.query.universityId as string | undefined
    );
    const universitiesRes = await pool.query<{ id: string; name: string; slug: string }>(
      "SELECT id, name, slug FROM universities WHERE is_active = true ORDER BY name ASC"
    );
    res.json({
      scope,
      universities: universitiesRes.rows,
    });
  } catch (err) {
    next(err);
  }
}

export async function getUniversities(_req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const resUnis = await pool.query<{ id: string; name: string; slug: string; county: string; town: string }>(
      "SELECT id, name, slug, county, town FROM universities WHERE is_active = true ORDER BY name ASC"
    );
    res.json({ universities: resUnis.rows });
  } catch (err) {
    next(err);
  }
}

export async function getOverview(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const parsed = universityQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      throw new ApiError(400, "INVALID_QUERY", "Invalid query parameters.");
    }
    const scope = await ambassadorService.resolveUniversityScope(req.user!, parsed.data.universityId);
    const metrics = await ambassadorService.getOverviewMetrics(
      scope.universityId,
      parsed.data.range,
      parsed.data.startDate,
      parsed.data.endDate
    );
    res.json(metrics);
  } catch (err) {
    next(err);
  }
}

export async function getAnalytics(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const parsed = universityQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      throw new ApiError(400, "INVALID_QUERY", "Invalid query parameters.");
    }
    const scope = await ambassadorService.resolveUniversityScope(req.user!, parsed.data.universityId);
    const analytics = await ambassadorService.getUniversityAnalytics(
      scope.universityId,
      parsed.data.range,
      parsed.data.startDate,
      parsed.data.endDate
    );
    res.json(analytics);
  } catch (err) {
    next(err);
  }
}

export async function getMarketing(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const scope = await ambassadorService.resolveUniversityScope(
      req.user!,
      req.query.universityId as string | undefined
    );
    const data = await ambassadorService.getMarketingDepartmentData(scope.universityId);
    res.json({ universityId: scope.universityId, ...data });
  } catch (err) {
    next(err);
  }
}

export async function createCampaign(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const parsed = createCampaignSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new ApiError(400, "VALIDATION_FAILED", parsed.error.issues[0]?.message || "Invalid input.");
    }
    const scope = await ambassadorService.resolveUniversityScope(req.user!, parsed.data.universityId);
    assertDepartmentAccess(scope, "marketing");
    const created = await ambassadorService.createMarketingCampaign(scope.universityId, req.user!.id, parsed.data);

    await ambassadorService.logActivity(
      scope.universityId,
      req.user!.id,
      "Ambassador/Marketer",
      "marketing",
      "campaign_created",
      "marketing_campaigns",
      created.id,
      { title: parsed.data.title, category: parsed.data.category }
    );

    res.status(201).json(created);
  } catch (err) {
    next(err);
  }
}

export async function updateCampaign(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const parsed = updateCampaignSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new ApiError(400, "VALIDATION_FAILED", parsed.error.issues[0]?.message || "Invalid input.");
    }
    const scope = await ambassadorService.resolveUniversityScope(
      req.user!,
      req.query.universityId as string | undefined
    );
    await ambassadorService.updateMarketingCampaign(req.params.id, scope.universityId, parsed.data);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
}

export async function submitCampaignPerformance(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const parsed = submitPerformanceSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new ApiError(400, "VALIDATION_FAILED", parsed.error.issues[0]?.message || "Invalid input.");
    }
    const scope = await ambassadorService.resolveUniversityScope(
      req.user!,
      req.query.universityId as string | undefined
    );
    await ambassadorService.recordCampaignPerformance(req.params.id, req.user!.id, parsed.data);

    await ambassadorService.logActivity(
      scope.universityId,
      req.user!.id,
      "Marketer",
      "marketing",
      "campaign_reported",
      "marketing_campaigns",
      req.params.id,
      { reach: parsed.data.studentReach, clicks: parsed.data.linkClicks }
    );

    res.status(201).json({ ok: true });
  } catch (err) {
    next(err);
  }
}

export async function getHotels(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const scope = await ambassadorService.resolveUniversityScope(
      req.user!,
      req.query.universityId as string | undefined
    );
    const data = await ambassadorService.getHotelDepartmentData(scope.universityId);
    res.json({ universityId: scope.universityId, ...data });
  } catch (err) {
    next(err);
  }
}

export async function createHotelLead(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const parsed = createLeadSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new ApiError(400, "VALIDATION_FAILED", parsed.error.issues[0]?.message || "Invalid input.");
    }
    const scope = await ambassadorService.resolveUniversityScope(req.user!, parsed.data.universityId);
    const created = await ambassadorService.createHotelLead(scope.universityId, parsed.data);

    await ambassadorService.logActivity(
      scope.universityId,
      req.user!.id,
      "Hotel Officer",
      "hotels",
      "lead_created",
      "hotel_leads",
      created.id,
      { businessName: parsed.data.businessName }
    );

    res.status(201).json(created);
  } catch (err) {
    next(err);
  }
}

export async function updateHotelLead(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const parsed = updateLeadSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new ApiError(400, "VALIDATION_FAILED", parsed.error.issues[0]?.message || "Invalid input.");
    }
    const scope = await ambassadorService.resolveUniversityScope(
      req.user!,
      req.query.universityId as string | undefined
    );
    await ambassadorService.updateHotelLead(req.params.id, scope.universityId, parsed.data);

    if (parsed.data.stage) {
      await ambassadorService.logActivity(
        scope.universityId,
        req.user!.id,
        "Hotel Officer",
        "hotels",
        "pipeline_advanced",
        "hotel_leads",
        req.params.id,
        { stage: parsed.data.stage }
      );
    }

    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
}

export async function getCustomerCare(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const scope = await ambassadorService.resolveUniversityScope(
      req.user!,
      req.query.universityId as string | undefined
    );
    const data = await ambassadorService.getCustomerCareDepartmentData(scope.universityId, {
      status: req.query.status as string | undefined,
      category: req.query.category as string | undefined,
      priority: req.query.priority as string | undefined,
      search: req.query.search as string | undefined,
    });
    res.json({ universityId: scope.universityId, ...data });
  } catch (err) {
    next(err);
  }
}

export async function createSupportTicket(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const parsed = createTicketSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new ApiError(400, "VALIDATION_FAILED", parsed.error.issues[0]?.message || "Invalid input.");
    }
    const scope = await ambassadorService.resolveUniversityScope(req.user!, parsed.data.universityId);
    const created = await ambassadorService.createSupportTicket(scope.universityId, parsed.data);

    await ambassadorService.logActivity(
      scope.universityId,
      req.user!.id,
      "Support Agent",
      "customer_care",
      "ticket_created",
      "support_tickets",
      created.id,
      { ticketNumber: created.ticket_number, studentName: parsed.data.studentName }
    );

    res.status(201).json(created);
  } catch (err) {
    next(err);
  }
}

export async function getTicketDetails(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const scope = await ambassadorService.resolveUniversityScope(
      req.user!,
      req.query.universityId as string | undefined
    );
    const data = await ambassadorService.getTicketDetails(req.params.id, scope.universityId);
    res.json(data);
  } catch (err) {
    next(err);
  }
}

export async function addTicketMessage(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const parsed = createTicketMessageSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new ApiError(400, "VALIDATION_FAILED", parsed.error.issues[0]?.message || "Invalid input.");
    }
    const scope = await ambassadorService.resolveUniversityScope(
      req.user!,
      req.query.universityId as string | undefined
    );
    await ambassadorService.addTicketMessage(
      req.params.id,
      scope.universityId,
      { id: req.user!.id, fullName: "Staff Agent", role: req.user!.role },
      parsed.data.message,
      parsed.data.isInternalNote
    );
    res.status(201).json({ ok: true });
  } catch (err) {
    next(err);
  }
}

export async function updateSupportTicket(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const parsed = updateTicketSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new ApiError(400, "VALIDATION_FAILED", parsed.error.issues[0]?.message || "Invalid input.");
    }
    const scope = await ambassadorService.resolveUniversityScope(
      req.user!,
      req.query.universityId as string | undefined
    );
    await ambassadorService.updateSupportTicket(req.params.id, scope.universityId, parsed.data);

    if (parsed.data.escalatedToAdmin) {
      await ambassadorService.logActivity(
        scope.universityId,
        req.user!.id,
        "Support Agent",
        "customer_care",
        "ticket_escalated",
        "support_tickets",
        req.params.id,
        { reason: parsed.data.escalationReason }
      );
    }

    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
}

export async function getTeam(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const scope = await ambassadorService.resolveUniversityScope(
      req.user!,
      req.query.universityId as string | undefined
    );
    const data = await ambassadorService.getTeamManagementData(scope.universityId);
    res.json({ universityId: scope.universityId, ...data });
  } catch (err) {
    next(err);
  }
}

export async function addTeamMember(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const parsed = addTeamMemberSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new ApiError(400, "VALIDATION_FAILED", parsed.error.issues[0]?.message || "Invalid input.");
    }
    const scope = await ambassadorService.resolveUniversityScope(req.user!, parsed.data.universityId);
    const created = await ambassadorService.addTeamMember(scope.universityId, parsed.data);

    await ambassadorService.logActivity(
      scope.universityId,
      req.user!.id,
      "Ambassador",
      "leadership",
      "team_member_added",
      "team_members",
      created.id,
      { fullName: parsed.data.fullName, department: parsed.data.department, roleTitle: parsed.data.roleTitle }
    );

    res.status(201).json(created);
  } catch (err) {
    next(err);
  }
}

export async function updateTeamMember(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const parsed = updateTeamMemberSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new ApiError(400, "VALIDATION_FAILED", parsed.error.issues[0]?.message || "Invalid input.");
    }
    const scope = await ambassadorService.resolveUniversityScope(
      req.user!,
      req.query.universityId as string | undefined
    );
    await ambassadorService.updateTeamMember(req.params.id, scope.universityId, parsed.data);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
}

export async function getTasks(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const scope = await ambassadorService.resolveUniversityScope(
      req.user!,
      req.query.universityId as string | undefined
    );
    const data = await ambassadorService.getTasksData(scope.universityId, req.user!.id);
    res.json({ universityId: scope.universityId, ...data });
  } catch (err) {
    next(err);
  }
}

export async function createTask(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const parsed = createTaskSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new ApiError(400, "VALIDATION_FAILED", parsed.error.issues[0]?.message || "Invalid input.");
    }
    const scope = await ambassadorService.resolveUniversityScope(req.user!, parsed.data.universityId);
    const created = await ambassadorService.createTeamTask(scope.universityId, req.user!.id, parsed.data);

    await ambassadorService.logActivity(
      scope.universityId,
      req.user!.id,
      "Ambassador",
      "leadership",
      "task_created",
      "team_tasks",
      created.id,
      { title: parsed.data.title, department: parsed.data.department }
    );

    res.status(201).json(created);
  } catch (err) {
    next(err);
  }
}

export async function updateTask(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const parsed = updateTaskSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new ApiError(400, "VALIDATION_FAILED", parsed.error.issues[0]?.message || "Invalid input.");
    }
    const scope = await ambassadorService.resolveUniversityScope(
      req.user!,
      req.query.universityId as string | undefined
    );
    await ambassadorService.updateTeamTask(req.params.id, scope.universityId, parsed.data);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
}

export async function getReports(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const scope = await ambassadorService.resolveUniversityScope(
      req.user!,
      req.query.universityId as string | undefined
    );
    const reports = await ambassadorService.getUniversityReports(scope.universityId);
    res.json({ universityId: scope.universityId, reports });
  } catch (err) {
    next(err);
  }
}

export async function generateReport(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const parsed = generateReportSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new ApiError(400, "VALIDATION_FAILED", parsed.error.issues[0]?.message || "Invalid input.");
    }
    const scope = await ambassadorService.resolveUniversityScope(req.user!, parsed.data.universityId);
    const created = await ambassadorService.generateUniversityReport(
      scope.universityId,
      req.user!.id,
      parsed.data.reportType,
      parsed.data.startDate,
      parsed.data.endDate
    );

    await ambassadorService.logActivity(
      scope.universityId,
      req.user!.id,
      "Ambassador",
      "leadership",
      "report_generated",
      "university_reports",
      created.id,
      { title: created.title }
    );

    res.status(201).json(created);
  } catch (err) {
    next(err);
  }
}

export async function submitReportToAdmin(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const scope = await ambassadorService.resolveUniversityScope(
      req.user!,
      req.query.universityId as string | undefined
    );
    await ambassadorService.submitReportToAdmin(req.params.id, scope.universityId);

    await ambassadorService.logActivity(
      scope.universityId,
      req.user!.id,
      "Ambassador",
      "leadership",
      "report_submitted_admin",
      "university_reports",
      req.params.id,
      {}
    );

    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
}

export async function getAnnouncements(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const scope = await ambassadorService.resolveUniversityScope(
      req.user!,
      req.query.universityId as string | undefined
    );
    const announcements = await ambassadorService.getUniversityAnnouncements(scope.universityId);
    res.json({ universityId: scope.universityId, announcements });
  } catch (err) {
    next(err);
  }
}

export async function createAnnouncement(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const parsed = createAnnouncementSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new ApiError(400, "VALIDATION_FAILED", parsed.error.issues[0]?.message || "Invalid input.");
    }
    const scope = await ambassadorService.resolveUniversityScope(req.user!, parsed.data.universityId);
    const created = await ambassadorService.createUniversityAnnouncement(
      scope.universityId,
      req.user!.id,
      parsed.data
    );

    await ambassadorService.logActivity(
      scope.universityId,
      req.user!.id,
      "Ambassador/Admin",
      "leadership",
      "announcement_published",
      "university_announcements",
      created.id,
      { title: parsed.data.title }
    );

    res.status(201).json(created);
  } catch (err) {
    next(err);
  }
}

export async function getAdminComparison(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    if (req.user?.role !== "mealvest_admin") {
      throw new ApiError(403, "FORBIDDEN", "Only central administrators can view multi-university comparisons.");
    }
    const comparison = await ambassadorService.getCentralAdminComparison();
    res.json(comparison);
  } catch (err) {
    next(err);
  }
}


export async function updateAdminAmbassadorMembership(req: AuthedRequest, res: Response, next: NextFunction) {
  const client = await pool.connect();
  try {
    if (req.user?.role !== "mealvest_admin") {
      throw new ApiError(403, "FORBIDDEN", "Only central administrators can manage ambassador membership.");
    }
    const { action, reason } = req.body ?? {};
    if (!["suspend", "revoke", "restore"].includes(action) || typeof reason !== "string" || reason.trim().length < 8) {
      throw new ApiError(400, "VALIDATION_FAILED", "Choose suspend, revoke or restore and provide an audit reason of at least 8 characters.");
    }
    await client.query("BEGIN");
    const current = await client.query<{ assignment_id: string; user_id: string; ambassador_name: string; university_name: string; status: string; primary_role: string }>(
      `SELECT aa.id AS assignment_id, ua.user_id, ua.full_name AS ambassador_name, un.name AS university_name, aa.status, u.role AS primary_role
         FROM ambassador_assignments aa
         JOIN university_ambassadors ua ON ua.id = aa.ambassador_id
         JOIN universities un ON un.id = aa.university_id
         JOIN users u ON u.id = ua.user_id
        WHERE aa.university_id = $1 AND aa.status IN ('active','pending','suspended')
        ORDER BY aa.assigned_at DESC LIMIT 1 FOR UPDATE OF aa`,
      [req.params.universityId]
    );
    const row = current.rows[0];
    if (!row) throw new ApiError(404, "AMBASSADOR_NOT_FOUND", "No manageable ambassador membership was found for this university.");
    if (action === "restore" && row.status !== "suspended") throw new ApiError(409, "NOT_SUSPENDED", "Only a suspended membership can be restored. A revoked membership requires a new invitation.");
    if (action === "suspend" && row.status === "suspended") throw new ApiError(409, "ALREADY_SUSPENDED", "This membership is already suspended.");
    if (action === "revoke" && row.status === "revoked") throw new ApiError(409, "ALREADY_REVOKED", "This membership is already revoked.");
    const nextStatus = action === "restore" ? "active" : action === "suspend" ? "suspended" : "revoked";
    await client.query("UPDATE ambassador_assignments SET status = $2, updated_at = NOW() WHERE id = $1", [row.assignment_id, nextStatus]);
    await client.query(
      `INSERT INTO admin_audit_log (actor_user_id, actor_role, action, target_type, target_id, outcome, metadata, ip)
       VALUES ($1, 'mealvest_admin', $2, 'ambassador_membership', $3, 'success', $4::jsonb, $5)`,
      [req.user!.id, `ambassador_membership_${action}`, row.assignment_id,
       JSON.stringify({ userId: row.user_id, ambassadorName: row.ambassador_name, universityName: row.university_name, previousStatus: row.status, newStatus: nextStatus, reason: reason.trim() }),
       req.ip || null]
    );
    await client.query("COMMIT");
    res.json({ ok: true, status: nextStatus, ambassadorName: row.ambassador_name, universityName: row.university_name });
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    next(err);
  } finally {
    client.release();
  }
}


export async function createAdminAmbassadorInvite(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    if (req.user?.role !== "mealvest_admin") {
      throw new ApiError(403, "FORBIDDEN", "Only central administrators can invite university ambassadors.");
    }
    const { universityId, fullName, email, phoneNumber } = req.body ?? {};
    if (![universityId, fullName, email, phoneNumber].every((v) => typeof v === "string" && v.trim())) {
      throw new ApiError(400, "VALIDATION_FAILED", "University, full name, email and phone number are required.");
    }
    const result = await ambassadorInviteService.createUniversityAmbassadorInvite({ universityId, fullName, email, phoneNumber });
    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
}

export async function resendAdminAmbassadorInvite(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    if (req.user?.role !== "mealvest_admin") {
      throw new ApiError(403, "FORBIDDEN", "Only central administrators can resend ambassador invitations.");
    }
    const result = await ambassadorInviteService.resendUniversityAmbassadorInvite(req.params.userId);
    res.json(result);
  } catch (err) {
    next(err);
  }
}


export async function markAdminAmbassadorInviteSent(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    if (req.user?.role !== "mealvest_admin") {
      throw new ApiError(403, "FORBIDDEN", "Only central administrators can confirm ambassador invitations were sent.");
    }
    const result = await ambassadorInviteService.markUniversityAmbassadorInviteSent(req.params.userId);
    res.json(result);
  } catch (err) {
    next(err);
  }
}


export async function createExistingAccountMembershipApproval(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    if (req.user?.role !== "mealvest_admin") throw new ApiError(403, "FORBIDDEN", "Only central administrators can approve existing student accounts.");
    const { universityId, fullName, email, reason } = req.body ?? {};
    if (![universityId, fullName, email, reason].every(v => typeof v === "string" && v.trim())) {
      throw new ApiError(400, "VALIDATION_FAILED", "University, full name, existing account email and approval reason are required.");
    }
    const result = await ambassadorInviteService.createExistingAccountMembershipApproval({
      universityId, fullName, email, reason, approvedBy: req.user!.id,
    });
    res.status(201).json(result);
  } catch (err) { next(err); }
}

export async function acceptExistingAccountMembership(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const { token } = req.body ?? {};
    if (typeof token !== "string") throw new ApiError(400, "VALIDATION_FAILED", "Membership acceptance token is required.");
    const result = await ambassadorInviteService.acceptExistingAccountMembership(req.user!.id, token);
    invalidateUserStatusCache(req.user!.id);
    res.json({ ok: true, ...result });
  } catch (err) { next(err); }
}
