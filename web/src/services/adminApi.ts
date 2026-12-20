import { SettlementInput } from "./authApi";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;

async function parseOrError<T>(res: Response, fallback: string): Promise<T> {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error?.message || fallback);
  return data;
}

export interface AdminOverview {
  students: number;
  hotels: { total: string; active: string; suspended: string; pending: string };
  orders: {
    total: string;
    today: string;
    redeemed: string;
    pending: string;
    cancelled: string;
    gross_transaction_value: string;
    mealvest_commission: string;
  };
  withdrawals: { pending_withdrawals: string };
}

export async function fetchAdminOverview(authFetch: AuthFetch): Promise<AdminOverview> {
  const res = await authFetch("/api/admin/overview");
  return parseOrError(res, "Could not load the admin overview.");
}

export interface AdminHotel {
  id: string;
  name: string;
  location: string | null;
  status: "pending_verification" | "active" | "suspended" | "expired";
  registration_fee: string;
  /** Current platform-wide MEALVEST payout fee percentage. */
  payout_fee_percent: string;
  payout_mode?: "daily";
  /** "HH:MM" East Africa Time. */
  payout_time?: string | null;
  loyalty_incentive_percent: string;
  payment_method: string | null;
  image_url: string | null;
  created_at: string;
}

export async function fetchAdminHotels(authFetch: AuthFetch): Promise<AdminHotel[]> {
  const res = await authFetch("/api/admin/hotels");
  const data = await parseOrError<{ hotels: AdminHotel[] }>(res, "Could not load hotels.");
  return data.hotels;
}

/**
 * A newly self-registered hotel starts at status='pending_verification'
 * (see authService.registerHotel). reactivateHotel's UPDATE sets
 * status='active' unconditionally, which is exactly "approve" for a
 * pending hotel — there's no separate approve endpoint because the
 * transition is identical either way (-> active).
 */
export async function approveHotel(authFetch: AuthFetch, hotelId: string): Promise<AdminHotel> {
  const res = await authFetch(`/api/admin/hotels/${hotelId}/reactivate`, { method: "PATCH" });
  const data = await parseOrError<{ hotel: AdminHotel }>(res, "Could not approve this hotel.");
  return data.hotel;
}

/**
 * Matches the backend's admin-only createHotelSchema exactly, which
 * now reuses the exact same settlementMethodSchema and pinSchema as
 * the public self-registration endpoint (see authApi.ts's
 * SettlementInput) — the two hotel-creation forms collect the same
 * real data. adminUsername and registrationFee stay
 * admin-only fields, since admin-created hotels skip the commercial
 * plan + approval flow self-registration goes through.
 */
export interface CreateHotelInput {
  name: string;
  phone: string;
  email: string;
  location?: string;
  businessType: string;
  ownerContactName: string;
  adminUsername: string;
  password: string;
  pin: string;
  payment: SettlementInput;
  registrationFee: number;
  payout?: { mode: "daily"; payoutTime: string };
  termsAccepted: true;
}

export async function createHotel(authFetch: AuthFetch, input: CreateHotelInput): Promise<AdminHotel> {
  const res = await authFetch("/api/admin/hotels", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  const data = await parseOrError<{ hotel: AdminHotel }>(res, "Could not register this hotel.");
  return data.hotel;
}

export async function updateHotelPayoutSettings(
  authFetch: AuthFetch,
  hotelId: string,
  config: { mode: "daily"; payoutTime: string }
): Promise<AdminHotel> {
  const res = await authFetch(`/api/admin/hotels/${hotelId}/payout-settings`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(config),
  });
  const data = await parseOrError<{ hotel: AdminHotel }>(res, "Could not update payout settings.");
  return data.hotel;
}

export async function suspendHotel(authFetch: AuthFetch, hotelId: string): Promise<AdminHotel> {
  const res = await authFetch(`/api/admin/hotels/${hotelId}/suspend`, { method: "PATCH" });
  const data = await parseOrError<{ hotel: AdminHotel }>(res, "Could not suspend this hotel.");
  return data.hotel;
}

/**
 * Permanently removes a hotel. The backend only allows this for a hotel
 * with no order/payout history (financial records are protected); a
 * hotel that has transacted returns a 409 whose message tells the admin
 * to suspend it instead — surfaced here as a thrown Error.
 */
export async function deleteHotel(authFetch: AuthFetch, hotelId: string): Promise<void> {
  const res = await authFetch(`/api/admin/hotels/${hotelId}`, { method: "DELETE" });
  await parseOrError<{ removed: boolean }>(res, "Could not remove this hotel.");
}

export interface HotelDetail {
  hotel: {
    id: string;
    name: string;
    location: string | null;
    address: string | null;
    business_type: string | null;
    status: string;
    contact_phone: string | null;
    contact_email: string | null;
    owner_contact_name: string | null;
    admin_username: string | null;
    payment_method: string | null;
    payment_details: Record<string, unknown> | null;
    registration_fee: string;
    payout_fee_percent: string;
    payout_mode?: "daily";
    payout_time?: string | null;
    loyalty_incentive_percent: string;
    terms_accepted: boolean;
    terms_accepted_at: string | null;
    terms_version: string | null;
    contract_start_date: string | null;
    contract_end_date: string | null;
    image_url: string | null;
    created_at: string;
    updated_at: string | null;
  };
  owner: { full_name: string; email: string; phone_number: string } | null;
  stats: { total_orders: string; redeemed_orders: string; gross_redeemed: string; last_order_at: string | null };
  counts: { staff_count: string; menu_count: string };
  removable: boolean;
}

export async function fetchHotelDetail(authFetch: AuthFetch, hotelId: string): Promise<HotelDetail> {
  const res = await authFetch(`/api/admin/hotels/${hotelId}`);
  return parseOrError(res, "Could not load this hotel's details.");
}

export interface PaymentVerification {
  id: string;
  name: string;
  payment_method: string | null;
  payment_details: Record<string, unknown> | null;
  payment_verification_status: "pending" | "verified" | "rejected" | "requires_correction";
  payment_verified_at: string | null;
}

export async function fetchPaymentVerification(authFetch: AuthFetch, hotelId: string): Promise<PaymentVerification> {
  const res = await authFetch(`/api/admin/hotels/${hotelId}/payment-verification`);
  const data = await parseOrError<{ verification: PaymentVerification }>(res, "Could not load payout verification.");
  return data.verification;
}

export async function verifyHotelPaymentDetails(authFetch: AuthFetch, hotelId: string): Promise<PaymentVerification> {
  const res = await authFetch(`/api/admin/hotels/${hotelId}/payment-verification/verify`, { method: "PATCH" });
  const data = await parseOrError<{ verification: PaymentVerification }>(res, "Could not verify the payout details.");
  return data.verification;
}

export interface StudentDetail {
  student: {
    id: string;
    email: string;
    phone_number: string | null;
    alternate_phone_number: string | null;
    account_status: string;
    auth_provider: string;
    email_verified: boolean;
    created_at: string;
    full_name: string;
    institution: string | null;
    admission_number: string | null;
    avatar_url: string | null;
  };
  currentBudget: {
    id: string;
    total_amount: string;
    remaining_amount: string;
    daily_allowance: string;
    number_of_days: number;
    start_date: string;
    end_date: string;
    status: string;
    hotel_name: string | null;
  } | null;
  stats: { total_orders: string; redeemed_orders: string; total_spent: string; last_order_at: string | null };
  recentOrders: Array<{ id: string; amount: string; status: string; created_at: string; hotel_name: string | null }>;
}

export async function fetchStudentDetail(authFetch: AuthFetch, userId: string): Promise<StudentDetail> {
  const res = await authFetch(`/api/admin/students/${userId}`);
  return parseOrError(res, "Could not load this student's details.");
}

export interface LedgerFigure {
  amount: string;
  count: string;
}

export interface DailyLedger {
  date: string;
  plansCollected: LedgerFigure;
  mealsRedeemed: LedgerFigure;
  failedPayments: LedgerFigure;
  commissionEarned: LedgerFigure;
}

export async function fetchDailyLedger(authFetch: AuthFetch, date?: string): Promise<DailyLedger> {
  const qs = date ? `?date=${encodeURIComponent(date)}` : "";
  const res = await authFetch(`/api/admin/ledger${qs}`);
  return parseOrError(res, "Could not load today's ledger.");
}

export interface TopHotel {
  id: string;
  name: string;
  location: string | null;
  revenue: string;
  orders_count: string;
}

export async function fetchTopHotels(authFetch: AuthFetch, period: "today" | "all" = "today"): Promise<TopHotel[]> {
  const res = await authFetch(`/api/admin/hotels/top?period=${period}`);
  const data = await parseOrError<{ hotels: TopHotel[] }>(res, "Could not load top-performing hotels.");
  return data.hotels;
}

export interface AlertPendingHotel {
  id: string;
  name: string;
  location: string | null;
  created_at: string;
}

export interface AlertFailedPayment {
  id: string;
  amount: string;
  created_at: string;
  result_description: string | null;
  student_name: string | null;
  student_email: string;
  hotel_name: string | null;
}

export interface AdminAlerts {
  pendingHotels: AlertPendingHotel[];
  failedPayments: AlertFailedPayment[];
  totalCount: number;
}

export async function fetchAdminAlerts(authFetch: AuthFetch): Promise<AdminAlerts> {
  const res = await authFetch("/api/admin/alerts");
  return parseOrError(res, "Could not load alerts.");
}

export interface AdminOrder {
  id: string;
  hotel_id: string;
  user_id: string;
  items: Array<{ name: string; quantity: number; unitPrice?: number }>;
  amount: string;
  status: string;
  redeemed_at: string | null;
  created_at: string;
  hotel_name: string;
  student_email: string;
}

export async function fetchAllOrders(
  authFetch: AuthFetch,
  filters?: { hotelId?: string; status?: string; from?: string; to?: string }
): Promise<AdminOrder[]> {
  const params = new URLSearchParams();
  if (filters?.hotelId) params.set("hotelId", filters.hotelId);
  if (filters?.status) params.set("status", filters.status);
  if (filters?.from) params.set("from", filters.from);
  if (filters?.to) params.set("to", filters.to);
  const qs = params.toString() ? `?${params.toString()}` : "";
  const res = await authFetch(`/api/admin/orders${qs}`);
  const data = await parseOrError<{ orders: AdminOrder[] }>(res, "Could not load orders.");
  return data.orders;
}

export interface AdminWithdrawal {
  id: string;
  user_id: string;
  hotel_id: string | null;
  gross_savings: string;
  student_amount: string;
  platform_fee_percent?: string;
  platform_fee_amount?: string;
  hotel_incentive_amount: string;
  payout_method: string | null;
  payout_destination: string | null;
  payout_reference?: string | null;
  admin_note?: string | null;
  processed_at?: string | null;
  provider?: string | null;
  provider_transaction_id?: string | null;
  provider_fee_amount?: string | null;
  provider_payout_amount?: string | null;
  failure_code?: string | null;
  failure_reason?: string | null;
  submission_attempts?: number;
  attempts?: Array<{
    attempt_number: number;
    reference: string;
    provider: string;
    provider_transaction_id?: string | null;
    status: string;
    failure_reason?: string | null;
    created_at: string;
  }>;
  status: string;
  created_at: string;
  student_email: string;
  student_name: string | null;
  hotel_name: string | null;
}

/** status defaults to "unresolved" (pending/processing/failed/rejected) — the admin follow-up list. */
export async function fetchWithdrawals(authFetch: AuthFetch, status?: string): Promise<AdminWithdrawal[]> {
  const qs = `?status=${encodeURIComponent(status || "unresolved")}`;
  const res = await authFetch(`/api/admin/withdrawals${qs}`);
  const data = await parseOrError<{ withdrawals: AdminWithdrawal[] }>(res, "Could not load withdrawals.");
  return data.withdrawals;
}

/** budget_* fields are null when the student has no active plan right now. */
export interface AdminStudent {
  id: string;
  email: string;
  full_name: string;
  institution: string | null;
  admission_number: string | null;
  budget_id: string | null;
  total_amount: string | null;
  remaining_amount: string | null;
  daily_allowance: string | null;
  number_of_days: number | null;
  start_date: string | null;
  end_date: string | null;
  budget_status: string | null;
  hotel_id: string | null;
  hotel_name: string | null;
}

export interface AdminStudentFilters {
  search?: string;
  registrationSort?: "latest" | "earliest";
  planStatus?: "active" | "inactive";
  hotelId?: string;
  institution?: string;
  accountStatus?: string;
  limit?: number;
  offset?: number;
}

export async function fetchAdminStudents(
  authFetch: AuthFetch,
  searchOrFilters?: string | AdminStudentFilters
): Promise<AdminStudent[]> {
  const filters = typeof searchOrFilters === "string" ? { search: searchOrFilters } : (searchOrFilters ?? {});
  const params = new URLSearchParams();
  if (filters.search) params.set("search", filters.search);
  if (filters.registrationSort) params.set("registrationSort", filters.registrationSort === "earliest" ? "oldest" : "latest");
  if (filters.planStatus) params.set("planStatus", filters.planStatus);
  if (filters.hotelId) params.set("hotelId", filters.hotelId);
  if (filters.institution) params.set("institution", filters.institution);
  if (filters.accountStatus) params.set("accountStatus", filters.accountStatus);
  if (filters.limit) params.set("limit", String(filters.limit));
  if (filters.offset) params.set("offset", String(filters.offset));
  const qs = params.size ? `?${params.toString()}` : "";
  const res = await authFetch(`/api/admin/students${qs}`);
  const data = await parseOrError<{ students: AdminStudent[] }>(res, "Could not load students.");
  return data.students;
}

export interface RevenueLifetime {
  gross_transaction_value: string;
  total_commission: string;
  total_redeemed: string;
  total_plans_collected: string;
  total_plans_count: string;
}

export interface RevenueDailyPoint {
  date: string;
  gross: string;
  commission: string;
  orders_count: string;
  plans_amount: string;
}

export interface RevenueByHotel {
  id: string;
  name: string;
  gross: string;
  commission: string;
  orders_count: string;
}

export interface RevenueWindowTotals {
  gross: number;
  commission: number;
  orders_count: number;
  plans_amount: number;
}

export interface RevenueAnalytics {
  days: number;
  from: string; // YYYY-MM-DD, inclusive
  to: string; // YYYY-MM-DD, inclusive
  preset: boolean;
  lifetime: RevenueLifetime;
  window: RevenueWindowTotals;
  daily: RevenueDailyPoint[];
  byHotel: RevenueByHotel[];
}

export type AnalyticsRange = { days: 7 | 30 | 90 } | { from: string; to: string };

/** Either a preset ending today (`{ days }`) or an explicit inclusive date range (`{ from, to }`, max 366 days). */
export async function fetchRevenueAnalytics(authFetch: AuthFetch, range: AnalyticsRange = { days: 30 }): Promise<RevenueAnalytics> {
  const qs =
    "days" in range
      ? `days=${range.days}`
      : `from=${encodeURIComponent(range.from)}&to=${encodeURIComponent(range.to)}`;
  const res = await authFetch(`/api/admin/analytics/revenue?${qs}`);
  return parseOrError(res, "Could not load revenue analytics.");
}

export interface AdminTransaction {
  id: string;
  type: string;
  amount: string;
  status: string;
  provider: string;
  provider_reference: string | null;
  provider_transaction_id: string | null;
  provider_channel: string | null;
  phone_number: string;
  number_of_days: number | null;
  result_description: string | null;
  created_at: string;
  updated_at: string;
  student_email: string;
  student_name: string | null;
  hotel_name: string | null;
}

export interface AdminTransactionTotals {
  count: string;
  success_amount: string;
  success_count: string;
  failed_amount: string;
  failed_count: string;
  pending_count: string;
}

export interface TransactionFilters {
  from?: string;
  to?: string;
  status?: string;
  provider?: string;
  type?: string;
  search?: string;
  limit?: number;
}

/** Full payment ledger (transactions table) with optional date/status/provider/type/search filters. */
export async function fetchTransactions(
  authFetch: AuthFetch,
  filters: TransactionFilters = {}
): Promise<{ transactions: AdminTransaction[]; totals: AdminTransactionTotals; limit: number }> {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(filters)) {
    if (v !== undefined && v !== "" && v !== null) params.set(k, String(v));
  }
  const qs = params.toString() ? `?${params.toString()}` : "";
  const res = await authFetch(`/api/admin/transactions${qs}`);
  return parseOrError(res, "Could not load the payment ledger.");
}

/** Records how an admin closed a savings withdrawal after paying it out. Completed requires the payout reference. */
export async function updateWithdrawalStatus(
  authFetch: AuthFetch,
  withdrawalId: string,
  input: { status: "processing" | "completed" | "failed" | "rejected"; payoutReference?: string; note?: string }
): Promise<AdminWithdrawal> {
  const res = await authFetch(`/api/admin/withdrawals/${withdrawalId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  const data = await parseOrError<{ withdrawal: AdminWithdrawal }>(res, "Could not update this withdrawal.");
  return data.withdrawal;
}

export async function retryStudentWithdrawal(authFetch: AuthFetch, withdrawalId: string): Promise<AdminWithdrawal> {
  const res = await authFetch(`/api/admin/withdrawals/${withdrawalId}/retry`, { method: "POST" });
  const data = await parseOrError<{ withdrawal: AdminWithdrawal }>(res, "Could not retry this withdrawal.");
  return data.withdrawal;
}

export async function refreshStudentWithdrawal(authFetch: AuthFetch, withdrawalId: string): Promise<AdminWithdrawal> {
  const res = await authFetch(`/api/admin/withdrawals/${withdrawalId}/refresh`, { method: "POST" });
  const data = await parseOrError<{ withdrawal: AdminWithdrawal }>(res, "Could not refresh this withdrawal.");
  return data.withdrawal;
}

export interface DefaultMenuCategory {
  id: string;
  slug: string;
  label: string;
  sort_order: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface DefaultMenuItem {
  id: string;
  category: string;
  name: string;
  description: string | null;
  price: string;
  image_url: string | null;
  sort_order: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface DefaultMenuCatalogue {
  categories: DefaultMenuCategory[];
  items: DefaultMenuItem[];
}

export async function fetchDefaultMenuCatalogue(authFetch: AuthFetch): Promise<DefaultMenuCatalogue> {
  const res = await authFetch("/api/admin/default-menu");
  return parseOrError(res, "Could not load the default menu catalogue.");
}

export async function createDefaultMenuCategory(
  authFetch: AuthFetch,
  input: { slug: string; label: string; sortOrder?: number; isActive?: boolean }
): Promise<DefaultMenuCategory> {
  const res = await authFetch("/api/admin/default-menu/categories", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  const data = await parseOrError<{ category: DefaultMenuCategory }>(res, "Could not create the default menu category.");
  return data.category;
}

export async function updateDefaultMenuCategory(
  authFetch: AuthFetch,
  categoryId: string,
  input: Partial<{ slug: string; label: string; sortOrder: number; isActive: boolean }>
): Promise<DefaultMenuCategory> {
  const res = await authFetch(`/api/admin/default-menu/categories/${categoryId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  const data = await parseOrError<{ category: DefaultMenuCategory }>(res, "Could not update the default menu category.");
  return data.category;
}

export async function deleteDefaultMenuCategory(authFetch: AuthFetch, categoryId: string): Promise<void> {
  const res = await authFetch(`/api/admin/default-menu/categories/${categoryId}`, { method: "DELETE" });
  await parseOrError<{ deleted: boolean }>(res, "Could not delete this default menu category.");
}

export async function createDefaultMenuItem(
  authFetch: AuthFetch,
  input: {
    category: string;
    name: string;
    description?: string;
    price: number;
    imageUrl?: string;
    sortOrder?: number;
    isActive?: boolean;
  }
): Promise<DefaultMenuItem> {
  const res = await authFetch("/api/admin/default-menu/items", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  const data = await parseOrError<{ item: DefaultMenuItem }>(res, "Could not create the default menu item.");
  return data.item;
}

export async function updateDefaultMenuItem(
  authFetch: AuthFetch,
  itemId: string,
  input: Partial<{
    category: string;
    name: string;
    description: string;
    price: number;
    imageUrl: string;
    sortOrder: number;
    isActive: boolean;
  }>
): Promise<DefaultMenuItem> {
  const res = await authFetch(`/api/admin/default-menu/items/${itemId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  const data = await parseOrError<{ item: DefaultMenuItem }>(res, "Could not update the default menu item.");
  return data.item;
}

export async function deleteDefaultMenuItem(authFetch: AuthFetch, itemId: string): Promise<void> {
  const res = await authFetch(`/api/admin/default-menu/items/${itemId}`, { method: "DELETE" });
  await parseOrError<{ deleted: boolean }>(res, "Could not delete this default menu item.");
}

export async function initializeDefaultMenuForHotel(
  authFetch: AuthFetch,
  hotelId: string
): Promise<{ hotelId: string; initialized: boolean; cloned: number; reason: string; skipped: boolean }> {
  const res = await authFetch(`/api/admin/hotels/${hotelId}/default-menu/init`, { method: "POST" });
  return parseOrError(res, "Could not initialize this hotel's menu.");
}