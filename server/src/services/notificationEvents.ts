import { notify, NotifyParams } from "./notificationService";
import { runInBackground } from "../lib/background";

/**
 * Every event is dispatched after the response via runInBackground, so
 * on Vercel the work is registered with the request's waitUntil and is
 * not frozen when the function returns (M2). notify() is idempotent per
 * dedupeKey, so a retried webhook/callback never double-notifies, and a
 * notification is never proof that money moved.
 */
function send(params: NotifyParams): void {
  runInBackground("notify", () => notify(params));
}
import { pool } from "../config/db";

/**
 * Named, business-event-specific helpers wrapping notificationService.
 * notify() — this is the ONE place notification title/body/category
 * text lives, so a payment/order/budget code path calls e.g.
 * `notificationEvents.paymentSuccess(...)` rather than constructing
 * notification text inline. Every call here is fire-and-forget by
 * convention (`void notificationEvents.x(...)`) at the call site —
 * notify() itself never throws, but callers still never `await` these
 * inline in a hot path, per the spec's requirement that a notification
 * can never block or reverse a real transaction.
 *
 * Only events with a real, unambiguous trigger point in this app's
 * actual business logic are implemented here — see the final report
 * for the handful of spec-listed events (e.g. an automatic "daily
 * budget recharged" push) deliberately left out because their only
 * available hook is a lazy, read-triggered code path
 * (budgetService.applyDailyRollover runs on nearly every budget read),
 * where firing a notification would mean spamming on page loads
 * rather than once per real event.
 */

const formatKsh = (amount: number) => `KSh ${Math.round(amount).toLocaleString()}`;

// ---------------------------------------------------------------------------
// ACCOUNT
// ---------------------------------------------------------------------------

export function welcomeStudent(userId: string, fullName: string): void {
  send({
    userId,
    type: "welcome_student",
    title: "Welcome to MEALVEST 👋",
    body: `Hi ${fullName}, your account is ready. Fund a meal plan to start eating well every day.`,
    deepLink: "/student/home",
    category: "announcements",
  });
}

export function welcomeHotel(userId: string, hotelName: string): void {
  send({
    userId,
    type: "welcome_hotel",
    title: "Welcome to MEALVEST 👋",
    body: `${hotelName}'s partner application has been received. We'll notify you once it's approved.`,
    deepLink: "/hotel-owner/home",
    category: "announcements",
  });
}

export function securityPasswordChanged(userId: string): void {
  send({
    userId,
    type: "security_password_changed",
    title: "Your password was changed",
    body: "Your MEALVEST password was just reset. If this wasn't you, contact support immediately.",
    category: "security_alerts",
  });
}

// ---------------------------------------------------------------------------
// PAYMENTS / WALLET — a successful plan/boost payment IS the "wallet
// funded" event in this app (there's no separate funding step), so
// one notification covers both rather than firing twice for the same
// underlying transaction.
// ---------------------------------------------------------------------------

export function paymentSuccess(userId: string, amount: number, reference: string, isBoost: boolean): void {
  send({
    userId,
    type: isBoost ? "boost_success" : "payment_success",
    title: "Payment successful ✅",
    body: isBoost
      ? `${formatKsh(amount)} was added to your meal plan.`
      : `${formatKsh(amount)} was credited to your MEALVEST meal plan.`,
    deepLink: "/student/home",
    category: "payment_updates",
    dedupeKey: `payment_success:${reference}`,
  });
}

export function paymentFailed(userId: string, amount: number, reference: string): void {
  send({
    userId,
    type: "payment_failed",
    title: "Payment failed",
    body: `Your ${formatKsh(amount)} payment could not be completed. You have not been charged.`,
    deepLink: "/student/home",
    category: "payment_updates",
    dedupeKey: `payment_failed:${reference}`,
  });
}

export function lowBudgetWarning(userId: string, budgetId: string, spendableToday: number): void {
  const today = new Date().toISOString().slice(0, 10);
  send({
    userId,
    type: "low_budget_warning",
    title: "Low meal balance ⚠️",
    body: `You have ${formatKsh(spendableToday)} left for today — under a quarter of your daily amount.`,
    deepLink: "/student/home",
    category: "wallet_alerts",
    // Once per budget per day — a student placing several orders in
    // one day while already low shouldn't get repeated warnings.
    dedupeKey: `low_budget:${budgetId}:${today}`,
  });
}

// ---------------------------------------------------------------------------
// MEALS
// ---------------------------------------------------------------------------

/** Fired by the meal-reminders cron (see routes/cron.routes.ts) — once per user per day, regardless of how many times that day's bucket is checked. */
export function mealReminder(userId: string, nairobiDateStr: string): void {
  send({
    userId,
    type: "meal_reminder",
    title: "Don't forget your meal today 🍽️",
    body: "Your MEALVEST plan is ready whenever you're hungry — tap to order.",
    deepLink: "/student/home",
    category: "meal_reminders",
    dedupeKey: `meal_reminder:${nairobiDateStr}`,
  });
}

export function mealPassGenerated(userId: string, hotelName: string, amount: number): void {
  send({
    userId,
    type: "meal_pass_generated",
    title: "Your meal pass is ready 📱",
    body: `${formatKsh(amount)} at ${hotelName} — show your QR code to redeem.`,
    deepLink: "/student/home",
    category: "wallet_alerts",
  });
}

export function mealRedeemed(userId: string, hotelName: string, amount: number): void {
  send({
    userId,
    type: "meal_redeemed",
    title: "Meal redeemed 🍛",
    body: `Your ${formatKsh(amount)} meal at ${hotelName} was redeemed. Enjoy!`,
    deepLink: "/student/home",
    category: "wallet_alerts",
  });
}

// ---------------------------------------------------------------------------
// Expiry of a meal pass that was never collected. Two audiences, because the
// money and the food are different problems: the student gets their hold back,
// the hotel learns a prepared meal was never picked up (and is not paid for it).
// ---------------------------------------------------------------------------

export function mealPassExpired(userId: string, amount: number, orderId: string): void {
  send({
    userId,
    type: "meal_pass_expired",
    title: "Meal pass expired",
    body: `Your ${formatKsh(amount)} meal pass was never scanned, so the money is back on your plan.`,
    deepLink: "/student/home",
    category: "wallet_alerts",
    dedupeKey: `meal_pass_expired:${orderId}`,
  });
}

export function hotelOrderExpired(hotelId: string, amount: number, orderId: string): void {
  void notifyHotelStaff(hotelId, ({ userId, isOwner }) => ({
    userId,
    type: "hotel_order_expired",
    title: "Prepared meal not collected",
    body: isOwner
      ? `A ${formatKsh(amount)} meal you prepared was never scanned. The pass expired and the money was returned to the student.`
      : "A prepared meal was never scanned — the pass expired.",
    deepLink: isOwner ? "/hotel-owner/orders" : "/hotel-staff/orders",
    category: "payment_updates",
    dedupeKey: `hotel_order_expired:${orderId}`,
  }));
}

// ---------------------------------------------------------------------------
// HOTEL — notifies the hotel's ACTIVE team (owner + active staff), never the
// student's own name/identity, per the "do not expose student private
// information unnecessarily" rule.
//
// Audience rules (staff must never receive owner-private or settlement data):
//   - deactivated staff (is_active = false) receive nothing;
//   - `ownerOnly` events (payouts, settlement) go to the owner row alone;
//   - events both roles get are built per recipient, so a staff member gets a
//     counter-ops message with no revenue figures and a deep link into the
//     STAFF app (/hotel-staff/...), while the owner keeps the amounts and the
//     owner-app link.
// ---------------------------------------------------------------------------

interface HotelRecipient {
  userId: string;
  isOwner: boolean;
}

async function notifyHotelStaff(
  hotelId: string,
  build: (recipient: HotelRecipient) => Parameters<typeof notify>[0],
  opts: { ownerOnly?: boolean } = {}
): Promise<void> {
  try {
    const result = await pool.query(
      `SELECT user_id, permission_level FROM hotel_staff
        WHERE hotel_id = $1 AND is_active = true ${opts.ownerOnly ? "AND permission_level = 'owner'" : ""}`,
      [hotelId]
    );
    for (const row of result.rows) {
      send(build({ userId: row.user_id, isOwner: row.permission_level === "owner" }));
    }
  } catch (err) {
    console.error("[notificationEvents.notifyHotelStaff] failed:", err);
  }
}

export function hotelOrderReceived(hotelId: string, amount: number, orderId: string): void {
  void notifyHotelStaff(hotelId, ({ userId, isOwner }) => ({
    userId,
    type: "hotel_order_received",
    title: "New order received",
    body: `A student paid for a ${formatKsh(amount)} meal — waiting for prep.`,
    deepLink: isOwner ? "/hotel-owner/orders" : "/hotel-staff/orders",
    category: "payment_updates",
    dedupeKey: `hotel_order_received:${orderId}`,
  }));
}

export function hotelMealRedeemed(hotelId: string, hotelAmount: number, orderId: string): void {
  void notifyHotelStaff(hotelId, ({ userId, isOwner }) => ({
    userId,
    type: "hotel_meal_redeemed",
    title: "Meal redeemed",
    // Revenue figures are owner information; staff just see the counter event.
    body: isOwner ? `A meal was redeemed — ${formatKsh(hotelAmount)} added to your revenue.` : "A meal was redeemed.",
    deepLink: isOwner ? "/hotel-owner/orders" : "/hotel-staff/orders",
    category: "payment_updates",
    dedupeKey: `hotel_meal_redeemed:${orderId}`,
  }));
}

/** Admin closed a student's savings withdrawal — tells the student the money was sent (or the request was declined). */
export function savingsWithdrawalStatusChanged(userId: string, status: "completed" | "rejected", amount: number): void {
  send({
    userId,
    type: "savings_withdrawal_status",
    title: status === "completed" ? "Savings sent ✅" : "Savings withdrawal declined",
    body:
      status === "completed"
        ? `${formatKsh(amount)} from your meal plan savings has been sent to your M-Pesa.`
        : `Your savings withdrawal of ${formatKsh(amount)} could not be processed — MEALVEST will follow up with you.`,
    deepLink: "/student/home",
    category: "payment_updates",
  });
}

export function hotelPayoutStatusChanged(hotelId: string, status: "successful" | "failed", amount: number): void {
  // Settlement/payout information is OWNER-ONLY: staff are never told about payouts.
  void notifyHotelStaff(
    hotelId,
    ({ userId }) => ({
      userId,
      type: "hotel_payout_status",
      title: status === "successful" ? "Payout sent ✅" : "Payout failed",
      body:
        status === "successful"
          ? `${formatKsh(amount)} has been sent to your registered M-Pesa number.`
          : `A ${formatKsh(amount)} payout to your account failed — MEALVEST will retry or follow up.`,
      deepLink: "/hotel-owner/home",
      category: "payment_updates",
    }),
    { ownerOnly: true }
  );
}

// ---------------------------------------------------------------------------
// SUPPORT
// ---------------------------------------------------------------------------

/** Support (admin or ambassador desk) replied to a user's ticket. In-app and push only; never paid SMS. */
export function supportReplied(userId: string, ticketId: string, ticketNumber: string, messageId: string): void {
  send({
    userId,
    type: "support_reply",
    title: `Reply on ticket ${ticketNumber}`,
    body: "MEALVEST support replied to your request. Tap to read it.",
    deepLink: `/student/support/${ticketId}`,
    category: "announcements",
    dedupeKey: `support_reply:${messageId}`,
    allowSms: false,
  });
}

/** A ticket was marked resolved by support. */
export function supportResolved(userId: string, ticketId: string, ticketNumber: string): void {
  send({
    userId,
    type: "support_resolved",
    title: `Ticket ${ticketNumber} resolved`,
    body: "Support marked your request as resolved. If it isn't fixed, reply and we'll reopen it.",
    deepLink: `/student/support/${ticketId}`,
    category: "announcements",
    dedupeKey: `support_resolved:${ticketId}:${Date.now()}`,
    allowSms: false,
  });
}

/** Tell every admin a new self-service ticket is waiting. */
export function supportTicketCreated(ticketId: string, ticketNumber: string, subject: string): void {
  runInBackground("notify-support-admins", async () => {
    const admins = await pool.query<{ id: string }>(
      "SELECT id FROM users WHERE role = 'mealvest_admin' AND account_status = 'active'"
    );
    for (const a of admins.rows) {
      await notify({
        userId: a.id,
        type: "support_ticket_created",
        title: `New support ticket ${ticketNumber}`,
        body: subject.length > 90 ? `${subject.slice(0, 87)}...` : subject,
        deepLink: `/admin/support?ticket=${ticketId}`,
        category: "announcements",
        dedupeKey: `support_created:${ticketId}`,
        allowSms: false,
      });
    }
  });
}
