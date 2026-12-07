type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;

async function parseOrError<T>(res: Response, fallback: string): Promise<T> {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error?.message || fallback);
  return data;
}

const json = (body: unknown): RequestInit => ({
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

/** Must match server/src/schemas/supportSchemas.ts SUPPORT_CATEGORIES. */
export const SUPPORT_CATEGORIES = [
  { value: "payment_issues", label: "Payment or top-up" },
  { value: "refund_or_transaction", label: "Refund or wrong charge" },
  { value: "qr_meal_pass_issues", label: "Meal pass or QR code" },
  { value: "meal_plan_issues", label: "Meal plan or balance" },
  { value: "hotel_complaints", label: "A hotel or my meal" },
  { value: "login_problems", label: "Signing in" },
  { value: "account_issues", label: "My account" },
  { value: "bug_report", label: "Something isn't working" },
  { value: "general_inquiries", label: "Something else" },
] as const;

export type SupportCategory = (typeof SUPPORT_CATEGORIES)[number]["value"];

export function categoryLabel(value: string): string {
  return SUPPORT_CATEGORIES.find((c) => c.value === value)?.label ?? "Other";
}

export type SupportStatus = "open" | "assigned" | "in_progress" | "escalated" | "resolved" | "closed";

export interface SupportTicketSummary {
  id: string;
  ticketNumber: string;
  category: string;
  subject: string;
  status: SupportStatus;
  createdAt: string;
  updatedAt: string;
  lastReplyAt: string | null;
  relatedOrderId: string | null;
  csatRating: number | null;
}

export interface SupportMessage {
  id: string;
  senderType: "student" | "agent" | "admin" | "system";
  senderName: string;
  message: string;
  createdAt: string;
  isInternalNote?: boolean;
}

export interface SupportTicketDetail extends SupportTicketSummary {
  description: string;
  resolvedAt: string | null;
  relatedOrder: { id: string; hotelName: string | null; amount: string; createdAt: string; status?: string } | null;
}

// ---------------------------------------------------------------------------
// Student
// ---------------------------------------------------------------------------

export async function listMyTickets(authFetch: AuthFetch): Promise<SupportTicketSummary[]> {
  const res = await authFetch("/api/support/tickets");
  return (await parseOrError<{ tickets: SupportTicketSummary[] }>(res, "Could not load your requests.")).tickets;
}

export async function createTicket(
  authFetch: AuthFetch,
  input: { category: SupportCategory; subject: string; description: string; relatedOrderId?: string; pagePath?: string }
): Promise<{ id: string; ticketNumber: string }> {
  const res = await authFetch("/api/support/tickets", json(input));
  return (await parseOrError<{ ticket: { id: string; ticketNumber: string } }>(res, "Could not send your request.")).ticket;
}

export async function getMyTicket(authFetch: AuthFetch, id: string): Promise<{ ticket: SupportTicketDetail; messages: SupportMessage[] }> {
  const res = await authFetch(`/api/support/tickets/${encodeURIComponent(id)}`);
  return parseOrError(res, "Could not load this request.");
}

export async function replyToTicket(authFetch: AuthFetch, id: string, message: string): Promise<{ reopened: boolean }> {
  const res = await authFetch(`/api/support/tickets/${encodeURIComponent(id)}/messages`, json({ message }));
  return parseOrError(res, "Could not send your message.");
}

export async function markSolved(authFetch: AuthFetch, id: string): Promise<void> {
  const res = await authFetch(`/api/support/tickets/${encodeURIComponent(id)}/solved`, json({}));
  await parseOrError(res, "Could not update this request.");
}

export async function rateTicket(authFetch: AuthFetch, id: string, rating: number): Promise<void> {
  const res = await authFetch(`/api/support/tickets/${encodeURIComponent(id)}/rating`, json({ rating }));
  await parseOrError(res, "Could not save your rating.");
}

// ---------------------------------------------------------------------------
// Admin + support agent (one endpoint, both roles see the same queue)
// ---------------------------------------------------------------------------

export interface AdminSupportTicket extends SupportTicketSummary {
  priority: "low" | "medium" | "high" | "urgent";
  source: "agent" | "self_service";
  reporterName: string;
  reporterEmail: string | null;
  universityName: string | null;
  escalatedToAdmin: boolean;
}

export interface AdminSupportTicketDetail extends AdminSupportTicket {
  description: string;
  reporterPhone: string | null;
  escalationReason: string | null;
  pagePath: string | null;
  resolvedAt: string | null;
  relatedOrder: { id: string; hotelName: string | null; amount: string; status: string; createdAt: string } | null;
}

export async function adminListTickets(
  authFetch: AuthFetch,
  filters: { status?: string; search?: string }
): Promise<{ counts: { active: number; escalated: number; unanswered: number }; tickets: AdminSupportTicket[] }> {
  const q = new URLSearchParams();
  if (filters.status) q.set("status", filters.status);
  if (filters.search) q.set("search", filters.search);
  const res = await authFetch(`/api/support-desk/tickets${q.toString() ? `?${q}` : ""}`);
  return parseOrError(res, "Could not load support tickets.");
}

export async function adminGetTicket(authFetch: AuthFetch, id: string): Promise<{ ticket: AdminSupportTicketDetail; messages: SupportMessage[] }> {
  const res = await authFetch(`/api/support-desk/tickets/${encodeURIComponent(id)}`);
  return parseOrError(res, "Could not load this ticket.");
}

export async function adminReply(authFetch: AuthFetch, id: string, message: string, isInternalNote: boolean): Promise<void> {
  const res = await authFetch(`/api/support-desk/tickets/${encodeURIComponent(id)}/messages`, json({ message, isInternalNote }));
  await parseOrError(res, "Could not send the reply.");
}

export async function adminUpdateTicket(authFetch: AuthFetch, id: string, input: { status?: SupportStatus; priority?: string }): Promise<void> {
  const res = await authFetch(`/api/support-desk/tickets/${encodeURIComponent(id)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  await parseOrError(res, "Could not update the ticket.");
}
