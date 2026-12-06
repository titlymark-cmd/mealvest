type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;

async function parseOrError<T>(res: Response, fallback: string): Promise<T> {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error?.message || fallback);
  return data;
}

const json = (body: unknown, method = "POST"): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

export interface SupportAgent {
  id: string;
  userId: string;
  fullName: string;
  email: string;
  phoneNumber: string;
  isActive: boolean;
  createdAt: string;
}

export async function listSupportAgents(authFetch: AuthFetch): Promise<SupportAgent[]> {
  const res = await authFetch("/api/admin/support-agents");
  return (await parseOrError<{ agents: SupportAgent[] }>(res, "Could not load the support team.")).agents;
}

export async function createSupportAgent(
  authFetch: AuthFetch,
  input: { fullName: string; email: string; phoneNumber: string; password: string }
): Promise<SupportAgent> {
  const res = await authFetch("/api/admin/support-agents", json(input));
  return (await parseOrError<{ agent: SupportAgent }>(res, "Could not create the support agent.")).agent;
}

export async function updateSupportAgent(
  authFetch: AuthFetch,
  agentId: string,
  input: { fullName?: string; isActive?: boolean }
): Promise<SupportAgent> {
  const res = await authFetch(`/api/admin/support-agents/${encodeURIComponent(agentId)}`, json(input, "PATCH"));
  return (await parseOrError<{ agent: SupportAgent }>(res, "Could not update the support agent.")).agent;
}
