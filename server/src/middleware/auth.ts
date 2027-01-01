import { NextFunction, Request, Response } from "express";
import { ApiError } from "./errorHandler";
import { Role } from "../types/roles";
import { decodeAccessToken } from "../services/authService";
import { pool } from "../config/db";

export interface AuthedRequest extends Request {
  user?: {
    id: string;
    role: Role;
    roles: Role[];
  };
}

/**
 * Session check on every protected request (finding M6).
 *
 * The access token's signature/expiry/issuer/audience are verified
 * (lib/jwt.ts), AND the account is looked up so a suspended or deleted
 * account — or one whose role changed — is refused immediately rather
 * than for up to 15 minutes until the token expires. Lookups are cached
 * per instance for at most STATUS_CACHE_MS, which bounds the revocation
 * delay; suspension also revokes refresh tokens, so no new access
 * tokens can be obtained.
 */
const STATUS_CACHE_MS = 15_000;
const statusCache = new Map<string, { status: string; role: string; roles: string[]; staffActive: boolean; ambassadorActive: boolean; at: number }>();

export function invalidateUserStatusCache(userId?: string): void {
  if (userId) statusCache.delete(userId);
  else statusCache.clear();
}

async function lookupAccount(userId: string): Promise<{ status: string; role: string; roles: string[]; staffActive: boolean; ambassadorActive: boolean } | null> {
  const cached = statusCache.get(userId);
  if (cached && Date.now() - cached.at < STATUS_CACHE_MS) return cached;
  // LEFT JOIN: check hotel_staff or team_members
  const result = await pool.query<{ account_status: string; role: string; is_active: boolean | null; tm_status: string | null; roles: string[]; ambassador_activated_at: Date | null }>(
    `SELECT u.account_status, u.role, hs.is_active, tm.status AS tm_status,
              ARRAY(SELECT ur.role FROM user_roles ur WHERE ur.user_id = u.id) AS roles,
              ua.activated_at AS ambassador_activated_at
       FROM users u
       LEFT JOIN hotel_staff hs ON hs.user_id = u.id
       LEFT JOIN team_members tm ON tm.user_id = u.id
       LEFT JOIN university_ambassadors ua ON ua.user_id = u.id
      WHERE u.id = $1`,
    [userId]
  );
  const row = result.rows[0];
  if (!row) {
    statusCache.delete(userId);
    return null;
  }
  const isTeamActive = row.tm_status ? row.tm_status === "active" : true;
  const entry = { status: row.account_status, role: row.role, roles: Array.from(new Set([row.role, ...(row.roles || [])])), staffActive: row.is_active !== false && isTeamActive, ambassadorActive: !!row.ambassador_activated_at, at: Date.now() };
  if (statusCache.size > 10_000) statusCache.clear();
  statusCache.set(userId, entry);
  return entry;
}

export async function requireAuth(req: AuthedRequest, _res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith("Bearer ")) {
    next(new ApiError(401, "UNAUTHENTICATED", "You must be signed in."));
    return;
  }

  const token = header.slice("Bearer ".length).trim();
  let payload: { userId: string; role: Role };
  try {
    payload = decodeAccessToken(token);
  } catch {
    next(new ApiError(401, "INVALID_TOKEN", "Your session has expired. Please log in again."));
    return;
  }

  let account: Awaited<ReturnType<typeof lookupAccount>>;
  try {
    account = await lookupAccount(payload.userId);
    if (!account || account.role !== payload.role) {
      next(new ApiError(401, "INVALID_TOKEN", "Your session has expired. Please log in again."));
      return;
    }
    if (account.status === "suspended") {
      next(new ApiError(403, "ACCOUNT_SUSPENDED", "This account has been suspended."));
      return;
    }
    if (account.roles.includes("university_ambassador") && !account.ambassadorActive) {
      next(new ApiError(403, "AMBASSADOR_NOT_ACTIVATED", "Complete your invitation activation before accessing the ambassador dashboard."));
      return;
    }
    if (!account.staffActive) {
      next(new ApiError(403, "ACCOUNT_DEACTIVATED", "Your access to this hotel has been removed. Contact the hotel owner."));
      return;
    }
  } catch (err) {
    next(err);
    return;
  }

  req.user = { id: payload.userId, role: payload.role, roles: account.roles as Role[] };
  next();
}

/**
 * Role guard — compose after requireAuth. Returns a real 403 on
 * mismatch, proven with a live request per the Day 2 requirement (see
 * README "Manual test script").
 */
export function requireRole(...allowedRoles: Role[]) {
  return (req: AuthedRequest, _res: Response, next: NextFunction) => {
    if (!req.user) {
      next(new ApiError(401, "UNAUTHENTICATED", "You must be signed in."));
      return;
    }
    if (!allowedRoles.some(role => req.user!.roles.includes(role))) {
      next(new ApiError(403, "FORBIDDEN", "You do not have permission to do that."));
      return;
    }
    next();
  };
}
