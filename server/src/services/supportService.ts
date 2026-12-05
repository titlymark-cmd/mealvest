import { PoolClient } from "pg";
import { pool } from "../config/db";
import { ApiError } from "../middleware/errorHandler";
import { withTransaction } from "../lib/tx";
import { CreateSupportTicketInput, SupportCategory } from "../schemas/supportSchemas";
import * as notificationEvents from "./notificationEvents";

/**
 * Self-service support. Tickets live in the same support_tickets table the
 * ambassador Customer Care desk uses (migration 058/059), so a ticket raised
 * here is visible to:
 *   - the central admin queue (always), and
 *   - the ambassador desk of the reporter's university (when they have one).
 *
 * Ownership rule: every student-facing query filters on
 * student_user_id = the authenticated user. A ticket id alone is never
 * enough to read or write a ticket (no IDOR).
 *
 * Internal notes (is_internal_note = true) are staff-only and are never
 * returned by any student-facing function.
 */

/** At most this many unresolved tickets per user, to stop queue flooding. */
export const MAX_OPEN_TICKETS_PER_USER = 5;

const ACTIVE_STATUSES = ["open", "assigned", "in_progress", "escalated"] as const;

/** Money and meal-access problems jump the queue; students don't choose priority. */
export function priorityFor(category: SupportCategory): "medium" | "high" {
  switch (category) {
    case "payment_issues":
    case "refund_or_transaction":
    case "qr_meal_pass_issues":
      return "high";
    default:
      return "medium";
  }
}

/** Sequence-backed, so two tickets can never get the same number. */
export async function nextTicketNumber(db: Pick<PoolClient, "query"> = pool): Promise<string> {
  const r = await db.query<{ n: string }>("SELECT nextval('support_ticket_number_seq')::text AS n");
  return `MV-${r.rows[0].n}`;
}

interface ReporterProfile {
  fullName: string;
  phone: string | null;
  universityId: string | null;
}

async function studentProfile(db: Pick<PoolClient, "query">, userId: string): Promise<ReporterProfile> {
  const r = await db.query<{ full_name: string; phone_number: string | null; university_id: string | null; email: string | null }>(
    `SELECT s.full_name, u.phone_number, s.university_id, u.email
       FROM users u JOIN students s ON s.user_id = u.id
      WHERE u.id = $1`,
    [userId]
  );
  const row = r.rows[0];
  if (!row) throw new ApiError(404, "PROFILE_NOT_FOUND", "Student profile not found.");
  return { fullName: row.full_name || row.email || "Student", phone: row.phone_number, universityId: row.university_id };
}

// ---------------------------------------------------------------------------
// Student side
// ---------------------------------------------------------------------------

export interface StudentTicketSummary {
  id: string;
  ticketNumber: string;
  category: string;
  subject: string;
  status: string;
  createdAt: string;
  updatedAt: string;
  lastReplyAt: string | null;
  relatedOrderId: string | null;
  csatRating: number | null;
}

function toSummary(t: Record<string, any>): StudentTicketSummary {
  return {
    id: t.id,
    ticketNumber: t.ticket_number,
    category: t.category,
    // Tickets raised by an agent before 059 have no subject; fall back to the first line.
    subject: t.subject || String(t.description || "").split("\n")[0].slice(0, 120),
    status: t.status,
    createdAt: t.created_at,
    updatedAt: t.updated_at,
    lastReplyAt: t.last_reply_at,
    relatedOrderId: t.related_order_id,
    csatRating: t.csat_rating,
  };
}

export async function listMyTickets(userId: string): Promise<StudentTicketSummary[]> {
  const r = await pool.query(
    `SELECT id, ticket_number, category, subject, description, status, created_at, updated_at,
            last_reply_at, related_order_id, csat_rating
       FROM support_tickets
      WHERE student_user_id = $1
      ORDER BY (status IN ('resolved', 'closed')), updated_at DESC
      LIMIT 100`,
    [userId]
  );
  return r.rows.map(toSummary);
}

export async function createMyTicket(userId: string, input: CreateSupportTicketInput) {
  const created = await withTransaction(async (client) => {
    // Serialise ticket creation per user so the open-ticket cap can't be
    // raced by parallel submits.
    await client.query("SELECT pg_advisory_xact_lock(hashtext('support:' || $1))", [userId]);

    const open = await client.query<{ n: string }>(
      `SELECT COUNT(*)::text AS n FROM support_tickets
        WHERE student_user_id = $1 AND status = ANY($2::text[])`,
      [userId, ACTIVE_STATUSES]
    );
    if (Number(open.rows[0].n) >= MAX_OPEN_TICKETS_PER_USER) {
      throw new ApiError(
        409,
        "TOO_MANY_OPEN_TICKETS",
        `You already have ${MAX_OPEN_TICKETS_PER_USER} open requests. Please add to one of those instead.`
      );
    }

    if (input.relatedOrderId) {
      // Only the student's own orders can be attached.
      const order = await client.query("SELECT 1 FROM orders WHERE id = $1 AND user_id = $2", [input.relatedOrderId, userId]);
      if (order.rows.length === 0) throw new ApiError(404, "ORDER_NOT_FOUND", "We couldn't find that order on your account.");

      const dup = await client.query<{ id: string; ticket_number: string }>(
        `SELECT id, ticket_number FROM support_tickets
          WHERE student_user_id = $1 AND related_order_id = $2 AND status = ANY($3::text[])
          LIMIT 1`,
        [userId, input.relatedOrderId, ACTIVE_STATUSES]
      );
      if (dup.rows[0]) {
        throw new ApiError(
          409,
          "TICKET_ALREADY_OPEN",
          `You already have an open request about this order (${dup.rows[0].ticket_number}). Add your message there.`
        );
      }
    }

    const profile = await studentProfile(client, userId);
    const ticketNumber = await nextTicketNumber(client);
    const r = await client.query<{ id: string; ticket_number: string; created_at: string }>(
      `INSERT INTO support_tickets (
         ticket_number, university_id, student_user_id, student_name, student_phone,
         category, priority, description, subject, related_order_id, page_path,
         source, reporter_role, status
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'self_service', 'student', 'open')
       RETURNING id, ticket_number, created_at`,
      [
        ticketNumber,
        profile.universityId,
        userId,
        profile.fullName,
        profile.phone,
        input.category,
        priorityFor(input.category),
        input.description,
        input.subject,
        input.relatedOrderId ?? null,
        input.pagePath ?? null,
      ]
    );
    return r.rows[0];
  });

  notificationEvents.supportTicketCreated(created.id, created.ticket_number, input.subject);
  return { id: created.id, ticketNumber: created.ticket_number, createdAt: created.created_at };
}

export async function getMyTicket(userId: string, ticketId: string) {
  const t = await pool.query(
    `SELECT st.id, st.ticket_number, st.category, st.subject, st.description, st.status, st.created_at,
            st.updated_at, st.last_reply_at, st.related_order_id, st.csat_rating, st.resolved_at,
            h.name AS related_hotel_name, o.amount AS related_order_amount, o.created_at AS related_order_date
       FROM support_tickets st
       LEFT JOIN orders o ON o.id = st.related_order_id AND o.user_id = st.student_user_id
       LEFT JOIN hotels h ON h.id = o.hotel_id
      WHERE st.id = $1 AND st.student_user_id = $2`,
    [ticketId, userId]
  );
  const row = t.rows[0];
  if (!row) throw new ApiError(404, "TICKET_NOT_FOUND", "We couldn't find that request.");

  const m = await pool.query(
    `SELECT id, sender_type, message, created_at,
            CASE WHEN sender_type = 'student' THEN sender_name ELSE 'MEALVEST Support' END AS sender_name
       FROM support_messages
      WHERE ticket_id = $1 AND is_internal_note = FALSE
      ORDER BY created_at ASC`,
    [ticketId]
  );

  return {
    ticket: {
      ...toSummary(row),
      description: row.description,
      resolvedAt: row.resolved_at,
      relatedOrder: row.related_order_id
        ? { id: row.related_order_id, hotelName: row.related_hotel_name, amount: row.related_order_amount, createdAt: row.related_order_date }
        : null,
    },
    // Staff names are not exposed to students; replies show as "MEALVEST Support".
    messages: m.rows.map((x) => ({ id: x.id, senderType: x.sender_type, senderName: x.sender_name, message: x.message, createdAt: x.created_at })),
  };
}

export async function replyToMyTicket(userId: string, ticketId: string, message: string) {
  return withTransaction(async (client) => {
    const t = await client.query<{ status: string; student_name: string }>(
      "SELECT status, student_name FROM support_tickets WHERE id = $1 AND student_user_id = $2 FOR UPDATE",
      [ticketId, userId]
    );
    const row = t.rows[0];
    if (!row) throw new ApiError(404, "TICKET_NOT_FOUND", "We couldn't find that request.");
    if (row.status === "closed") {
      throw new ApiError(409, "TICKET_CLOSED", "This request is closed. Please open a new one.");
    }

    const inserted = await client.query<{ id: string; created_at: string }>(
      `INSERT INTO support_messages (ticket_id, sender_user_id, sender_name, sender_type, message, is_internal_note)
       VALUES ($1, $2, $3, 'student', $4, FALSE)
       RETURNING id, created_at`,
      [ticketId, userId, row.student_name, message]
    );
    // A reply on a resolved ticket means it isn't fixed: reopen it.
    await client.query(
      `UPDATE support_tickets
          SET last_reply_at = now(),
              status = CASE WHEN status = 'resolved' THEN 'open' ELSE status END,
              resolved_at = CASE WHEN status = 'resolved' THEN NULL ELSE resolved_at END
        WHERE id = $1`,
      [ticketId]
    );
    return { id: inserted.rows[0].id, createdAt: inserted.rows[0].created_at, reopened: row.status === "resolved" };
  });
}

/** Student confirms it's fixed. */
export async function markMyTicketSolved(userId: string, ticketId: string) {
  const r = await pool.query(
    `UPDATE support_tickets SET status = 'resolved', resolved_at = COALESCE(resolved_at, now())
      WHERE id = $1 AND student_user_id = $2 AND status <> 'closed'
      RETURNING id`,
    [ticketId, userId]
  );
  if (r.rows.length === 0) throw new ApiError(404, "TICKET_NOT_FOUND", "We couldn't find that request.");
}

export async function rateMyTicket(userId: string, ticketId: string, rating: number) {
  const r = await pool.query(
    `UPDATE support_tickets SET csat_rating = $3
      WHERE id = $1 AND student_user_id = $2 AND status IN ('resolved', 'closed')
      RETURNING id`,
    [ticketId, userId, rating]
  );
  if (r.rows.length === 0) {
    throw new ApiError(409, "TICKET_NOT_RESOLVED", "You can rate a request once it has been resolved.");
  }
}

// ---------------------------------------------------------------------------
// Admin side (central queue: every ticket, including ones with no university
// and ones an ambassador escalated)
// ---------------------------------------------------------------------------

export async function adminListTickets(filters: { status?: string; search?: string }) {
  const params: unknown[] = [];
  const where: string[] = [];
  if (filters.status === "active") {
    params.push(ACTIVE_STATUSES);
    where.push(`st.status = ANY($${params.length}::text[])`);
  } else if (filters.status === "escalated") {
    where.push(`(st.status = 'escalated' OR st.escalated_to_admin = TRUE)`);
  } else if (filters.status) {
    params.push(filters.status);
    where.push(`st.status = $${params.length}`);
  }
  if (filters.search) {
    params.push(`%${filters.search.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
    const p = `$${params.length}`;
    where.push(`(st.ticket_number ILIKE ${p} OR st.student_name ILIKE ${p} OR st.subject ILIKE ${p} OR u.email ILIKE ${p})`);
  }

  const r = await pool.query(
    `SELECT st.id, st.ticket_number, st.category, st.subject, st.description, st.status, st.priority,
            st.source, st.student_name, st.escalated_to_admin, st.created_at, st.updated_at, st.last_reply_at,
            st.related_order_id, st.csat_rating, u.email AS reporter_email, un.name AS university_name
       FROM support_tickets st
       LEFT JOIN users u ON u.id = st.student_user_id
       LEFT JOIN universities un ON un.id = st.university_id
      ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
      ORDER BY (st.status IN ('resolved', 'closed')),
               CASE st.priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END,
               st.created_at ASC
      LIMIT 200`,
    params
  );

  const counts = await pool.query<{ active: string; escalated: string; unanswered: string }>(
    `SELECT COUNT(*) FILTER (WHERE status = ANY($1::text[]))::text AS active,
            COUNT(*) FILTER (WHERE status = 'escalated' OR (escalated_to_admin AND status NOT IN ('resolved','closed')))::text AS escalated,
            COUNT(*) FILTER (WHERE status = 'open' AND NOT EXISTS (
              SELECT 1 FROM support_messages m WHERE m.ticket_id = support_tickets.id AND m.sender_type IN ('agent','admin')
            ))::text AS unanswered
       FROM support_tickets`,
    [ACTIVE_STATUSES]
  );

  return {
    counts: {
      active: Number(counts.rows[0].active),
      escalated: Number(counts.rows[0].escalated),
      unanswered: Number(counts.rows[0].unanswered),
    },
    tickets: r.rows.map((t) => ({
      ...toSummary(t),
      priority: t.priority,
      source: t.source,
      reporterName: t.student_name,
      reporterEmail: t.reporter_email,
      universityName: t.university_name,
      escalatedToAdmin: t.escalated_to_admin,
    })),
  };
}

export async function adminGetTicket(ticketId: string) {
  const t = await pool.query(
    `SELECT st.*, u.email AS reporter_email, un.name AS university_name,
            h.name AS related_hotel_name, o.amount AS related_order_amount, o.status AS related_order_status,
            o.created_at AS related_order_date
       FROM support_tickets st
       LEFT JOIN users u ON u.id = st.student_user_id
       LEFT JOIN universities un ON un.id = st.university_id
       LEFT JOIN orders o ON o.id = st.related_order_id
       LEFT JOIN hotels h ON h.id = o.hotel_id
      WHERE st.id = $1`,
    [ticketId]
  );
  const row = t.rows[0];
  if (!row) throw new ApiError(404, "TICKET_NOT_FOUND", "Ticket not found.");

  const m = await pool.query(
    `SELECT id, sender_type, sender_name, message, is_internal_note, created_at
       FROM support_messages WHERE ticket_id = $1 ORDER BY created_at ASC`,
    [ticketId]
  );

  return {
    ticket: {
      ...toSummary(row),
      description: row.description,
      priority: row.priority,
      source: row.source,
      reporterName: row.student_name,
      reporterEmail: row.reporter_email,
      reporterPhone: row.student_phone,
      universityName: row.university_name,
      escalatedToAdmin: row.escalated_to_admin,
      escalationReason: row.escalation_reason,
      pagePath: row.page_path,
      resolvedAt: row.resolved_at,
      relatedOrder: row.related_order_id
        ? {
            id: row.related_order_id,
            hotelName: row.related_hotel_name,
            amount: row.related_order_amount,
            status: row.related_order_status,
            createdAt: row.related_order_date,
          }
        : null,
    },
    messages: m.rows.map((x) => ({
      id: x.id,
      senderType: x.sender_type,
      senderName: x.sender_name,
      message: x.message,
      isInternalNote: x.is_internal_note,
      createdAt: x.created_at,
    })),
  };
}

export async function adminReply(
  ticketId: string,
  admin: { id: string; name: string },
  message: string,
  isInternalNote: boolean
) {
  const result = await withTransaction(async (client) => {
    const t = await client.query<{ student_user_id: string | null; ticket_number: string; status: string }>(
      "SELECT student_user_id, ticket_number, status FROM support_tickets WHERE id = $1 FOR UPDATE",
      [ticketId]
    );
    const row = t.rows[0];
    if (!row) throw new ApiError(404, "TICKET_NOT_FOUND", "Ticket not found.");

    const inserted = await client.query<{ id: string }>(
      `INSERT INTO support_messages (ticket_id, sender_user_id, sender_name, sender_type, message, is_internal_note)
       VALUES ($1, $2, $3, 'admin', $4, $5) RETURNING id`,
      [ticketId, admin.id, admin.name, message, isInternalNote]
    );
    if (!isInternalNote) {
      await client.query(
        `UPDATE support_tickets
            SET last_reply_at = now(),
                status = CASE WHEN status IN ('open', 'assigned') THEN 'in_progress' ELSE status END
          WHERE id = $1`,
        [ticketId]
      );
    }
    return { messageId: inserted.rows[0].id, studentUserId: row.student_user_id, ticketNumber: row.ticket_number };
  });

  if (!isInternalNote && result.studentUserId) {
    notificationEvents.supportReplied(result.studentUserId, ticketId, result.ticketNumber, result.messageId);
  }
}

export async function adminUpdateTicket(ticketId: string, input: { status?: string; priority?: string }) {
  const sets: string[] = [];
  const values: unknown[] = [ticketId];
  if (input.status !== undefined) {
    values.push(input.status);
    sets.push(`status = $${values.length}`);
    if (input.status === "resolved" || input.status === "closed") sets.push("resolved_at = COALESCE(resolved_at, now())");
    else sets.push("resolved_at = NULL");
  }
  if (input.priority !== undefined) {
    values.push(input.priority);
    sets.push(`priority = $${values.length}`);
  }

  const row = await withTransaction(async (client) => {
    const before = await client.query<{ student_user_id: string | null; ticket_number: string; status: string }>(
      "SELECT student_user_id, ticket_number, status FROM support_tickets WHERE id = $1 FOR UPDATE",
      [ticketId]
    );
    if (!before.rows[0]) throw new ApiError(404, "TICKET_NOT_FOUND", "Ticket not found.");
    await client.query(`UPDATE support_tickets SET ${sets.join(", ")} WHERE id = $1`, values);
    return { ...before.rows[0], previous_status: before.rows[0].status };
  });

  if (input.status === "resolved" && row.previous_status !== "resolved" && row.student_user_id) {
    notificationEvents.supportResolved(row.student_user_id, ticketId, row.ticket_number);
  }
}
