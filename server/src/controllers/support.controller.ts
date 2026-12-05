import { Response, NextFunction } from "express";
import { z } from "zod";
import { AuthedRequest } from "../middleware/auth";
import { ApiError } from "../middleware/errorHandler";
import { pool } from "../config/db";
import * as supportService from "../services/supportService";
import {
  adminSupportListSchema,
  adminSupportReplySchema,
  adminSupportUpdateSchema,
  createSupportTicketSchema,
  supportRatingSchema,
  supportReplySchema,
} from "../schemas/supportSchemas";

function parse<T>(schema: z.ZodType<T, z.ZodTypeDef, unknown>, data: unknown): T {
  const parsed = schema.safeParse(data);
  if (!parsed.success) {
    throw new ApiError(400, "VALIDATION_ERROR", parsed.error.issues[0]?.message || "Invalid input.");
  }
  return parsed.data;
}

const ticketId = (req: AuthedRequest) => parse(z.string().uuid("Invalid ticket id."), req.params.id);

// ---------------------------------------------------------------------------
// Student
// ---------------------------------------------------------------------------

export async function listMyTickets(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    res.json({ tickets: await supportService.listMyTickets(req.user!.id) });
  } catch (err) {
    next(err);
  }
}

export async function createMyTicket(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const input = parse(createSupportTicketSchema, req.body);
    const ticket = await supportService.createMyTicket(req.user!.id, input);
    res.status(201).json({ ticket });
  } catch (err) {
    next(err);
  }
}

export async function getMyTicket(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    res.json(await supportService.getMyTicket(req.user!.id, ticketId(req)));
  } catch (err) {
    next(err);
  }
}

export async function replyToMyTicket(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const id = ticketId(req);
    const { message } = parse(supportReplySchema, req.body);
    res.status(201).json(await supportService.replyToMyTicket(req.user!.id, id, message));
  } catch (err) {
    next(err);
  }
}

export async function markMyTicketSolved(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    await supportService.markMyTicketSolved(req.user!.id, ticketId(req));
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
}

export async function rateMyTicket(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const id = ticketId(req);
    const { rating } = parse(supportRatingSchema, req.body);
    await supportService.rateMyTicket(req.user!.id, id, rating);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
}

// ---------------------------------------------------------------------------
// Admin
// ---------------------------------------------------------------------------

export async function adminListTickets(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const filters = parse(adminSupportListSchema, req.query);
    res.json(await supportService.adminListTickets(filters));
  } catch (err) {
    next(err);
  }
}

export async function adminGetTicket(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    res.json(await supportService.adminGetTicket(ticketId(req)));
  } catch (err) {
    next(err);
  }
}

export async function adminReply(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const id = ticketId(req);
    const { message, isInternalNote } = parse(adminSupportReplySchema, req.body);
    const r = await pool.query<{ full_name: string }>("SELECT full_name FROM admins WHERE user_id = $1", [req.user!.id]);
    await supportService.adminReply(id, { id: req.user!.id, name: r.rows[0]?.full_name || "MEALVEST Admin" }, message, isInternalNote);
    res.status(201).json({ ok: true });
  } catch (err) {
    next(err);
  }
}

export async function adminUpdateTicket(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const id = ticketId(req);
    await supportService.adminUpdateTicket(id, parse(adminSupportUpdateSchema, req.body));
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
}
