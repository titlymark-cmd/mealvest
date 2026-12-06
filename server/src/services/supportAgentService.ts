import { pool } from "../config/db";
import { ApiError } from "../middleware/errorHandler";
import { invalidateUserStatusCache } from "../middleware/auth";
import { hashPassword } from "../lib/password";
import { normalizeKenyanPhone } from "../lib/phone";

/**
 * Support agents are normal users with role = 'support_agent' plus a row in
 * support_agents (full name + enabled flag). This service is the only place
 * accounts of that role are created; there is no self-registration path.
 */
export interface SupportAgentRow {
  id: string;
  userId: string;
  fullName: string;
  email: string;
  phoneNumber: string;
  isActive: boolean;
  createdAt: string;
}

const SELECT_AGENTS = `
  SELECT sa.id, sa.user_id, sa.full_name, sa.is_active, sa.created_at,
         u.email, u.phone_number
    FROM support_agents sa
    JOIN users u ON u.id = sa.user_id
`;

function mapRow(r: {
  id: string;
  user_id: string;
  full_name: string;
  email: string;
  phone_number: string;
  is_active: boolean;
  created_at: Date;
}): SupportAgentRow {
  return {
    id: r.id,
    userId: r.user_id,
    fullName: r.full_name,
    email: r.email,
    phoneNumber: r.phone_number,
    isActive: r.is_active,
    createdAt: r.created_at.toISOString(),
  };
}

export async function listSupportAgents(): Promise<SupportAgentRow[]> {
  const result = await pool.query(`${SELECT_AGENTS} ORDER BY sa.created_at DESC`);
  return result.rows.map(mapRow);
}

export async function createSupportAgent(input: {
  fullName: string;
  email: string;
  phoneNumber: string;
  password: string;
}): Promise<SupportAgentRow> {
  const phoneNumber = normalizeKenyanPhone(input.phoneNumber.trim());
  if (!phoneNumber) {
    throw new ApiError(400, "INVALID_PHONE", "Enter a valid Kenyan phone number.");
  }

  const passwordHash = await hashPassword(input.password);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const userResult = await client.query<{ id: string }>(
      `INSERT INTO users (email, phone_number, password_hash, role, auth_provider, email_verified, account_status)
       VALUES ($1, $2, $3, 'support_agent', 'password', true, 'active')
       RETURNING id`,
      [input.email.trim().toLowerCase(), phoneNumber, passwordHash]
    );
    const userId = userResult.rows[0].id;

    const agentResult = await client.query(
      `INSERT INTO support_agents (user_id, full_name) VALUES ($1, $2)
       RETURNING id, user_id, full_name, is_active, created_at`,
      [userId, input.fullName.trim()]
    );
    await client.query("COMMIT");

    const a = agentResult.rows[0];
    return mapRow({ ...a, email: input.email.trim().toLowerCase(), phone_number: phoneNumber });
  } catch (err) {
    await client.query("ROLLBACK");
    if ((err as { code?: string }).code === "23505") {
      throw new ApiError(409, "ACCOUNT_EXISTS", "An account with this email or phone number already exists.");
    }
    throw err;
  } finally {
    client.release();
  }
}

export async function updateSupportAgent(
  agentId: string,
  input: { fullName?: string; isActive?: boolean }
): Promise<SupportAgentRow> {
  const sets: string[] = [];
  const values: unknown[] = [];
  if (input.fullName !== undefined) {
    values.push(input.fullName.trim());
    sets.push(`full_name = $${values.length}`);
  }
  if (input.isActive !== undefined) {
    values.push(input.isActive);
    sets.push(`is_active = $${values.length}`);
  }
  if (sets.length === 0) {
    throw new ApiError(400, "NOTHING_TO_UPDATE", "Nothing to update.");
  }
  values.push(agentId);

  const result = await pool.query(
    `UPDATE support_agents SET ${sets.join(", ")}, updated_at = now()
      WHERE id = $${values.length}
      RETURNING user_id`,
    values
  );
  if (result.rowCount === 0) {
    throw new ApiError(404, "AGENT_NOT_FOUND", "That support agent no longer exists.");
  }

  // Drop the cached account status so a disabled agent is refused on their
  // next request rather than up to 15 seconds later on this instance.
  invalidateUserStatusCache(result.rows[0].user_id);

  const row = await pool.query(`${SELECT_AGENTS} WHERE sa.id = $1`, [agentId]);
  return mapRow(row.rows[0]);
}
